# Stage 1A: fixes. Implementation plan

> **For agentic workers:** use superpowers:executing-plans, task by task. Steps use checkbox syntax.

**Goal:** every setting NightBot stores can be changed on the dashboard, can be saved, and does what it says.

**Architecture:** fix the save path first, then one plugin at a time. Decisions live in small pure functions that are unit-tested; Discord handlers stay thin. Two guard tests use the TypeScript compiler to trace every setting to the code that reads it and to its dashboard control.

**Tech stack:** TypeScript, discord.js 14.28, Fastify 5, Mongoose 9, React 19, HeroUI 3, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-24-all-in-one-design.md` (Stage 1A)

## Global constraints

- No new dependencies and no new privileged intents.
- A setting staff never chose must not change behavior on release. Hidden defaults that would start pinging or posting get a safe default.
- Bot replies keep `allowedMentions: { parse: [] }` unless a ping is the point, and then only the exact roles or user.
- Anything that hands out a role goes through the existing role safety checks.
- Anonymous reporters are never named: not in the queue, usage logs or command logs.
- Commits on `claude/focused-cannon-pjjkd0`. No pull request unless asked.

## Settings removed instead of finished

| Setting | Why |
|---|---|
| Report `contextCommandName`, `slashCommandName`; Suggestions `slashCommandArgs` | Discord cannot rename or reshape a global command for one server. A per-server copy would show up twice. |
| Suggestions `forumTagMap` | Replaced: a chosen answer that matches a forum tag's name applies that tag. No setup needed. |
| Ban Appeal `managerRoles`, `reactionRolesSettings.dmOnToggle` | Duplicates of Dashboard Permissions and of the per-panel switch. |

## Review focus

1. Clearing a channel picker and saving: the channel must really be cleared, not come back.
2. A member who is banned: one ban message, not a goodbye as well.
3. A Components V2 suggestion message: votes and reviews must not wipe its content.
4. NightBot's own deletions must never count as Ghost Mentions.
5. The bot removed and re-added within 30 days: nothing is deleted.

## Tasks

Each task: failing test, watch it fail, implement, watch it pass, run the checks, commit.

- [ ] **1. Saving.** `validation.ts`: `OPTIONAL_SECTION_FIELDS: Record<string, Record<string, 'snowflake' | 'text'>>` holds the 14 optional fields; `validateSectionPatch(shape, body, optional)` accepts them; `null` clears. Web: `lib/sectionPatch.ts` `buildSectionPatch(saved, data)` sends `null` for a cleared key. Tests: every optional field saves on a new server; clearing removes it; unknown fields still 400.
- [ ] **2. Privacy and data removal.** `cacheMessageSnapshot(message, cfg)` stores only when Logging is on and a message event is on. `services/guildDataService.ts`: `scheduleGuildDataDeletion(guildId, now)`, `cancelGuildDataDeletion(guildId)`, `reconcileDepartedGuilds(presentIds, now)`, `deleteGuildData(guildId)` (every model with a `guildId`). Task kind `guild_data_delete`, 30 days, rechecks that the bot is still gone.
- [ ] **3. Automatic punishments.** `services/punishmentService.ts` `applyAutomaticPunishment(input)` handles all 7 actions once for Automod and Auto Punish (Warn and Softban did nothing). Dashboard: rule duration and time window, all tracked actions.
- [ ] **4. Automod.** `evaluateGhostMention(input, settings)`, log channels (filter, then global), custom warning message, per-filter ignored categories and user count on the dashboard.
- [ ] **5. Logging.** `shared/constants/logEvents.ts` is the one catalog of 37 events with sub-events. `bot/plugins/serverLogs.ts` handles the 26 missing ones. Ignored Roles is passed on every member event. Dashboard: all events, per-event options.
- [ ] **6. Auto Reply, Welcome, Core, Starboard.** One shared trigger list; ban message; `toReplyBody(payload, cfg)` for embeds; reply context, random color, super reactions.
- [ ] **7. Reports.** `resolveReportReason(kind, text, cfg)`, exempt roles, reason form, anonymous, one report per message.
- [ ] **8. Suggestions.** Form style, forum channels, notify roles, review actions with reason and message modes, bad-word filter, Components V2 safe updates, full dashboard editor.
- [ ] **9. Roblox.** `services/robloxVerification.ts` is the one place for codes (15 minute expiry); prompt message with button; logs; keep in sync on join and verify; honest reply when too new or excluded.
- [ ] **10. Reaction Roles, Moderation, Ban Appeal, Auto Slowmode.** Buttons mode really adds buttons; DM on toggle; `/modlogs` pages; remaining controls.
- [ ] **11. Guard tests.** `scripts/settings-audit.mjs`; a setting with no reader or no control fails the build, except a short list with reasons.
- [ ] **12. Verify.** All checks, production build, the dashboard in a real browser, release notes in `docs/releases/stage-1a.md`.
