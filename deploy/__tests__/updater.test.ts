import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MANAGED, extractTarGz, markHealthy, readState, rollBackIfFailing, updateToLatest } from '../updater.mjs';

let tmp: string;
let root: string;
let server: http.Server;
let apiBase: string;
let release: { tag: string; data: Buffer; digest?: string };
let seenTokens: Array<string | undefined>;
const install = vi.fn();
const log = () => undefined;

function writeVersion(dir: string, label: string, dependencies: string) {
  for (const name of MANAGED) {
    const file = name.includes('.') ? path.join(dir, name) : path.join(dir, name, 'version.txt');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, name === 'release.json' ? JSON.stringify({ dependencies }) : label);
  }
}

function makeRelease(tag: string, dependencies = 'deps-1', leaveOut?: string) {
  const dir = path.join(tmp, `src-${tag}`);
  writeVersion(dir, tag, dependencies);
  if (leaveOut) fs.rmSync(path.join(dir, leaveOut), { recursive: true });
  const file = path.join(tmp, `${tag}.tar.gz`);
  execFileSync('tar', ['--format=ustar', '-czf', file, '-C', dir, ...fs.readdirSync(dir)]);
  release = { tag, data: fs.readFileSync(file) };
}

const live = () => fs.readFileSync(path.join(root, 'server/version.txt'), 'utf8');
const update = () => updateToLatest(root, { repo: 'o/r', token: 'secret', apiBase, install, log });

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-deploy-'));
  root = path.join(tmp, 'server-root');
  writeVersion(root, 'v0', 'deps-1');
  fs.writeFileSync(path.join(root, '.env'), 'KEEP=me');
  seenTokens = [];
  install.mockReset();
  server = http.createServer((req, res) => {
    seenTokens.push(req.headers.authorization);
    if (req.url === '/repos/o/r/releases/latest') {
      const digest = release.digest ?? `sha256:${crypto.createHash('sha256').update(release.data).digest('hex')}`;
      res.end(
        JSON.stringify({
          tag_name: release.tag,
          assets: [{ name: 'nightbot-release.tar.gz', url: `${apiBase}/asset`, digest }],
        })
      );
    } else if (req.url === '/asset') res.end(release.data);
    else res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  apiBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('server updater', () => {
  it('installs a new release once, keeps a backup and leaves .env alone', async () => {
    makeRelease('build-1');
    expect(await update()).toBe('build-1');
    expect(live()).toBe('build-1');
    expect(fs.readFileSync(path.join(root, 'backups/before-first-release/server/version.txt'), 'utf8')).toBe('v0');
    expect(fs.readFileSync(path.join(root, '.env'), 'utf8')).toBe('KEEP=me');
    expect(fs.existsSync(path.join(root, 'backups/before-first-release/.env'))).toBe(false);
    expect(seenTokens).toEqual(['Bearer secret', 'Bearer secret']);
    expect(install).not.toHaveBeenCalled();
    expect(await update()).toBeNull();
  });

  it('installs packages only when dependencies changed, and undoes everything if that fails', async () => {
    makeRelease('build-1', 'deps-2');
    install.mockImplementationOnce(() => {
      throw new Error('npm install failed');
    });
    await expect(update()).rejects.toThrow('npm install failed');
    expect(live()).toBe('v0');
    expect(readState(root).tag).toBe('before-first-release');
    await update();
    expect(install).toHaveBeenCalledTimes(2);
    expect(live()).toBe('build-1');
  });

  describe('with folders the hosting panel created (another owner)', () => {
    // Such a folder can be read and renamed in place, but not moved to another parent folder or deleted.
    const panelOwned = () => {
      const rename = fs.renameSync;
      const rm = fs.rmSync;
      const inode = (file: string) => fs.statSync(file).ino;
      const owned = new Set(['deploy', 'server', 'shared', 'web'].map((name) => inode(path.join(root, name))));
      const denied = (file: string) => Object.assign(new Error(`EACCES: ${file}`), { code: 'EACCES' });
      vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        const source = String(from);
        if (owned.has(inode(source)) && path.dirname(String(to)) !== root) throw denied(source);
        rename(from, to);
      });
      vi.spyOn(fs, 'rmSync').mockImplementation((file, options) => {
        if (String(file).includes('.replaced-')) throw denied(String(file));
        rm(file, options);
      });
    };
    afterEach(() => vi.restoreAllMocks());

    it('still updates, keeps a full backup and says what is left to delete', async () => {
      makeRelease('build-1');
      panelOwned();
      const messages: string[] = [];
      await updateToLatest(root, {
        repo: 'o/r',
        token: 'secret',
        apiBase,
        install,
        log: (m: string) => messages.push(m),
      });
      expect(live()).toBe('build-1');
      expect(fs.readFileSync(path.join(root, 'backups/before-first-release/server/version.txt'), 'utf8')).toBe('v0');
      expect(messages.join('\n')).toMatch(/server\.replaced-/);
    });

    it('puts everything back when the update fails halfway', async () => {
      makeRelease('build-1', 'deps-2');
      panelOwned();
      install.mockImplementationOnce(() => {
        throw new Error('npm install failed');
      });
      await expect(update()).rejects.toThrow('npm install failed');
      expect(live()).toBe('v0');
      expect(fs.readdirSync(root).filter((name) => name.includes('.replaced-'))).toEqual([]);
    });
  });

  it('refuses a wrong checksum, an incomplete release and an unreachable GitHub', async () => {
    makeRelease('build-1');
    release.digest = 'sha256:0000';
    await expect(update()).rejects.toThrow('checksum');
    makeRelease('build-2', 'deps-1', 'web');
    await expect(update()).rejects.toThrow('missing web');
    server.close();
    server.closeAllConnections();
    await expect(update()).rejects.toThrow();
    expect(live()).toBe('v0');
  });

  it('goes back after three failed starts and does not install the broken release again', async () => {
    makeRelease('build-1');
    await update();
    for (let start = 0; start < 2; start++) expect(rollBackIfFailing(root, { install, log })).toBe(false);
    expect(live()).toBe('build-1');
    expect(rollBackIfFailing(root, { install, log })).toBe(true);
    expect(live()).toBe('v0');
    expect(await update()).toBeNull();
    makeRelease('build-2');
    expect(await update()).toBe('build-2');
  });

  it('goes back to the last healthy version when a failing one was replaced', async () => {
    makeRelease('build-1');
    await update();
    makeRelease('build-2');
    await update();
    for (let start = 0; start < 3; start++) rollBackIfFailing(root, { install, log });
    expect(live()).toBe('v0');
  });

  it('does not go back once a version was healthy, and keeps three backups', async () => {
    for (const n of [1, 2, 3, 4, 5]) {
      makeRelease(`build-${n}`);
      await update();
      markHealthy(root);
    }
    for (let start = 0; start < 5; start++) expect(rollBackIfFailing(root, { install, log })).toBe(false);
    expect(live()).toBe('build-5');
    expect(fs.readdirSync(path.join(root, 'backups')).sort()).toEqual(['build-2', 'build-3', 'build-4', 'state.json']);
  });

  it('rejects archives that write outside the target folder', () => {
    const dir = path.join(tmp, 'evil/inner');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(tmp, 'evil/escape.txt'), 'x');
    const file = path.join(tmp, 'evil.tar.gz');
    execFileSync('tar', ['--format=ustar', '-P', '-czf', file, '-C', dir, '../escape.txt']);
    expect(() => extractTarGz(fs.readFileSync(file), path.join(tmp, 'out'))).toThrow('Unsafe path');
  });
});
