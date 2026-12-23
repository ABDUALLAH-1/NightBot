// Entry point on the server (`node .`): installs a newer release if there is one, then starts NightBot.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { markHealthy, rollBackIfFailing, updateToLatest } from './updater.mjs';

const HEALTHY_AFTER_MS = 60_000;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function deploySettings() {
  // Only the DEPLOY_* values are read here; the app loads .env itself.
  let file = {};
  try {
    file = parseEnv(fs.readFileSync(path.join(root, '.env'), 'utf8'));
  } catch {
    // No .env file: use the process environment.
  }
  const read = (name) => (process.env[name] ?? file[name] ?? '').trim();
  return {
    token: read('DEPLOY_GITHUB_TOKEN'),
    repo: read('DEPLOY_GITHUB_REPO') || 'abduallah-1/nightbot',
    apiBase: read('DEPLOY_GITHUB_API') || undefined,
  };
}

try {
  const { token, repo, apiBase } = deploySettings();
  const rolledBack = rollBackIfFailing(root);
  if (token && !rolledBack) await updateToLatest(root, { repo, token, apiBase });
} catch (err) {
  // Never let a deploy problem keep the bot offline: start the version that is here.
  console.error(`[Deploy] Update skipped: ${err instanceof Error ? err.message : err}`);
}

setTimeout(() => {
  try {
    markHealthy(root);
  } catch (err) {
    console.error('[Deploy] Could not save the deploy state:', err);
  }
}, HEALTHY_AFTER_MS).unref();

await import(pathToFileURL(path.join(root, 'server/dist/index.js')).href);
