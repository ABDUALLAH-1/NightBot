// Installs NightBot releases on the server. Plain Node.js on purpose: it must run before anything is installed.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const ASSET_NAME = 'nightbot-release.tar.gz';
/** Everything a release owns. .env, node_modules and backups are never touched. */
export const MANAGED = ['deploy', 'server', 'shared', 'web', 'package.json', 'package-lock.json', 'release.json'];
export const MAX_FAILED_STARTS = 3;
const KEEP_BACKUPS = 3;
const FIRST_TAG = 'before-first-release';

const statePath = (root) => path.join(root, 'backups', 'state.json');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** state: { tag, previous, healthy, failedStarts, skipped[] } */
export function readState(root) {
  return {
    tag: FIRST_TAG,
    previous: null,
    healthy: true,
    failedStarts: 0,
    skipped: [],
    ...readJson(statePath(root), {}),
  };
}

export function writeState(root, state) {
  fs.mkdirSync(path.dirname(statePath(root)), { recursive: true });
  fs.writeFileSync(`${statePath(root)}.tmp`, JSON.stringify(state, null, 2));
  fs.renameSync(`${statePath(root)}.tmp`, statePath(root));
}

/** Minimal reader for the ustar archives made by scripts/package-release.mjs. */
export function extractTarGz(buffer, targetDir) {
  const tar = zlib.gunzipSync(buffer);
  const field = (header, start, length) => header.toString('utf8', start, start + length).replace(/\0.*$/s, '');
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    offset += 512;
    if (header.every((byte) => byte === 0)) break;
    const prefix = field(header, 345, 155);
    const name = path.posix.normalize(prefix ? `${prefix}/${field(header, 0, 100)}` : field(header, 0, 100));
    const size = Number.parseInt(field(header, 124, 12).trim() || '0', 8);
    const type = field(header, 156, 1) || '0';
    const target = path.join(targetDir, name);
    if (path.posix.isAbsolute(name) || name.split('/').includes('..'))
      throw new Error(`Unsafe path in release: ${name}`);
    if (type === '5') {
      fs.mkdirSync(target, { recursive: true });
    } else if (type === '0') {
      if (offset + size > tar.length) throw new Error('Release archive is truncated');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, tar.subarray(offset, offset + size));
    } else {
      throw new Error(`Unsupported entry type "${type}" in release: ${name}`);
    }
    offset += Math.ceil(size / 512) * 512;
  }
}

async function githubFetch(url, token, accept, timeoutMs) {
  const res = await fetch(url, {
    headers: { Accept: accept, Authorization: `Bearer ${token}`, 'User-Agent': 'nightbot-updater' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status}`);
  return res;
}

export async function fetchLatestRelease({ repo, token, apiBase = 'https://api.github.com' }) {
  const res = await githubFetch(
    `${apiBase}/repos/${repo}/releases/latest`,
    token,
    'application/vnd.github+json',
    15_000
  );
  const release = await res.json();
  const asset = release.assets?.find((a) => a.name === ASSET_NAME);
  if (!asset) throw new Error(`Release ${release.tag_name} has no ${ASSET_NAME}`);
  if (!/^[\w.-]+$/.test(release.tag_name) || /^\.+$/.test(release.tag_name))
    throw new Error('Release tag has an unexpected format');
  return { tag: release.tag_name, url: asset.url, digest: asset.digest };
}

async function downloadAsset({ url, digest }, token) {
  const res = await githubFetch(url, token, 'application/octet-stream', 120_000);
  const data = Buffer.from(await res.arrayBuffer());
  const actual = `sha256:${crypto.createHash('sha256').update(data).digest('hex')}`;
  if (!digest || digest !== actual) throw new Error('Release checksum does not match');
  return data;
}

export function npmInstall(root) {
  const args = ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'];
  const res = spawnSync('npm', args, { cwd: root, stdio: 'inherit', timeout: 300_000 });
  if (res.status !== 0) throw new Error('npm install failed');
}

const dependenciesOf = (dir) => readJson(path.join(dir, 'release.json'), {}).dependencies ?? null;

/** Moves the managed files out to outDir and the ones in inDir into place, undoing everything if a step fails. */
function swap(root, inDir, outDir, install, log) {
  const undo = [];
  const leftovers = [];
  const move = (from, to) => {
    try {
      fs.renameSync(from, to);
      undo.unshift(() => fs.renameSync(to, from));
    } catch (err) {
      if (err.code !== 'EACCES' && err.code !== 'EPERM') throw err;
      // Folders created through the hosting panel have another owner. They can be read and renamed in place,
      // but not moved into another folder: copy them and put the original aside.
      const aside = `${from}.replaced-${Date.now()}`;
      fs.cpSync(from, to, { recursive: true });
      fs.renameSync(from, aside);
      leftovers.push(aside);
      undo.unshift(() => {
        fs.renameSync(aside, from);
        fs.rmSync(to, { recursive: true, force: true });
      });
    }
  };
  const dependenciesChanged = dependenciesOf(root) === null || dependenciesOf(root) !== dependenciesOf(inDir);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  try {
    for (const name of MANAGED)
      if (fs.existsSync(path.join(root, name))) move(path.join(root, name), path.join(outDir, name));
    for (const name of MANAGED)
      if (fs.existsSync(path.join(inDir, name))) move(path.join(inDir, name), path.join(root, name));
    if (dependenciesChanged) install(root);
  } catch (err) {
    for (const step of undo) step();
    throw err;
  }
  for (const aside of leftovers) {
    try {
      fs.rmSync(aside, { recursive: true, force: true });
    } catch {
      log(`[Deploy] Not needed any more, delete it in the hosting panel: ${path.basename(aside)}`);
    }
  }
}

function pruneBackups(root, keep) {
  const dir = path.join(root, 'backups');
  const old = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !keep.includes(entry.name))
    .map((entry) => ({ name: entry.name, time: fs.statSync(path.join(dir, entry.name)).ctimeMs }))
    .sort((a, b) => b.time - a.time)
    .slice(Math.max(0, KEEP_BACKUPS - keep.length));
  for (const { name } of old) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
}

/** Puts the previous version back when the current one failed to become healthy several times in a row. */
export function rollBackIfFailing(root, { install = npmInstall, log = console.log } = {}) {
  const state = readState(root);
  if (state.healthy) return false;
  const previousDir = state.previous && path.join(root, 'backups', state.previous);
  if (state.failedStarts < MAX_FAILED_STARTS || !previousDir || !fs.existsSync(previousDir)) {
    writeState(root, { ...state, failedStarts: state.failedStarts + 1 });
    return false;
  }
  log(`[Deploy] ${state.tag} failed to start ${state.failedStarts} times, going back to ${state.previous}`);
  swap(root, previousDir, path.join(root, 'backups', state.tag), install, log);
  fs.rmSync(previousDir, { recursive: true, force: true });
  writeState(root, {
    tag: state.previous,
    previous: null,
    healthy: true,
    failedStarts: 0,
    skipped: [...state.skipped, state.tag],
  });
  return true;
}

/** Installs the latest release if it is not the current one. Returns the new tag, or null when nothing changed. */
export async function updateToLatest(root, { repo, token, apiBase, install = npmInstall, log = console.log }) {
  const state = readState(root);
  const release = await fetchLatestRelease({ repo, token, apiBase });
  if (release.tag === state.tag || state.skipped.includes(release.tag)) return null;

  log(`[Deploy] Installing ${release.tag} (current: ${state.tag})`);
  const staging = path.join(root, 'backups', '.incoming');
  fs.rmSync(staging, { recursive: true, force: true });
  try {
    extractTarGz(await downloadAsset(release, token), staging);
    for (const name of MANAGED)
      if (!fs.existsSync(path.join(staging, name))) throw new Error(`Release is missing ${name}`);
    swap(root, staging, path.join(root, 'backups', state.tag), install, log);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  // Going back must land on a version that worked, not on one that was still failing.
  const previous = state.healthy ? state.tag : (state.previous ?? state.tag);
  // The start that follows is the first attempt of the new version.
  writeState(root, { tag: release.tag, previous, healthy: false, failedStarts: 1, skipped: state.skipped });
  pruneBackups(root, [previous]);
  log(`[Deploy] Installed ${release.tag}`);
  return release.tag;
}

export function markHealthy(root) {
  const state = readState(root);
  if (!state.healthy) writeState(root, { ...state, healthy: true, failedStarts: 0 });
}
