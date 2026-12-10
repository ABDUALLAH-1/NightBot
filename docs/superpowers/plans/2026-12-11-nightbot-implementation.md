# NightBot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and verify the complete NightBot all-in-one Discord Bot + HeroUI v3 Web Dashboard across all 18 plugins, 61+ built-in commands, 16-category variable engine, Embed & Components V2 builders, English primary + Arabic RTL switcher, isolated `nightbot` MongoDB persistence, and Awtad Host deployment package.

**Architecture:** Unified TypeScript modular monolith (`shared/`, `server/`, `web/`) compiled to `dist/` and started with `node .` on Awtad Host (`nightbot.awtadlabs.com:20027`). Fastify v5 serves the pre-built Vite + React 19 + HeroUI v3 (`@heroui/react` v3.2.9 + Tailwind v4) static SPA alongside Discord OAuth2 and REST endpoints while sharing an in-memory `GuildConfigCache`, Mongoose connection pool (`dbName: 'nightbot'`), durable `ScheduledTask` runner, and `discord.js` v14 client.

**Tech Stack:** Node.js 22+, TypeScript 5.x, Discord.js 14, Fastify 5, Mongoose 8, Zod, Vitest, React 19, Vite 6, `@heroui/react` 3.2.9, `@heroui/styles` 3.2.9, Tailwind CSS 4, `react-i18next`, `@dnd-kit/core`, `recharts`, `lucide-react`.

**Spec:** `nightbot/docs/superpowers/specs/2026-12-11-nightbot-design.md`

## Global Constraints

- Zero Circle branding, `circlebot`, `crcle.xyz`, or Circle emojis/assets anywhere in source, docs, UI, or embeds.
- All 18 plugins and extended capacities are 100% unlocked with zero paywall/premium locks.
- Target Awtad Host server is exclusively `NightBot` (`nightbot.awtadlabs.com`, `PORT=20027`, `node .`); `NightUi` must never be touched.
- MongoDB isolation: connect strictly to `MONGODB_DB_NAME=nightbot` (or explicit isolated test DB `nightbot_test`), never querying or listing sibling project databases.
- UI uses HeroUI v3 (`@heroui/react@3.2.9` + `@heroui/styles@3.2.9` + Tailwind CSS v4) with dark Black & Blue theme (`#05070B` canvas, `#0A0E17` elevated, `#0F1624` card, `#006FEE`/`#3B82F6` primary, `#38BDF8` accent), English (`en`) primary + Arabic (`ar`) RTL toggle.
- Discord limits enforced: Embeds (`256/4096/25/1024/2048/6000`), Components V2 (`40` components, `4000` chars, `3` texts/section, `10` gallery images, `5` buttons/row), Forms (`50` questions, `25` options, `20` pages, `2000` answer chars), Time bounds (`ban 1m-3y`, `mute 1m-1mo [timeout max 28d]`, `lock 1m-1w`, `purge 1m-2w`, `remindme 1m-1y`, `slowmode 0s-6h`).

## Review Focus

1. **MongoDB Cluster Isolation & SRV DNS Fallback:** Connecting without explicit `dbName: 'nightbot'` or letting `querySrv ECONNREFUSED` crash startup must be prevented and tested (`connectNightbotDb` binds explicit `dbName` and applies DNS fallback when SRV fails).
2. **Discord Role Hierarchy & Privilege Escalation Guard:** `/role`, `/ban`, `/mute`, `/kick`, and Reaction Roles must verify actor & bot role hierarchy and reject attempts by non-admins to grant `Administrator` or `ManageGuild` roles.
3. **Custom Command `{c!...}` Recursion & Mention Safety:** `{c!<cmd>}` must allow max 5 built-ins, forbid invoking another custom command, block `@everyone`/`@here`/role pings unless `allowMentions: true`, and isolate pipe splitting.
4. **Automod Anti-Bypass & Timeout Preservation:** Bad words normalization must strip zero-width chars, accents, leetspeak, and repeated characters while skipping server mods/admins and ignored roles/channels; Ghost Mentions must never shorten a longer active member timeout.
5. **Public Portal Security & Idempotent Review Actions:** Forms (`serverMembersOnly`, `minAccountAgeDays`, `onePerMember`, `cooldownDays`) and Ban Appeals (`bannedReasonSnippets`, `allowTempBans`, `allowMultipleAppeals`) must validate atomically and lock review approvals/denials against double-execution.

---

### Task 1: Workspace Initialization, Shared Schemas, Constants & Time Parser

**Files:**
- Create: `nightbot/package.json`
- Create: `nightbot/tsconfig.base.json`
- Create: `nightbot/vitest.config.ts`
- Create: `nightbot/.env.example`
- Create: `nightbot/shared/package.json`
- Create: `nightbot/shared/tsconfig.json`
- Create: `nightbot/shared/src/index.ts`
- Create: `nightbot/shared/src/constants/plugins.ts`
- Create: `nightbot/shared/src/constants/commands.ts`
- Create: `nightbot/shared/src/constants/limits.ts`
- Create: `nightbot/shared/src/types/domain.ts`
- Create: `nightbot/shared/src/schemas/config.ts`
- Create: `nightbot/shared/src/utils/timeParser.ts`
- Test: `nightbot/shared/src/__tests__/timeParser.test.ts`
- Test: `nightbot/shared/src/__tests__/commandsCatalog.test.ts`

**Interfaces:**
- Produces:
  - `parseDuration(input: string, bounds?: DurationBounds): ParsedDuration | null`
  - `PLUGINS_REGISTRY: readonly PluginMeta[]` (all 18 plugins + PageKeys)
  - `BUILT_IN_COMMANDS: readonly CommandMeta[]` (61 core commands: 8 Info, 25 Mod, 14 Admin, 3 Roblox, 11 Utility + 9 Fun + 6 Context Menu)
  - `GuildConfigSchema`, `EmbedPayloadSchema`, `ComponentsV2MessageSchema`, `CustomCommandSchema`, `AutoReplySchema`, `FormSchema`, `BanAppealConfigSchema`

- [ ] **Step 1: Write failing tests for `parseDuration` and `BUILT_IN_COMMANDS` / `PLUGINS_REGISTRY` parity**
  - Assert `parseDuration("2 hours, 15 minutes Being naughty")` -> `{ durationMs: 8100000, remainder: "Being naughty" }`
  - Assert `parseDuration("a day an hour")` -> `{ durationMs: 90000000, remainder: "" }`
  - Assert `parseDuration("5y", COMMAND_DURATION_BOUNDS.ban)` clamps/rejects above 3 years and below 1 minute
  - Assert `PLUGINS_REGISTRY` has exactly 18 plugins without any Circle references, and `BUILT_IN_COMMANDS` has exact counts (8 Information, 25 Moderation, 14 Admin, 3 Roblox, 11 Utility, 9 Fun).
- [ ] **Step 2: Run tests to verify failure**
  - Run: `npm.cmd test` -> Expected: FAIL (modules not found)
- [ ] **Step 3: Initialize monorepo packages, TypeScript config, shared types, Zod schemas, 18-plugin registry, 61+ command catalog, and `parseDuration`**
- [ ] **Step 4: Run tests to verify pass**
  - Run: `npm.cmd test` -> Expected: PASS
- [ ] **Step 5: Commit Task 1**

---

### Task 2: Isolated MongoDB Connection & All 19 Mongoose Data Models

**Files:**
- Create: `nightbot/server/package.json`
- Create: `nightbot/server/tsconfig.json`
- Create: `nightbot/server/src/config/env.ts`
- Create: `nightbot/server/src/db/connection.ts`
- Create: `nightbot/server/src/db/models/GuildConfig.ts`
- Create: `nightbot/server/src/db/models/Moderation.ts` (`ModCase`, `MemberNote`, `AutomodInfraction`)
- Create: `nightbot/server/src/db/models/Automation.ts` (`CustomCommand`, `CommandCategory`, `CommandExport`, `AutoReply`, `ReactionRolePanel`, `SavedMessage`, `RecurringReminder`)
- Create: `nightbot/server/src/db/models/Community.ts` (`Form`, `FormResponse`, `BanAppeal`, `Suggestion`, `SuggestionColumn`, `Report`, `StarboardPost`, `RobloxLink`, `RobloxExclusion`)
- Create: `nightbot/server/src/db/models/System.ts` (`ScheduledTask`, `UsageLog`, `MessageCache`, `UserSession`, `UserPreference`)
- Test: `nightbot/server/src/__tests__/dbConnection.test.ts`

**Interfaces:**
- Consumes: `@nightbot/shared` types & defaults
- Produces:
  - `loadEnv(): AppEnv`
  - `connectNightbotDb(uri: string, dbName?: string, dnsServers?: string[]): Promise<typeof mongoose>`
  - `disconnectNightbotDb(): Promise<void>`
  - Mongoose models for all 19 isolated collections + `allocateCaseNumber(guildId: string): Promise<number>`

- [ ] **Step 1: Write failing unit tests for `connectNightbotDb` isolation (`dbName` always forced to `nightbot` / non-empty isolated DB name) & DNS fallback invocation on `ECONNREFUSED` + model index definitions**
- [ ] **Step 2: Run test to verify failure**
- [ ] **Step 3: Implement `env.ts`, `connection.ts`, and all Mongoose models with compound indexes & TTLs (`automod_infractions` 300s, `message_cache` 432000s, `user_sessions`)**
- [ ] **Step 4: Run tests and `tsc --noEmit` to verify pass**
- [ ] **Step 5: Commit Task 2**

---

### Task 3: Variable Engine (16 Categories) & Discord Message/Components V2 Renderer

**Files:**
- Create: `nightbot/server/src/services/variableEngine.ts`
- Create: `nightbot/server/src/services/messageRenderer.ts`
- Test: `nightbot/server/src/__tests__/variableEngine.test.ts`
- Test: `nightbot/server/src/__tests__/messageRenderer.test.ts`

**Interfaces:**
- Consumes: `@nightbot/shared` Embed & ComponentsV2 schemas
- Produces:
  - `resolveVariables(template: string, ctx: VariableContext): Promise<ResolvedTextResult>` (returns `{ text, splitWithPipe, reactEmojis, nestedCommands, usedVariables }`)
  - `renderMessagePayload(payload: MessagePayloadInput, ctx: VariableContext): Promise<DiscordCreateMessageOptions>` (handles plain+embed vs Components V2 `MessageFlags.IsComponentsV2`, attachment URL validation, button style mapping, 40-component limit enforcement)

- [ ] **Step 1: Write failing tests covering all 16 variable categories (`{user.*}`, `{channel.*}`, `{server.*}`, `{events.map:...}`, `{reply.*}`, `{1}`, `{2+}`, `{1.role.color}`, `{splitArgsWithPipe}`, `{pick:...}`, `{pick1:...}`+`{pick{1}}`, `{randomnumber:1-10}`, `{time:unix:F}`, `{react:...}`, `{c!...}` max-5 cap & no-nested-CC guard, `{cooldownExpires.*}`, `{form.*}`, `{suggestion.*}`, `{roblox.*}`) and Components V2 serialization (Containers, Sections, MediaGallery, Separators, ButtonRows, Section without accessory downgrade to TextDisplays)**
- [ ] **Step 2: Run tests to verify failure**
- [ ] **Step 3: Implement `variableEngine.ts` and `messageRenderer.ts`**
- [ ] **Step 4: Run tests to verify pass**
- [ ] **Step 5: Commit Task 3**

---

### Task 4: Domain Core Services (GuildConfigCache, PermissionEvaluator, RoleSafety, CaseService, UsageLogService, ExportCodeService)

**Files:**
- Create: `nightbot/server/src/services/guildConfigCache.ts`
- Create: `nightbot/server/src/services/permissionService.ts`
- Create: `nightbot/server/src/services/caseService.ts`
- Create: `nightbot/server/src/services/usageLogService.ts`
- Create: `nightbot/server/src/services/exportCodeService.ts`
- Test: `nightbot/server/src/__tests__/permissionService.test.ts`
- Test: `nightbot/server/src/__tests__/caseService.test.ts`

**Interfaces:**
- Consumes: Mongoose models, `@nightbot/shared`
- Produces:
  - `guildConfigCache.get(guildId)`, `invalidate(guildId)`, `update(guildId, patch)`
  - `checkCommandPermission(ctx): PermissionCheckResult` (handles Server Admin/Mod bypass vs AR/CC no-bypass, required/ignored roles & channels, global ignored roles/channels, mod-only toggle)
  - `checkDashboardPermission(config, member, pageKey, action): boolean` (owner lock, Admin/ManageGuild, DashboardManagerRoles, synced & unsynced Advanced Entries)
  - `assertRoleSafety(actor, botMember, targetRole, allowAdminEscalation)` (blocks non-admin granting `Administrator` or `ManageGuild` roles, checks bot & actor highest role positions)
  - `caseService.createCase(...)`, `editCase(...)`, `voidCases(...)`, `getModStats(...)`
  - `usageLogService.recordDashboardLog(...)`, `recordCommandLog(...)`

- [ ] **Step 1: Write failing tests for command permissions (admin bypass vs CC/AR strictness), dashboard RBAC entry syncing, role safety blocking non-admin privilege escalation, and atomic case number generation**
- [ ] **Step 2: Run tests to verify failure**
- [ ] **Step 3: Implement all 5 core domain services**
- [ ] **Step 4: Run tests to verify pass**
- [ ] **Step 5: Commit Task 4**

---

### Task 5: Automod Engine (18 Filters + Anti-Bypass) & Auto Punish Service (Points + Thresholds)

**Files:**
- Create: `nightbot/server/src/bot/plugins/automodEngine.ts`
- Create: `nightbot/server/src/services/autoPunishService.ts`
- Test: `nightbot/server/src/__tests__/automodEngine.test.ts`
- Test: `nightbot/server/src/__tests__/autoPunishService.test.ts`

**Interfaces:**
- Consumes: `GuildConfig`, `AutomodInfraction`, `ModCase`, `caseService`
- Produces:
  - `normalizeForBadWords(text: string): string`
  - `evaluateAutomodMessage(input: AutomodEvalInput, state: AutomodRuntimeState): AutomodMatch | null` (covers all 18 filters + Poll content scanning + Anti-Bypass + dry-run mode for `/testfilter`)
  - `evaluateAutoPunish(guildId: string, userId: string, config: AutoPunishConfig, recentCases: ModCaseDoc[]): AutoPunishTrigger | null`
  - `safeApplyTimeout(member, durationMs): Promise<'applied' | 'kept_longer'>` (never overwrites a longer existing timeout)

- [ ] **Step 1: Write failing tests covering all 18 Automod filters (including `discord.com/invite\abc`, leetspeak/zero-width bad words bypass, ghost mention timeout preservation, multi-user chat flood, links allowed subdomains) and Auto Punish Points vs Thresholds sliding timeframes**
- [ ] **Step 2: Run tests to verify failure**
- [ ] **Step 3: Implement `automodEngine.ts` and `autoPunishService.ts`**
- [ ] **Step 4: Run tests to verify pass**
- [ ] **Step 5: Commit Task 5**

---

### Task 6: Durable Scheduler Engine, Auto Slowmode Controller & Roblox API Service

**Files:**
- Create: `nightbot/server/src/scheduler/taskScheduler.ts`
- Create: `nightbot/server/src/bot/plugins/autoSlowmode.ts`
- Create: `nightbot/server/src/services/robloxService.ts`
- Test: `nightbot/server/src/__tests__/autoSlowmode.test.ts`
- Test: `nightbot/server/src/__tests__/robloxService.test.ts`
- Test: `nightbot/server/src/__tests__/taskScheduler.test.ts`

**Interfaces:**
- Consumes: `ScheduledTask`, `RecurringReminder`, `Form`, `ModCase`, `RobloxLink`
- Produces:
  - `TaskScheduler` (polls `ScheduledTask` & `RecurringReminder` & auto-close `Form`, handles retry cap on missing Discord permissions so failed unbans/unmutes pause cleanly and surface in `/moderations`)
  - `AutoSlowmodeController` (tracks message velocity per channel, ignores bots & bypass perms, computes stepped slowmode in `[min, max]`)
  - `RobloxService` (lookup user by username/ID, verify profile bio code, check group membership/rank/gamepass/marketplace asset, fetch avatar headshot URL, sync roles & nicknames)

- [ ] **Step 1: Write failing tests for Auto Slowmode ramp-up/cool-down hysteresis, Recurring Reminder next-run calculation & sticky bottom check, and Roblox bio code verification + group rank evaluation (mocking `fetch`)**
- [ ] **Step 2: Run tests to verify failure**
- [ ] **Step 3: Implement `taskScheduler.ts`, `autoSlowmode.ts`, and `robloxService.ts`**
- [ ] **Step 4: Run tests to verify pass**
- [ ] **Step 5: Commit Task 6**

---

### Task 7: Discord.js Client, Command Dispatcher (Slash + Prefix + Context) & All 61+ Built-in Commands + Custom Commands

**Files:**
- Create: `nightbot/server/src/bot/client.ts`
- Create: `nightbot/server/src/bot/commands/registry.ts`
- Create: `nightbot/server/src/bot/commands/dispatcher.ts`
- Create: `nightbot/server/src/bot/commands/info/*.ts` (8 Information commands)
- Create: `nightbot/server/src/bot/commands/moderation/*.ts` (25 Moderation commands + button interactions for `modlogs`, `void`, `transfermodlogs`, `moderations`)
- Create: `nightbot/server/src/bot/commands/admin/*.ts` (14 Admin commands incl. `role`, `editrole`, `editchannel`, `say`, `diagnose`, `testfilter`)
- Create: `nightbot/server/src/bot/commands/roblox/*.ts` (`verify`, `getroles`, `update`, `/verify bypass`)
- Create: `nightbot/server/src/bot/commands/utility/*.ts` (11 Utility commands incl. `remindme`, `quote`, `whois`, `serverinfo`, `roleinfo`, `emojis`, `enlarge`, `avatar`, `suggest`, `report`)
- Create: `nightbot/server/src/bot/commands/fun/*.ts` (9 Fun commands)
- Create: `nightbot/server/src/bot/commands/context/*.ts` (6 Context Menu handlers)
- Create: `nightbot/server/src/bot/plugins/customCommands.ts`
- Create: `nightbot/server/src/bot/plugins/autoReply.ts`
- Test: `nightbot/server/src/__tests__/dispatcher.test.ts`
- Test: `nightbot/server/src/__tests__/autoReply.test.ts`

**Interfaces:**
- Consumes: `VariableEngine`, `PermissionService`, `CaseService`, `AutomodEngine`, `RobloxService`, `TaskScheduler`
- Produces:
  - `createDiscordClient(env): Client`
  - `syncApplicationCommands(client): Promise<void>`
  - `executeBuiltInCommand(...)` (used both by direct Slash/Prefix invocations and by Custom Command `{c!...}`)
  - `handleAutoReply(messageOrEvent, guildConfig)` (all 13 trigger types + up to 10 trigger aliases + reaction/message responses)

- [ ] **Step 1: Write failing tests for command dispatcher (aliases, `--silent` and iOS `—silent` flag parsing, reply-to-moderate target resolution, `{c!...}` internal bypass execution, and Auto Reply 13 trigger matchers)**
- [ ] **Step 2: Run tests to verify failure**
- [ ] **Step 3: Implement `client.ts`, `registry.ts`, `dispatcher.ts`, all command modules, `customCommands.ts`, and `autoReply.ts`**
- [ ] **Step 4: Run tests and `tsc --noEmit` to verify pass**
- [ ] **Step 5: Commit Task 7**

---

### Task 8: Event Plugins (Logging 30+ Events, Starboard, Reaction Roles, Welcome/Autoroles, Suggestions, Reports)

**Files:**
- Create: `nightbot/server/src/bot/plugins/logging.ts` (9 event groups, embed & compact modes, separate channels, private logs, `.txt` bulk delete attachment, 5-day `MessageCache`, PluralKit grace delay, audit log attribution)
- Create: `nightbot/server/src/bot/plugins/starboard.ts` (reaction & super-reaction weight, self-star, NSFW attachment guard, reply context)
- Create: `nightbot/server/src/bot/plugins/reactionRoles.ts` (button & reaction toggles, global/per-role allowed/ignored, custom join/leave DM)
- Create: `nightbot/server/src/bot/plugins/welcome.ts` (regular/bot autoroles, screening wait, join/leave/ban messages, delete-after, no-rejoin, test message)
- Create: `nightbot/server/src/bot/plugins/suggestions.ts` (`/suggest` slash & 5-field modal incl. Forum tags, voting counters, review buttons & actions, Kanban sync)
- Create: `nightbot/server/src/bot/plugins/reports.ts` (context/slash `/report`, modal/preset reasons, multi-report threshold, auto-delete, interactive mod buttons, reporter DM notifications)
- Create: `nightbot/server/src/bot/events/wireEvents.ts`
- Test: `nightbot/server/src/__tests__/eventPlugins.test.ts`

**Interfaces:**
- Consumes: `MessageRenderer`, `VariableEngine`, `CaseService`, `RobloxService`, `UsageLogService`
- Produces:
  - `wireBotEvents(client)` attaching all Discord gateway listeners cleanly

- [ ] **Step 1: Write failing tests for Starboard super-reaction weighting & NSFW filter, Welcome screening/no-rejoin logic, Suggestions vote counter updates & action routing, and Reports threshold/auto-delete/moderator-protection logic**
- [ ] **Step 2: Run tests to verify failure**
- [ ] **Step 3: Implement all 6 event plugins and `wireEvents.ts`**
- [ ] **Step 4: Run tests and `tsc --noEmit` to verify pass**
- [ ] **Step 5: Commit Task 8**

---

### Task 9: Fastify v5 API Server, Discord OAuth2, RBAC Middleware & All REST Endpoints

**Files:**
- Create: `nightbot/server/src/api/server.ts`
- Create: `nightbot/server/src/api/middleware/auth.ts`
- Create: `nightbot/server/src/api/routes/auth.ts` (OAuth login, callback, ban-appeal `guilds.join` OAuth flow, logout, `/api/v1/me`, `/invite`)
- Create: `nightbot/server/src/api/routes/guilds.ts` (manageable servers list, pinned/preferences, live channels/roles/emojis/stickers/forum tags from Discord client)
- Create: `nightbot/server/src/api/routes/settings.ts` (core settings, per-server bot profile update/reset via Discord REST, dashboard permissions, reset modlogs, usage logs)
- Create: `nightbot/server/src/api/routes/commands.ts` (61+ commands CRUD, bulk edit, bulk toggle, aliases)
- Create: `nightbot/server/src/api/routes/plugins.ts` (Automod, AutoPunish, AutoReply, AutoSlowmode, CustomCommands + Categories + Import/Export, Logging, MessageBuilder + Publish/Edit/Resend, Moderation, ReactionRoles + Panel Publish, RecurringReminders + Pause/Duplicate, Report, Roblox + User Search/Exclusions, Starboard, Suggestions + Kanban Board CRUD/Reorder, Welcome + Test Message)
- Create: `nightbot/server/src/api/routes/forms.ts` (CRUD, responses review/approve/reject/delete + action execution, results stats aggregation, public submission & edit)
- Create: `nightbot/server/src/api/routes/appeals.ts` (config, public appeal eligibility & submit, staff review/accept/deny + auto unban/rejoin + lookup)
- Create: `nightbot/server/src/api/routes/docs.ts` & `nightbot/server/src/index.ts`
- Test: `nightbot/server/src/__tests__/apiRoutes.test.ts`

**Interfaces:**
- Consumes: `Zod` schemas from `@nightbot/shared`, all domain services, active `discord.js` client
- Produces:
  - `createFastifyApp(deps): Promise<FastifyInstance>`
  - Full REST JSON contract under `/api/v1/*`, health endpoint `/api/health`, `/invite`, and SPA fallback serving `web/dist/index.html`

- [ ] **Step 1: Write failing Fastify `app.inject()` integration tests covering Auth session verification, Guild RBAC enforcement (owner lock, manager role, granular page permissions), Forms validation/quiz scoring/one-per-member race guard, Ban Appeal snippet rejection & idempotent accept/deny, and Auto Reply trigger uniqueness validation**
- [ ] **Step 2: Run tests to verify failure**
- [ ] **Step 3: Implement Fastify app, auth, RBAC, all API routes, and `server/src/index.ts` entrypoint**
- [ ] **Step 4: Run tests and `tsc --noEmit` to verify pass**
- [ ] **Step 5: Commit Task 9**

---

### Task 10: HeroUI v3 Web Foundation, Black & Blue Theme, `i18n` (EN + AR RTL), Shell, `Ctrl+K` Palette & Shared Pickers

**Files:**
- Create: `nightbot/web/package.json`
- Create: `nightbot/web/tsconfig.json`
- Create: `nightbot/web/vite.config.ts`
- Create: `nightbot/web/index.html`
- Create: `nightbot/web/src/styles/app.css` (Tailwind v4 + `@heroui/styles` + Black & Blue CSS tokens + RTL utilities)
- Create: `nightbot/web/src/i18n/index.ts`, `en.json`, `ar.json`
- Create: `nightbot/web/src/lib/api.ts`, `authContext.tsx`, `toast.ts`
- Create: `nightbot/web/src/components/brand/NightBotLogo.tsx`
- Create: `nightbot/web/src/components/layout/AppShell.tsx`, `TopNavbar.tsx`, `Sidebar.tsx`, `ServerSwitcher.tsx`, `CommandPalette.tsx`, `UnsavedChangesBar.tsx`
- Create: `nightbot/web/src/components/pickers/ChannelPicker.tsx`, `RolePicker.tsx`, `EmojiPicker.tsx`, `StickerPicker.tsx`
- Create: `nightbot/web/src/components/common/ConfirmModal.tsx`, `PluginHeader.tsx`, `ResponsiveTable.tsx`, `TagInput.tsx`
- Test: `nightbot/web/src/__tests__/i18nAndTheme.test.ts`

**Interfaces:**
- Consumes: `@heroui/react` 3.2.9, `@heroui/styles` 3.2.9, `@nightbot/shared`
- Produces:
  - Complete HeroUI v3 Black & Blue shell, `Ctrl+K` Command Palette (`*`, `>`, `/`, `#`, `?`, `Ctrl+Enter`, `Ctrl+C`, local history), Language/RTL provider, `Shift+Click` delete confirm, and reusable Discord-aware pickers (role icons/colors/unmanageable lock, channel type icons/categories, searchable emoji/sticker pickers)

- [ ] **Step 1: Write failing tests for `en`/`ar` i18n key parity, RTL `dir` switching, and Command Palette prefix parser (`*`, `>`, `/`, `#`, `?`)**
- [ ] **Step 2: Run tests to verify failure**
- [ ] **Step 3: Implement HeroUI v3 theme CSS, `i18n`, NightBot SVG logo, `AppShell`, `CommandPalette`, `UnsavedChangesBar`, and Discord pickers**
- [ ] **Step 4: Run tests, `tsc --noEmit`, and `vite build` to verify pass**
- [ ] **Step 5: Commit Task 10**

---

### Task 11: Visual Embed Builder & Components V2 Builder (Edit, Discord Dark/Light Preview, Variables Autocomplete)

**Files:**
- Create: `nightbot/web/src/components/builders/DiscordMarkdown.tsx`
- Create: `nightbot/web/src/components/builders/VariablePickerTab.tsx`
- Create: `nightbot/web/src/components/builders/EmbedBuilder.tsx`
- Create: `nightbot/web/src/components/builders/ComponentsV2Builder.tsx`
- Create: `nightbot/web/src/components/builders/MessageEditorModal.tsx`
- Test: `nightbot/web/src/__tests__/buildersValidation.test.ts`

**Interfaces:**
- Consumes: `@nightbot/shared` Embed & ComponentsV2 Zod schemas + plugin variable lists
- Produces:
  - `<MessageEditorModal modeSupport="both" | "embed" value onChange availableVariables ... />` with `Edit`, `Preview` (Dark/Light toggle + Hide NightBot Profile), and `Variables` tabs + drag reorder + 40-component & character counters

- [ ] **Step 1: Write failing tests for Components V2 limit counter (40 components, 4000 chars), invalid URL/empty block validation errors, and plugin variable filtering**
- [ ] **Step 2: Run tests to verify failure**
- [ ] **Step 3: Implement EmbedBuilder, ComponentsV2Builder, DiscordMarkdown, and MessageEditorModal**
- [ ] **Step 4: Run tests and `vite build` to verify pass**
- [ ] **Step 5: Commit Task 11**

---

### Task 12: Core Dashboard Pages, Public Landing, Servers Selector, Built-in `/docs`, Commands & Usage Logs

**Files:**
- Create: `nightbot/web/src/pages/LandingPage.tsx`
- Create: `nightbot/web/src/pages/ServersPage.tsx` (Pinning, Owner badge, Quick Return toast, Invite)
- Create: `nightbot/web/src/pages/DocsPage.tsx` (Built-in NightBot docs for all 18 plugins + guides + variables)
- Create: `nightbot/web/src/pages/DashboardHome.tsx` (18 plugin cards grid + Jump to...)
- Create: `nightbot/web/src/pages/SettingsPage.tsx` (Core settings, Per-server Bot Profile w/ presets, Dashboard RBAC Matrix w/ sync, Danger Zone Reset Modlogs)
- Create: `nightbot/web/src/pages/CommandsPage.tsx` (61+ commands, category tabs w/ counts, Bulk Edit modal, Bulk Enable/Disable, 10 aliases, per-command roles/channels)
- Create: `nightbot/web/src/pages/UsageLogsPage.tsx` (Dashboard Logs w/ Dangerous chip + Command Logs)
- Create: `nightbot/web/src/pages/AccountRobloxPage.tsx` (User's linked Roblox account switch/unlink tab)

- [ ] **Step 1: Write tests for Docs data index completeness (every plugin & guide covered with zero Circle references) and Commands filter/bulk-edit helpers**
- [ ] **Step 2: Run tests to verify failure**
- [ ] **Step 3: Implement all core pages and connect React Router routes in `web/src/App.tsx`**
- [ ] **Step 4: Run tests, `tsc --noEmit`, and `vite build` to verify pass**
- [ ] **Step 5: Commit Task 12**

---

### Task 13: Plugin Management Pages (15 Plugins)

**Files:**
- Create: `nightbot/web/src/pages/plugins/AutomodPage.tsx`
- Create: `nightbot/web/src/pages/plugins/AutoPunishPage.tsx`
- Create: `nightbot/web/src/pages/plugins/AutoReplyPage.tsx`
- Create: `nightbot/web/src/pages/plugins/AutoSlowmodePage.tsx`
- Create: `nightbot/web/src/pages/plugins/CustomCommandsPage.tsx` (Categories, Sync perms, Cooldowns, Import/Export, Duplicate)
- Create: `nightbot/web/src/pages/plugins/LoggingPage.tsx` (9 groups, Event toggles & sub-events, Separate channels, Exclusions tab, Private Logs tab)
- Create: `nightbot/web/src/pages/plugins/MessageBuilderPage.tsx` (Draft/Publish/Publish Changes/Re-send/View/Duplicate/Delete)
- Create: `nightbot/web/src/pages/plugins/ModerationPage.tsx` (Modlog, Timeout vs Muted Role, Preset Reasons, all toggles)
- Create: `nightbot/web/src/pages/plugins/ReactionRolesPage.tsx` (Buttons/Reactions/Custom Message ID, Custom per-role DMs)
- Create: `nightbot/web/src/pages/plugins/RecurringRemindersPage.tsx` (Intervals, Days, First Post, Sticky/Delete modes, Pause/Duplicate)
- Create: `nightbot/web/src/pages/plugins/ReportPage.tsx` (Context/Slash command name, Preset/Modal reasons, Thresholds, Notify)
- Create: `nightbot/web/src/pages/plugins/RobloxPage.tsx` (Verified/Unverified roles, Group/Rank/Gamepass/Item Binds, Exclusions Roblox User Search, Prompt & Log message builders)
- Create: `nightbot/web/src/pages/plugins/StarboardPage.tsx`
- Create: `nightbot/web/src/pages/plugins/WelcomePage.tsx` (Regular/Bot autoroles, Screening wait, Join/Goodbye/Ban messages, Test Message)

- [ ] **Step 1: Write smoke render tests (Vitest + React/schema binding check) verifying every plugin page routes cleanly and matches shared Zod schemas**
- [ ] **Step 2: Run tests to verify failure**
- [ ] **Step 3: Implement all 14 plugin pages cleanly reusing `PluginHeader`, `MessageEditorModal`, `RolePicker`, `ChannelPicker`, and `UnsavedChangesBar`**
- [ ] **Step 4: Run tests, `tsc --noEmit`, and `vite build` to verify pass**
- [ ] **Step 5: Commit Task 13**

---

### Task 14: Complex Interactive Plugins & Public Portals (Forms + Ban Appeal + Suggestions Kanban Board)

**Files:**
- Create: `nightbot/web/src/pages/plugins/FormsListPage.tsx`
- Create: `nightbot/web/src/pages/plugins/FormEditorPage.tsx` (20 draggable pages, 50 draggable questions, 11 types, 16 validators, Quiz points, Actions, Auto-Close, Theme)
- Create: `nightbot/web/src/pages/plugins/FormReviewPage.tsx` (Pending/Archived/Responses tabs, Paste-detected flag, Approve/Reject/Delete, Results Tab w/ Recharts Bar & Pie charts)
- Create: `nightbot/web/src/pages/public/PublicFormPage.tsx` (`/forms/:guildId/:formId` — multi-page, progress bar, shuffle, paste detection, quiz score screen)
- Create: `nightbot/web/src/pages/plugins/BanAppealPage.tsx` (Settings, Drag-reorder question builder, Pending/Archived/Lookup/Filter review + Accept/Deny + internal comment)
- Create: `nightbot/web/src/pages/public/PublicBanAppealPage.tsx` (`/appeal/:guildOrSlug` — Discord auth, eligibility display, DM & Auto-Rejoin checkboxes)
- Create: `nightbot/web/src/pages/plugins/SuggestionsPage.tsx` (Settings, Slash/5-field Modal `/suggest` editor w/ Forum tag map, Review Buttons & Actions, Exclusions, Drag-and-drop Kanban Board)

- [ ] **Step 1: Write failing tests for Form answer validator (all 16 rules) & Quiz scorer + Kanban column ordering helper**
- [ ] **Step 2: Run tests to verify failure**
- [ ] **Step 3: Implement Forms Builder/Review/Public, Ban Appeal Config/Review/Public, and Suggestions Settings/Kanban Board**
- [ ] **Step 4: Run full test suite, `tsc --noEmit`, and `vite build`**
- [ ] **Step 5: Commit Task 14**

---

### Task 15: Full-Stack Verification, Browser Visual Audit & Awtad Host Deployment Package

**Files:**
- Modify/Verify: `nightbot/package.json` (`build`, `start`, `test`, `typecheck` scripts)
- Create: `nightbot/scripts/deploy-awtad.md` (Deployment checklist + `.env` key manifest)

- [ ] **Step 1: Run complete workspace checks (`npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run build`) and confirm zero errors and zero `circlebot`/`crcle.xyz` strings**
- [ ] **Step 2: Launch local server (with test/mock mode for Discord preview if tokens not yet entered) and verify UI visually using the `browser` subagent (or Playwright check) across Desktop & Mobile + Dark Black/Blue HeroUI rendering + EN/AR RTL toggle + `Ctrl+K` Command Palette**
- [ ] **Step 3: Collect `.env` credentials (`DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `MONGODB_URI`) from user, package & upload built `nightbot` bundle (`dist/`, `web/dist/`, `package.json`) to Awtad Host `NightBot` server (`fecc6df0-5886-4e35-89e9-059f5c417130`), install prod dependencies, start server, inspect `console_logs`, `server_status`, and curl `https://nightbot.awtadlabs.com/api/health`**
- [ ] **Step 4: Final self-review / verification-before-completion pass**
