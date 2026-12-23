# NightBot Hardening Implementation Plan

**Goal:** Close the open items of the 2026-12-23 status report: token encryption, i18next advisory, typed slash
options, lint/format, one-command typecheck, automated deploys with rollback, stale zip on the server.

**Spec:** the owner's request of 2026-12-23 (items 2-6 of the status report). Executed inline, task by task.

## Global Constraints

- Prefix commands (`n!ban @user 7d reason`) keep working exactly as before.
- No new runtime dependency in `server/`. Node.js 22+.
- Never store or print secrets; `.env` is never part of a release, a backup or a log.
- Work lands on `claude/friendly-albattani-h5t3dh`; the live server only changes after the owner merges.

## Review Focus

- A reason that starts like a duration (`/mute reason: 2 hours of spam`) must not become the duration.
- `/purge` with a filter that needs text but has none must delete nothing.
- Sessions stored before the upgrade (plaintext tokens) must keep working.
- `SESSION_SECRET` rotated: the user is asked to log in again; no 500.
- GitHub down, bad download or broken release: the bot still starts on the version it has.

## Task 1: Encrypt Discord OAuth tokens

Files: create `server/src/services/tokenCrypto.ts`; modify `api/routes/auth.ts`, `api/middleware/auth.ts`,
`api/routes/appeals.ts`, `index.ts`; test `tokenCrypto.test.ts`.

- `encryptToken(plain, sessionId): string` -> `enc:v1:<iv>.<tag>.<ciphertext>` (AES-256-GCM, random IV, key from
  HKDF-SHA256 of `SESSION_SECRET`, `sessionId` as AAD so a token cannot be moved to another session).
- `decryptToken(stored, sessionId): string | null` -> plaintext; legacy values pass through; `null` when unreadable.
- `encryptStoredSessionTokens(): Promise<number>` runs once at boot and upgrades legacy rows (access + refresh).
- Unreadable token = not logged in (401 / `authenticated: false`).

- [ ] Tests, implementation, wiring, commit

## Task 2: i18next 27 and react-i18next 18

- [ ] Upgrade both, review the migration notes, `npm audit` reports 0, EN/AR checked in a browser, commit

## Task 3: Typed slash command options

Files: create `server/src/bot/commands/slashOptions.ts`; modify `bot/client.ts`, `commands/dispatcher.ts`,
`commands/helpers.ts`, `commands/moderation.ts`, `commands/admin.ts`, `commands/utility.ts`, `commands/roblox.ts`,
`bot/wireEvents.ts`; test `slashOptions.test.ts`.

- Each command declares its options (user, channel, role, integer, boolean, choices) and a `toArgs` that produces the
  same argument list the prefix parser produces, so both paths share one handler.
- Durations travel separately as `ctx.explicitDuration` (`undefined` = prefix command, `null` = not given).
- Duration options autocomplete common values inside the command's bounds and still accept free text.
- Only options the handlers really implement are exposed.
- Bugs on this path that would make the options useless, fixed here:
  - every utility/fun command answers "Roblox plugin is not enabled" when that plugin is off;
  - `/purge` and `/clean` delete the bot's own pending reply;
  - `purge` with an unreadable amount deletes up to 100 messages;
  - `verify bypass` has no admin check although it is documented as admin-only.

- [ ] Tests, implementation, commit

## Task 4: Tooling

- [ ] `npm run typecheck` builds `shared` first, so it passes on a fresh clone; README says so
- [ ] ESLint (typescript-eslint, react-hooks) + Prettier matching the existing style; CI runs both; formatting is its own commit

## Task 5: Releases, automatic deploy, rollback

Files: create `scripts/package-release.mjs`, `deploy/start.mjs`, `deploy/updater.mjs`; modify CI, README, `.env.example`;
test `deploy/__tests__/updater.test.ts`.

- Every green push to `main` publishes a GitHub Release with `nightbot-release.tar.gz` (compiled code only).
- `deploy/start.mjs` becomes the server's `main`. With `DEPLOY_GITHUB_TOKEN` set it installs a newer release on start,
  after checking its SHA-256. Without the token it only starts the bot.
- The replaced version is kept in `backups/<tag>/` (last 3). Three starts in a row that never get healthy restore it.

- [ ] Tests, implementation, end-to-end run against a local fake GitHub, commit

## Task 6: Stale zip on the server

- [ ] Inspect `server/dist/scheduler/nightbot-final-2026-12-16.zip`, then delete it if it only holds old build output
