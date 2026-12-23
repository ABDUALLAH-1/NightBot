// Packs the compiled app into release/nightbot-release.tar.gz. Run `npm run build` first.
// Usage: node scripts/package-release.mjs [tag]
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'release');
const staging = path.join(out, 'files');
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const writeJson = (file, data) => fs.writeFileSync(path.join(staging, file), `${JSON.stringify(data, null, 2)}\n`);

for (const built of ['server/dist/index.js', 'shared/dist/index.js', 'web/dist/index.html']) {
  if (!fs.existsSync(path.join(root, built))) throw new Error(`${built} is missing. Run "npm run build" first.`);
}

fs.rmSync(out, { recursive: true, force: true });
const runtimeOnly = (source) => !/\.(map|d\.ts)$|\.tsbuildinfo$|__tests__/.test(source);
for (const dir of ['server/dist', 'shared/dist', 'web/dist', 'deploy']) {
  fs.cpSync(path.join(root, dir), path.join(staging, dir), { recursive: true, filter: runtimeOnly });
}
for (const file of ['server/package.json', 'shared/package.json'])
  fs.cpSync(path.join(root, file), path.join(staging, file));

// The server installs one flat package. Direct dependencies are pinned to the versions the tests ran with.
const lock = readJson('package-lock.json').packages;
const dependencies = Object.fromEntries(
  Object.keys(readJson('server/package.json').dependencies).map((name) => {
    if (name === '@nightbot/shared') return [name, 'file:./shared'];
    const installed = lock[`server/node_modules/${name}`] ?? lock[`node_modules/${name}`];
    return [name, installed.version];
  })
);
const { name, version, type } = readJson('package.json');
writeJson('package.json', { name, version, private: true, type, main: 'deploy/start.mjs', dependencies });
execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], {
  cwd: staging,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

const lockHash = crypto
  .createHash('sha256')
  .update(fs.readFileSync(path.join(staging, 'package-lock.json')))
  .digest('hex');
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim();
writeJson('release.json', { tag: process.argv[2] ?? 'local', commit, dependencies: lockHash });

const archive = path.join(out, 'nightbot-release.tar.gz');
execFileSync('tar', ['--format=ustar', '-czf', archive, '-C', staging, ...fs.readdirSync(staging)]);
fs.rmSync(staging, { recursive: true, force: true });
console.log(`${path.relative(root, archive)} (${Math.round(fs.statSync(archive).size / 1024)} KB)`);
