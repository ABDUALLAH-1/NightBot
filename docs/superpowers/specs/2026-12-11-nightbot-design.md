# NightBot — Architecture & Full Product Design Specification

**Date:** 2026-12-11  
**Project:** NightBot (All-in-One Discord Bot + Web Dashboard)  
**Target Host:** Awtad Host (`NightBot` server — `nightbot.awtadlabs.com:20027`, leaving `NightUi` untouched)  
**Database:** MongoDB Atlas (strictly isolated database `nightbot`, never reading or modifying any other database/cluster collections)  
**Primary Language:** English (`en`), with full `i18n` + RTL support ready for Arabic (`ar`) toggle in the dashboard  
**UI System:** HeroUI v3 (`@heroui/react` v3.2.9 + Tailwind CSS v4 + React 19) in Dark Black & Electric Blue theme

---

## 1. Intent & Why

Build **NightBot**, an original, production-grade all-in-one Discord server management bot and web dashboard matching Circle Bot's entire functional scope, 18 plugins, command catalog, variable engine, message builders, permissions, and operational ergonomics—without any Circle Bot branding, copyrights, assets, or paywalls. Every capability (including features Circle gates behind Premium) is **100% unlocked** for all servers using NightBot.

### Goals
- Complete functional parity with Circle Bot across all **18 plugins**, **61+ built-in commands + context menu commands**, **16-category variable engine**, **Embed & Components V2 message builders**, **Command Palette (`Ctrl+K`)**, **Dashboard & Command Permissions**, **Usage Logs**, and **public Ban Appeal & Forms portals**.
- Clean, strictly typed TypeScript codebase split logically into `shared`, `server` (Bot + Fastify API + Scheduler), and `web` (React 19 + HeroUI v3 SPA).
- HeroUI v3 dark Black & Blue UI with English default and seamless live Arabic (`RTL`) switching support.
- Strict MongoDB database isolation (`MONGODB_DB_NAME=nightbot`) and single-server deployment on `NightBot` (`nightbot.awtadlabs.com:20027`).

### Non-Goals
- Payment gateways (Stripe/PayPal), subscription billing, or locking plugins/limits behind paid tiers.
- Modifying, reading, or deploying onto the separate `NightUi` server or interacting with any non-NightBot MongoDB database.
- Building a separate Roblox game server (verification works natively via Roblox public APIs + bio verification challenge, with optional Roblox OAuth2 support).

### Anti-Goals
- Leaving any `circlebot`, `crcle.xyz`, `Circle`, or Circle asset/emoji references in code, UI, docs, or embeds.
- Running `vite build` or Next.js SSR inside the production Node container when pre-built static assets served by Fastify are faster, leaner, and cleaner.
- Weak automod matching without Unicode/leet/whitespace normalization or missing role-hierarchy safety checks.

---

## 2. Constraints & Environment

- **Hosting (`awtad-hosting`):**
  - Server: `NightBot` (`id: fecc6df0-5886-4e35-89e9-059f5c417130`), `type: nodejs`, `startUpCommand: "node ."`, `address: nightbot.awtadlabs.com`, `port: 20027`.
  - User is upgrading the Awtad plan for higher RAM/CPU/disk; nonetheless, runtime must remain lean and respect `process.env.PORT || 20027` and `0.0.0.0` binding.
  - Only `NightBot` server may be touched; `NightUi` must remain completely untouched.
- **Database (MongoDB):**
  - Shared MongoDB Atlas cluster hosts another project's databases. NightBot connects using `MONGODB_URI` and explicitly binds Mongoose to `dbName: process.env.MONGODB_DB_NAME || "nightbot"` with `nb_` logical prefix awareness in collection names if desired, never enumerating or modifying other databases.
  - Because Node.js on Windows/some networks can hit `querySrv ECONNREFUSED`, the DB bootstrap supports both `mongodb+srv://` and direct `mongodb://` URIs plus an optional configurable DNS fallback (`MONGODB_DNS_SERVERS=1.1.1.1,8.8.8.8`) via `node:dns` if SRV lookup fails.
- **Secrets (via `.env`, never committed):**
  - `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI` (`https://nightbot.awtadlabs.com/api/auth/callback` + localhost dev fallback), `MONGODB_URI`, `MONGODB_DB_NAME=nightbot`, `SESSION_SECRET`, `PORT=20027`, `PUBLIC_URL=https://nightbot.awtadlabs.com`, optional `ROBLOX_CLIENT_ID` / `ROBLOX_CLIENT_SECRET`.
- **Discord Platform Limits & Intents:**
  - Gateway Intents: `Guilds`, `GuildMembers`, `GuildModeration`, `GuildEmojisAndStickers`, `GuildVoiceStates`, `GuildMessages`, `GuildMessageReactions`, `DirectMessages`, `MessageContent`, `GuildScheduledEvents`, `AutoModerationConfiguration`, `AutoModerationExecution`, `GuildInvites`.
  - Partials: `Message`, `Channel`, `Reaction`, `GuildMember`, `User`.
  - Discord API Limits enforced in shared validation: Embeds (title 256, description 4096, fields 25, field name 256, field value 1024, footer 2048, author 256, URL 2048, total 6000); Components V2 (`MessageFlags.IsComponentsV2`, max 40 components total, 4000 text chars total, max 3 text displays/section, max 10 items/media gallery, max 5 buttons/action row); Timeouts max 28 days; BulkDelete max 100 messages < 14 days old.

---

## 3. Chosen Architecture

### Why Unified TypeScript Modular Monolith + Pre-built HeroUI Static SPA
1. **Selected Approach:** Single TypeScript Node.js runtime (`node dist/server/index.js`, invoked via `node .`) running:
   - **Fastify v5 HTTP Server:** Serves pre-built static `web/dist` SPA, Discord OAuth2 auth + HTTP-only encrypted session cookies, Dashboard REST API (`/api/v1/*`), Public Appeal Portal (`/appeal/*`), Public Forms Portal (`/forms/*`), Public Built-in Docs (`/docs/*`), and live SSE/polling updates.
   - **Discord.js v14 Client:** Shares the exact same Mongoose connection pool and in-memory GuildConfig cache. When a user saves any plugin setting in the dashboard, the API writes to MongoDB, logs a `UsageLog`, updates the in-memory guild cache immediately, and syncs guild slash commands / per-server profile / scheduled jobs with zero IPC delay.
   - **Scheduler Engine:** MongoDB-persisted job runner polling every 5 seconds for exact execution (surviving restarts!) for Temp Bans, Temp Mutes, Temp Channel Locks, Personal Reminders (`/remindme`), Recurring Reminders, Form Auto-Close, plus an in-memory rolling window tracker for Auto Slowmode and Automod spam/flood detection.
   - **Frontend (`web/`):** Built locally with Vite + React 19 + `@heroui/react` v3.2.9 + Tailwind CSS v4 + `react-i18next` + `@dnd-kit` (for dragging form pages, questions, and Kanban suggestion cards) + `recharts` (for Form Results Bar & Pie charts).
2. **Why alternatives were rejected:**
   - *Next.js SSR + Bot in same container:* Adds unnecessary SSR hydration overhead, large build/runtime footprint, and forces API-to-bot synchronization over HTTP/Redis when both sit on one host.
   - *Two separate Node processes (`bot.js` + `api.js`):* Doubles V8/Mongoose heap overhead and adds cross-process cache invalidation complexity for zero gain on a single-container host.
   - *Clean modular boundary inside our monolith:* `server/src/bot`, `server/src/api`, `server/src/scheduler`, `server/src/db`, and `shared/` are decoupled via service interfaces so splitting into microservices with Redis pub/sub later requires minimal effort.

---

## 4. Directory Structure

```text
nightbot/
├── package.json                  # Root entrypoint ("main": "dist/server/index.js"), workspaces/scripts
├── tsconfig.base.json
├── .env.example
├── shared/                       # Shared TS types, Zod schemas, Variable/Time/Command definitions
│   └── src/
│       ├── types/                # GuildConfig, Plugins, Embed, ComponentsV2, Commands, Forms, Suggestions
│       ├── schemas/              # Zod validators shared by Fastify & React forms
│       ├── constants/            # 61+ built-in commands metadata, 18 plugins registry, Discord limits
│       └── utils/                # Time parser & validation helpers
├── server/
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts              # Bootstrap: DNS check, DB connect, Discord login, Scheduler, Fastify listen
│       ├── config/               # Typed env config
│       ├── db/
│       │   ├── connection.ts     # Isolated `nightbot` DB Mongoose connection
│       │   └── models/           # All Mongoose schemas with indexes & TTLs
│       ├── services/             # Shared domain services (GuildConfigCache, VariableEngine, MessageSender, CaseService, PermissionService, UsageLogService, RobloxApiService, AutoPunishService, ExportCodeService)
│       ├── bot/
│       │   ├── client.ts         # discord.js v14 Client + Intents + Cache tuning
│       │   ├── commands/         # All 61+ slash/prefix commands + 6 context menu commands
│       │   ├── events/           # Ready, InteractionCreate, MessageCreate/Update/Delete/BulkDelete, GuildMemberAdd/Remove/Update, GuildBanAdd/Remove, Role/Channel/Emoji/Sticker/Invite/AutoMod/Voice/ScheduledEvent/Reaction handlers
│       │   └── plugins/          # Automod engine, AutoReply matcher, AutoSlowmode controller, Starboard processor, ReactionRoles handler, Welcome handler, Suggestions/Reports handlers
│       ├── scheduler/            # Persistent MongoDB job runner (temp mod, reminders, recurring, auto-close)
│       └── api/
│           ├── server.ts         # Fastify + CORS + Cookie/JWT + Static SPA fallback
│           ├── middleware/       # Auth guard, Guild RBAC (Owner / Admin / ManageGuild / ManagerRole / Granular Page Perm)
│           └── routes/           # auth, guilds, settings, commands, plugins/*, appeals, forms, public, usage-logs, docs
└── web/
    ├── package.json              # Vite + React 19 + @heroui/react v3.2.9 + Tailwind v4
    ├── index.html
    └── src/
        ├── styles/               # Tailwind v4 + HeroUI v3 Black & Blue theme tokens
        ├── i18n/                 # en.json (default) & ar.json (RTL ready) + LanguageContext
        ├── lib/                  # API client, permissions helpers, Discord markdown renderer, variable autocomplete
        ├── components/
        │   ├── layout/           # AppShell, TopNavbar, Sidebar, ServerSwitcher, UnsavedChangesBar, CommandPalette (Ctrl+K)
        │   ├── pickers/          # ChannelPicker (w/ icons & categories), RolePicker (w/ colors, icons & manageability lock), EmojiPicker (search + guild emojis), StickerPicker (w/ preview)
        │   ├── builders/         # EmbedBuilder (Edit/Preview Dark+Light/Variables), ComponentsV2Builder (TextDisplay, Container, Section, MediaGallery, Separator, ButtonRow, Validation), MessageEditorModal
        │   └── common/           # ConfirmModal (w/ Shift+Click bypass), PluginHeader, TagInput, DataTable
        └── pages/
            ├── LandingPage.tsx
            ├── ServersPage.tsx   # Manageable servers, pinned servers, Owner badge, Quick Return toast
            ├── DocsPage.tsx      # Built-in searchable NightBot docs
            ├── DashboardHome.tsx # Plugin grid overview + Jump to...
            ├── SettingsPage.tsx  # Core settings, Per-Server Profile, Dashboard Permissions, Danger Zone
            ├── CommandsPage.tsx  # 61+ commands, categories, Bulk Edit, Aliases, Per-command perms
            ├── UsageLogsPage.tsx # Dashboard Logs (w/ Dangerous badge) & Command Logs
            ├── plugins/          # Dedicated rich pages for all 18 plugins + Forms Review/Stats + Suggestions Kanban Board + Ban Appeal Review
            └── public/           # Public Form Submission page (/forms/:guildId/:formId), Public Ban Appeal page (/appeal/:guildOrSlug), User Roblox Account tab
```

---

## 5. Data Model & MongoDB Isolation

All NightBot collections live exclusively inside the **`nightbot`** database (`MONGODB_DB_NAME=nightbot`), keeping complete isolation from any sibling project databases in the MongoDB cluster.

### Core Collections
1. **`guild_configs`** (`_id: guildId`):
   - `core`: `{ prefix, enablePrefixCommands, ignoredChannels[], ignoredRoles[], restrictToMods, restrictSayToMods, useDiscordReply, respondWithEmbeds, botProfile: { nickname, avatarUrl, bannerUrl, bio } }`
   - `dashboardPermissions`: `{ lockToOwnerOnly, managerRoles[], entries: [{ id, targetType: 'role'|'user', targetId, syncedToEntryId?, pages: Record<PageKey, { view, create, edit, delete }> }] }` (up to 50 entries)
   - `commands`: `Record<commandName, { enabled, aliases[], requiredRoles[], ignoredRoles[], requiredChannels[], ignoredChannels[], noPermissionMessage? }>`
   - `plugins`: `{ enabledPlugins: Record<PluginId, boolean>, moderation, automod, autoPunish, autoSlowmode, logging, starboard, welcome, suggestions, report, banAppeal, roblox, reactionRolesSettings }` (lightweight per-guild configs; multi-item plugins live in dedicated collections below for unbounded scale and fast queries).
   - `caseCounter`: Atomic `$inc` counter preventing duplicate moderation case numbers under concurrency.
2. **`mod_cases`** (`{ guildId, caseNumber }`, unique compound index):
   - `action` (`warn`, `mute`, `unmute`, `kick`, `softban`, `ban`, `unban`, `lock`, `unlock`), `targetId`, `moderatorId`, `reason`, `durationMs?`, `expiresAt?`, `active`, `voided`, `voidedBy?`, `voidedAt?`, `automatic` (boolean), `points`, `modlogChannelId?`, `modlogMessageId?`, `savedRoles[]?` (for role-mute restoration), `createdAt`.
3. **`member_notes`** (`{ guildId, targetId, noteId }`):
   - `noteId` (short unique ID), `authorId`, `content`, `history: [{ content, editedBy, editedAt }]`, `createdAt`.
4. **`automod_infractions`** (`{ guildId, userId, createdAt }`, TTL index `300s` = 5-min cooldown window):
   - Tracks filter violations per user for Repeat Offender escalation.
5. **`custom_commands`** (`{ guildId, name }`, unique per guild) & **`command_categories`** (`{ guildId, name }`) & **`command_exports`** (`{ code, payload, sourceCommandId }`):
   - Supports description, usages, examples, categoryId, enabled, response (`content`, `embed`, `componentsV2`), responseChannelId, deleteAfterSec, requiredArgs, allowMentions, deleteTrigger, permissions (`requiredChannels/Roles`, `ignoredChannels/Roles`), cooldown (`seconds`, `type: 'user'|'global'`, `message`), `splitArgsWithPipe`, `suppressCommandOutput`.
6. **`auto_replies`** (`{ guildId, name }`):
   - `triggers[]` (1–10 items: `{ type, value, wildcard }`), `responseType` (`message` | `reaction`), `reactions[]` (up to 10 emojis), `message` (`content`, `embed`, `componentsV2`, `stickerId`), `responseChannelId`, `deleteAfterSec`, `useReply`, `deleteTrigger`, `allowMentions`, `permissions`, `enabled`.
7. **`reaction_role_panels`** (`{ guildId, channelId, messageId }`):
   - `name`, `creationType` (`buttons` | `reactions` | `custom_message`), `message` (embed/Components V2), `roles[]` (`{ emoji, label, style, roleId, allowedRoles[], ignoredRoles[], customJoinDm?, customLeaveDm? }`), `globalAllowedRoles[]`, `globalIgnoredRoles[]`, `dmOnToggle`.
8. **`saved_messages`** (`{ guildId, name }`, unique name per guild):
   - Message Builder documents: `name`, `channelId`, `publishedChannelId?`, `publishedMessageId?`, `hasUnpublishedChanges`, `allowMentions`, `payload` (plain/embed or Components V2).
9. **`recurring_reminders`** (`{ guildId }`):
   - `name`, `channelId`, `payload`, `intervalValue`, `intervalUnit` (`minutes`|`hours`|`days`|`weeks`|`months`), `daysOfWeek[]`, `firstPostAt`, `nextRunAt`, `autoDeleteMode` (`none` | `sticky_if_not_bottom` | `always_delete_resend`), `lastMessageId?`, `enabled`, `pausedUntil?`.
10. **`forms`** (`{ guildId, slug }`) & **`form_responses`** (`{ formId, guildId, respondentId, status }`):
    - Stores pages (up to 20), questions (up to 50, 11 types, validations, quiz answers/points), theme, response settings (including account/member age requirements), auto-close config, approval/rejection actions, and responses (with `pastedFields[]`, `quizScore`, `maxScore`, `isTest`, `editCount`, `reviewStatus`, `reviewerId`, `reviewComment`, `dmConsent`).
11. **`ban_appeals`** (`{ guildId, userId, status }`):
    - Answers, `banReasonSnapshot`, `dmOnReview`, `autoRejoin`, `reviewedBy?`, `reviewComment?`, `logMessageId?`, `createdAt`, `reviewedAt?`.
12. **`suggestions`** (`{ guildId, suggestionNumber }`) & **`suggestion_columns`** (`{ guildId, order }`):
    - Author, channel/thread/message IDs, submission style (`slash` | `modal`), fields/answers, `status`, `columnId`, `order`, `upvoters[]`, `downvoters[]`, `lastActionName?`, `reviewedBy?`, `reviewReason?`.
13. **`reports`** (`{ guildId, targetType, targetId, messageId? }`):
    - Tracks distinct `reporters: [{ userId, reason, anonymous, createdAt }]`, `status` (`queued`|`forwarded`|`resolved`|`discarded`), `queueMessageId?`, `autoDeleted`.
14. **`starboard_posts`** (`{ guildId, sourceMessageId }`, unique):
    - `sourceChannelId`, `starboardMessageId`, `starCount`, `authorId`.
15. **`roblox_links`** (`{ discordUserId }`) & **`roblox_guild_exclusions`** (`{ guildId, robloxUserId }`):
    - Linked Roblox ID, username, verifiedAt, pending challenge code.
16. **`scheduled_tasks`** (`{ executeAt, status }`):
    - Unified durable scheduler queue for `temp_ban_expire`, `temp_mute_expire`, `temp_lock_expire`, `personal_reminder`.
17. **`usage_logs`** (`{ guildId, kind, createdAt }`):
    - Stores dashboard changes (`dangerous: boolean`, actorId, actorTag, summary) and command executions; indexed descending by `createdAt` (last 50+ retrieved fast).
18. **`message_cache`** (`{ messageId }`, TTL `432000s` = 5 days):
    - Caches message content, authorId, channelId, guildId, attachment URLs, stickers, embeds, polls, reply reference so Message Delete / Edit / Bulk Delete logs work even across bot restarts!
19. **`user_sessions`** (`{ sessionId }`, TTL) & **`user_preferences`** (`{ userId }`):
    - Encrypted Discord OAuth tokens, pinned guilds order, theme/language (`en` | `ar`), quick-return last guild flag.

---

## 6. Complete Feature & Plugin Specification

### A. Shared Engines
1. **Variable Engine (`VariableEngine`):**
   - Resolves `{...}` tokens recursively with escaping & safety caps across plugin contexts:
     - **User:** `{user}`, `{user.mention}`, `{user.username}`, `{user.globalName}`, `{user.tag}`, `{user.discriminator}`, `{user.id}`, `{user.nickname}`, `{user.nick}`, `{user.displayName}`, `{user.avatar}`, `{user.avatarURL}`, `{user.staticAvatarURL}`, `{user.premiumSince}`, `{user.joinedAt}`, `{user.joinedAtTimestamp}`, `{user.createdAt}`, `{user.timestamp}`.
     - **Channel:** `{channel}`, `{channel.mention}`, `{channel.name}`, `{channel.id}`, `{channel.position}`, `{channel.type}`, `{channel.typeName}`, `{channel.parentName}`, `{channel.parentID}`, `{channel.rateLimitPerUser}`, `{channel.topic}`, `{channel.createdAt}`, `{channel.timestamp}`, `{channel.bitrate}`, `{channel.userLimit}`.
     - **Server:** `{server}`, `{server.name}`, `{server.id}`, `{server.icon}`, `{server.iconURL}`, `{server.banner}`, `{server.bannerURL}`, `{server.splash}`, `{server.splashURL}`, `{server.prefix}`, `{server.shard}`, `{server.memberCount}`, `{server.membersSuffix}`, `{server.description}`, `{server.defaultNotifications}`, `{server.owner}`, `{server.ownerID}`, `{server.premiumSubscriptionCount}`, `{server.boosterCount}`, `{server.premiumTier}`, `{server.boosterLevel}`, `{server.maxEmojis}`, `{server.joinedAt}`, `{server.joinedAtTimestamp}`, `{server.createdAt}`, `{server.timestamp}`.
     - **Server Events:** `{events}`, `{events.XYZ}`, `{events.map:[...]|sep}`, `{events.EVENT.XYZ}` (all properties: `name`, `id`, `description`, `entityID`, `image`, `imageURL`, `userCount`, `location`, `startTime`, `endTime`, `channel.XYZ`, `server.XYZ`).
     - **Reply (AR/CC):** `{reply}`, `{reply.jumpLink}`, `{reply.id}`, `{reply.content}`, `{reply.createdAt}`, `{reply.timestamp}`, `{reply.editedTimestamp}`, `{reply.channel.XYZ}`, `{reply.server.XYZ}`, `{reply.user.XYZ}`.
     - **Arguments (CC):** `{splitArgsWithPipe}`, `{N}`, `{N+}`, `{N.user.XYZ}`, `{N.channel.XYZ}`, `{N.role.mention|name|id|color|icon|iconURL|position|members|createdAt}`.
     - **Commands (CC):** `{c!<command> <args>}` (up to 5 per CC, supports built-in command aliases, inner variable expansion, argument splitting, bypasses inner command perms, respects `suppressCommandOutput`).
     - **Pick & Random:** `{pick:A, B, C}`, numbered `{pick1:...}`..`{pickN:...}` + `{pick{1}}` dynamic lookup, `{randomnumber:min-max}` (`0`–`1,000,000`).
     - **React (CC):** `{react:emojiOrCustomId}` (max 3 reactions attached to CC response).
     - **Cooldown (CC):** `{cooldownExpires.full}`, `{cooldownExpires.relative}`.
     - **Time:** `{time}`, `{time:F|d|D|t|T|R}`, `{time:unix}`, `{time:unix:F|d|D|t|T|R}`.
     - **Forms:** `{user.*}`, `{form}`, `{form.name}`, `{form.maxScore}`, `{maxScore}`, `{form.score}`, `{score}`, `{form.result}`, `{result}`, `{form.reviewer.*}`, `{reviewer.*}`, `{form.comments}`, `{comments}`, `{reason}`, `{form.reason}`.
     - **Suggestions:** `{suggestion}`, `{suggestion.status}`, `{suggestion.upvotes}`, `{suggestion.downvotes}`, `{command.1|2.name|answer}`, `{form.1..5.label|name|answer}`, `{reviewer.user.*}`, `{reviewer.reason}`.
     - **Roblox:** `{roblox.username}`, `{roblox.id}`, `{roblox.profile}`, `{roblox.createdAt}`, `{roblox.timestamp}`, `{roblox.daysOld}`, `{user.daysOld}`.
     - **NightBot Emojis:** Brand-owned NightBot SVG/custom check/x/info/logo emojis configurable via `.env`/config.
2. **Time Parser (`parseDuration`):**
   - Case-insensitive multi-unit parser supporting spaces/commas (`2 hours, 15 minutes`, `2hrs 15mins`, `a day an hour`), `"a"` / `"an"` = `1`, all aliases (`m/ms/min/mins/minute/minutes`, `h/hs/hr/hrs/hour/hours`, `d/ds/day/days`, `w/ws/wk/wks/week/weeks`, `mo/mos/mon/mons/mth/mths/month/months`, `y/ys/yr/yrs/year/years`), and automatically separates trailing reason text (`1h Being naughty` -> `{ durationMs: 3600000, rest: "Being naughty" }`).
   - Enforces per-command bounds: Ban (`1m–3y`), Lock (`1m–1w`), Mute (`1m–1mo`, or `1m–28d` when Discord Timeouts active), Purge (`1m–2w`), Remindme (`1m–1y`), Slowmode (`0s–6h`).
3. **Message Sender (`MessageBuilder` / Discord API v10+):**
   - Renders either **Content + Rich Embed** OR **Components V2** (`MessageFlags.IsComponentsV2`: `TextDisplay`, `Container` w/ accentColor & spoiler, `Section` w/ `Thumbnail` or `Button` accessory, `MediaGallery`, `Separator`, `ActionRow` buttons) with live validation against Discord's 40-component / 4000-char limits.

### B. Built-in Command Catalog (61 Core Commands + Fun Commands + 6 Context Menu Commands)
All commands support both **Slash Commands (`/`)** and **Prefix Commands** (when `enablePrefixCommands` is on), per-command enable/disable, custom aliases (up to 10), `requiredRoles`, `ignoredRoles`, `requiredChannels`, `ignoredChannels`, and custom `noPermissionMessage`. Core commands (`diagnose`, `help`, `ping`) cannot be disabled.
- **Information (8):** `docs`, `help` (`help <cmd>`, `help <category>`, `help custom`), `info`, `ping` (`ping ms`), `plugins` (filter enabled/disabled), `shard`, `status`, `uptime` (`up`).
- **Moderation (25):** `ban` (+ duration, `--silent`, reply-to-moderate), `case` (`case <id>`, `case last`), `clean` (bot messages), `editcase` (`reason` alias, edit time or reason, `last`), `inviteinfo`, `kick`, `lock` (+ duration), `locked`, `moderations` (`all` / `permanent` / failed expirations), `modlogs` (filter by action/before/after, sort order, overview/notes/modlogs button tabs), `modstats` (guild leaderboard & user breakdown w/ action filter & date range), `mute` (+ duration, `--silent`), `note` (`add`, `edit`, `remove` incl. `last` & `all`), `notes` (`list`, `view <id>` w/ edit history), `points` (Auto Punish points), `presets` (`view` w/ search), `purge` (count + subcommands: `bots`, `notbots`, `embeds`, `gifs`, `uploads`, `voice-notes`, `polls`, `stickers`, `system`, `reactions`, `contains`, `excludes`, `startswith`, `endswith`, `[time]`, reply-until), `slowmode` (`slow`), `softban`, `transfermodlogs` (admin-only w/ confirmation + modlog), `unban`, `unlock`, `unmute`, `void` (single case, user all, or by action + button confirmation), `warn`.
- **Admin (14):** `addrole` (w/ color), `dashboard` (`plugin` alias), `delrole`, `diagnose` (`botbroke`, `checkwhatibroke` — inspects bot/channel/plugin permissions & config), `editchannel` (name, topic, slowmode, nsfw, bitrate, userLimit, category), `editrole` (name, position, permissions incl. Pin Messages / Timeout / Manage Events, mentionable, hoist, color incl. gradient/holographic/clear, icon), `listmods` (`mods`), `members` (role inclusion + `and` + `not`), `nick`, `prefix`, `role` (toggle select menu or `add`/`remove`/`info`/`query`/`mentionable`/`hoisted`/`permissions` + Role Safety Check blocking non-admins from granting Admin/ManageGuild roles!), `roles` (`#01` numbered, filter query/bot/user), `say` (plain/`-e`/`-i`/`-c` color, optional channel, replies to replied msg, ephemeral slash response), `testfilter` (dry-run Automod filter test).
- **Roblox (3):** `getroles`, `update`, `verify` (with `/verify bypass` subcommand / `verifybypass` prefix alias for admins).
- **Utility (11):** `avatar` (server vs global), `emojis` (`emotes` w/ search, specific info, `full`, server limits), `enlarge` (emojis + role icons), `membercount`, `quote` (message URL/ID/query, forwarding/embed w/ attachments & stickers), `remindme` (`set`, `list`, `edit`, `duplicate`, `remove` multi, reply-to-message, DM snooze buttons), `report` (`user` & `message`), `roleinfo` (incl. gradient/holographic role colors, mod/admin status), `serverinfo`, `suggest` (slash or modal form), `whois` (`whodat` w/ badges, server roles, booster since, membership screening warning, mod/admin badge).
- **Fun Category (9 optional commands, enabled by default):** `animal`, `bird`, `catfact`, `dadjoke`, `dog` (breed), `dogfact`, `joke`, `panda`, `yomama`.
- **Context Menu Commands (6):** User: `Ban User`, `Mute User`, `View Modlogs`, `View Points`, `Update Roblox`; Message: `Report Message` (renamable in Report settings).

### C. All 18 Plugins
1. **Core Settings:** Prefix, Enable Prefix Commands, Ignored Channels/Roles, Mod-only commands, Say mod-only, Discord reply mode, Embed-all responses, Per-Server Bot Profile (Nickname, Avatar + Presets, Banner, Bio, Reset Profile), Danger Zone (`RESET ALL MODLOGS` with confirmation).
2. **Automod:** 18 filters (* = configurable threshold/criteria): Anti-Spam, Multi-User Spam (Chat Flood)*, Common Scam/Abuse Patterns (phishing domains/fake nitro/crypto patterns), Bad Words (+ Anti-Bypass normalization for zero-width chars, leetspeak, homoglyphs, spaced chars, checks message + polls), Image Spam, Stickers, Invite Links (incl. `discord.com/invite\code` bypasses), Excessive Caps*, Duplicated Text*, Emoji Spam*, Anti-Mention (VIP members/roles)*, Links (all / banned / allowed domains w/ subdomain handling)*, Files (blocked extensions)*, Newlines*, Mass-Mentions*, No Headers, Max Message Length*, Ghost Mentions (deleted message w/ mentions; won't downgrade longer existing timeouts). Actions: Disabled, Delete, Warn Author, Delete & Warn Author. Per-filter custom warning message, per-filter log channel, per-filter ignored channels/categories/roles, DM user on warn, Repeat Offenders (max infractions in 5-min window -> warn/temp-mute/perm-mute/kick/softban/temp-ban/perm-ban).
3. **Auto Punish:** Points mode (assign 0–1000 points to warn, mute, kick, softban, ban; rules triggered when accumulated points in optional timeframe >= X) + Thresholds mode (count specific action or `moderated` total in optional timeframe >= N). Executes escalation punishment automatically and logs a mod case.
4. **Auto Reply:** Up to 10 trigger aliases per rule across 13 trigger types (Text exact/wildcard/`{*}`, Message Pinned, Boost, Boost Level 1/2/3, Any/Specific Sticker, Any/Specific Custom Emoji, Discord Invite, Spotify Invite, Poll). Responses: Send Message/Embed/Components V2/Sticker or Add Reaction (up to 10 emojis). Options: response channel, delete-after seconds, Discord reply, delete original, allow mentions, required/ignored channels & roles, duplicate/enable/disable.
5. **Auto Slowmode:** Managed channels list with Fully Managed mode (activity-adaptive EMA) or Message Threshold mode (messages per window -> step up/down slowmode cleanly within min/max bounds, ignoring bots and slowmode-bypass members).
6. **Ban Appeal:** Public appeal page (`/appeal/:guildId` or vanity slug `/appeal/:slug`), Discord OAuth login, ban verification, Banned Reason Snippets blocklist, Allow Temp Bans + minimum ban duration, Allow Multiple Appeals + cooldown days, Appeal Turnaround (manual days or Auto average of last 1,000 reviewed), Appeal Manager & Alert roles, Appearance customization (banner, title, description w/ `{server.name}` & `{appealTurnover}`, button label & accent hex), Drag-reorderable Form Builder (9 types: Short/Long Answer w/ char limits & descriptions, Dropdown, Multiple Choice, Checkboxes w/ Allow Multiple, Linear Scale, Info/Warning/Danger boxes), Submission checkboxes (DM on review, Auto re-add via `guilds.join`), Dashboard Review page (Pending, Archived, Lookup by User ID showing all appeals, Filter by reviewer/user/status, Accept/Deny + internal comments + reply to appeal log embed).
7. **Custom Commands:** Full CRUD, Duplicate, Enable/Disable, Categories (add/edit/delete, move command, sync permissions across category), Command Information (description/usages/examples for `/help custom`), Per-user or Global Cooldowns w/ `{cooldownExpires}` message, `{c!...}` command execution, `{react:...}`, `{splitArgsWithPipe}`, `{pick...}`, `{randomnumber}`, Embed/Components V2, Import/Export opaque share codes (strips server-specific channels/roles on import).
8. **Forms:** Drag-reorderable multi-page builder (max 20 pages, 50 questions, 25 options/question), 11 block/question types (Short, Paragraph, Multiple Choice, Checkboxes, Dropdown, Linear Scale, Date, Time, Info/Warning/Danger Box), 16 Answer Validators w/ custom error msg, Paste Detection tracking, Custom Form Theme (colors, font, header image, background banner, progress bar, shuffle questions), Access & Response Rules (Server members only, Min account age, Min server member age, Application Mode toggle, Anonymous responses, Submit another link, One per member, Cooldown days, Allow edit after submit + edit limit), Quiz Mode (points/question, passing score, show missed/correct/points, auto-approve/reject), Automatic Approval/Rejection Actions (Send Channel Message, Send DM w/ respondent consent, Add/Remove Roles), Auto-Close (by date duration or max responses + notification), Review UI (Pending/Archived or Responses, Search/Filter, Test badge, Approve/Reject/Delete, Results Tab w/ Bar & Pie charts!).
9. **Logging:** 9 event groups (Message, Member, Server, Role, Channel, Emoji, Sticker, Discord AutoMod, Invite — 30+ granular events & sub-update fields), Embed vs Compact mode, Separate logging channels per event, Per-event Embed Color Choice (specific/random) or Compact Emoji, Per-event Ignored Channels & Roles, Private Channel Logs (dedicated sensitive channels), Bulk Message Delete `.txt` transcript attachment, Audit Log correlation for moderator attribution, Message Cache (5-day MongoDB TTL + attachment/sticker/poll/reply capture).
10. **Message Builder:** Saved reusable messages, unique names (max 100 chars), channel selector, Plain/Embed or Components V2, Allow Mentions, Draft vs Published lifecycle, `Publish`, `Publish Changes` (edits in-place or deletes old & posts in new channel if moved), `Re-send as new message`, `View Message` jump link, `Duplicate`, `Delete` (optional keep/delete Discord message).
11. **Moderation:** Full 25-command suite, Modlog channel & Embed/Compact mode, Moderator Roles, Ban Delete Days (0–7), Mutes via Discord Timeout OR Muted Role (with role backup & restore on unmute + required duration option), Preset Reasons (shortcut <16 chars no spaces -> full reason + slash autocomplete), Configuration toggles (Require reasons, Show reason/case# on confirmation, DM on mod + Show mod username + `--silent`, Delete mod invocation, Reply-to-moderate, Silent on success, Allow purge pinned, Show voided cases, Modlogs sort order & default page, Reply to original ban/mute modlog on unban/unmute).
12. **Reaction Roles:** 3 creation modes (Buttons, Legacy Reactions, Custom Message ID), Role Safety lock preventing non-manageable/admin-escalation roles, optional button emojis, duplicate emoji allowed on buttons, Global & Per-Role Allowed/Ignored roles, DM on toggle + Per-Role Custom Join/Leave DM messages.
13. **Recurring Reminders:** Name, target channel, Plain/Embed/Components V2 message, Interval + Unit (min/hr/day/wk/mo), Days-of-week filter, First Post Date/Time, Auto-delete old modes (`Don't resend if still bottom` sticky mode, `Always delete & resend`), Enable/Disable w/ next-post time picker, Pause until date/time, Duplicate.
14. **Report:** Message context menu + `/report message` & `/report user` (customizable command names), Report Queue Channel, Notify/Blocked/Exempt roles, Preset Report Reasons vs Custom Modal Reason, Allow Anonymous Reports, Require Multiple Reports threshold, Auto-Delete on report threshold, Notify Reporters DM on resolution, Interactive Queue Embed buttons (Discard, Delete Message, Quick Moderate menu incl. Warn/Timeout/Kick/Softban/Ban/Add Note; protects mods/admins from moderation buttons).
15. **Roblox:** Primary verification via Roblox Public API + Profile Bio verification code (zero third-party game needed!) plus optional Roblox OAuth2 flow if credentials configured; Verified & Unverified roles; Send/Customize Verification Prompt (Embed/Components V2 + button); Verification Log Channel w/ customizable per-log messages & Roblox variables; Group / Specific Ranks / Gamepass / Marketplace Item Binds; Excluded Roblox Users search (via Roblox username/ID + avatar headshot) & Alert or Auto-Ban; Minimum Roblox Account Age (days); Nickname sync toggle & enforcement on message/update; Dashboard Roblox Tab (view/switch/unlink).
16. **Starboard:** Starboard channel, Custom Emoji, Required Reactions, Super Reaction Value weight, Embed Color Choice (Specific HEX / User Role Color / Bot Role Color / Random), Ignored Channels & Roles, Allow self-star, Show attachments (w/ NSFW channel safety guard), Show replied-to message, Show nickname.
17. **Suggestions:** Suggestions channel (Text or Forum), `/suggest` submission style: Slash Command (1–2 args) or Discord Modal Form (up to 5 fields incl. text, paragraph, dropdown, checkbox group, radio group, file upload + Forum tag mapping per choice), New Suggestion Message (Embed/Components V2 + suggestion variables), Suggestion Managers & Notify roles, Review Buttons & Actions (set status, edit/send message, remove review/vote buttons, prompt manager reason modal, auto-move Kanban column), Member Voting (configurable Upvote/Downvote buttons + live counter updates), Exclusions (ignored channels/roles/users, excluded phrases, show matched phrases, filter Automod bad words), Suggestions Kanban Board (custom columns, default column, drag-and-drop cards, per-column search, card detail modal).
18. **Welcome:** Multi-role Regular Autoroles (ignore bots toggle), Multi-role Bot Autoroles, Wait for Membership Screening, Join / Goodbye / Ban Messages (Plain/Embed/Components V2, Join DM toggle, Delete After minutes, Don't resend on rejoin, Test Message button w/ test indicator badge).

---

## 7. HeroUI v3 Black & Blue UI/UX & Internationalization (`i18n`)

- **Color Palette & Tokens (`HeroUI v3` + Tailwind CSS v4):**
  - Background Canvas: `#05070B` (Obsidian Black)
  - Elevated / Sidebar Surface: `#0A0E17`
  - Card / Panel Surface: `#0F1624` with subtle `#1D2A44` hairline border
  - Primary Accent: `#006FEE` / `#3B82F6` (HeroUI Electric Blue) & `#38BDF8` (Cyan highlight for active tabs, focus rings, badges)
  - Semantic Tokens: Success `#17C964`, Warning `#F5A524`, Danger `#F31260`
  - Strictly HeroUI v3 components (`Button`, `Card`, `Modal`, `Drawer`, `Tabs`, `Table`, `Select`, `ComboBox`, `Input`, `Textarea`, `Switch`, `Checkbox`, `Chip`, `Tooltip`, `Dropdown`, `Avatar`, `Accordion`, `Kbd`, `Toast`, `Spinner`) styled via `@heroui/styles` and Tailwind v4 utilities.
- **Navigation & Power Features:**
  - Persistent Top Navbar (NightBot logo, Docs, Commands, Status, Language Switcher `EN | العربية`, User Avatar dropdown w/ Switch Account & Roblox tab & User Preferences) + Server Switcher retaining current route when switching servers.
  - Responsive Sidebar (Core: Overview, Settings, Commands, Usage Logs; Plugins list with live enabled indicator) + Mobile Drawer & touch-friendly controls.
  - **`Ctrl+K` / `⌘+K` Command Palette:** Prefixes (`*` Servers, `>` Actions, `/` Plugins, `#` Settings, `?` Docs), `Ctrl+Enter` plugin toggle, `Ctrl+C` copy link/ID, recent browser history.
  - **Floating Unsaved Changes Bar:** Tracks dirty form state cleanly with Discard / Save Actions.
  - **`Shift+Click` Quick Delete:** Skips confirmation dialog when holding `Shift` on supported delete buttons.
  - **Language & RTL Architecture:** `react-i18next` with `en.json` as primary default and `ar.json` bundled/switchable in UI header & User Preferences; toggling `ar` flips `<html lang="ar" dir="rtl">` and switches logical Tailwind properties (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`) cleanly across sidebar, drawers, tables, and form builders.

---

## 8. Implementation Decisions ("Builder Calls")

Unless overridden, the implementation settles these details directly:
- **[Builder Call — Language & Runtime]:** Full-stack **TypeScript** compiled to CommonJS/ESM `dist/` (`server` + `shared`), serving pre-built `web/dist` static bundle from Fastify v5 (`@fastify/static`), so `node .` runs cleanly on Awtad Host without build tools in production.
- **[Builder Call — Brand Assets & Emojis]:** Custom original **NightBot** SVG brand icon/logo (black & electric blue crescent/shield emblem) and configurable clean Unicode/bot emojis — zero Circle branding, assets, or links.
- **[Builder Call — Discord OAuth2 Scopes & Invite Flow]:** Standard dashboard/forms login requests `identify guilds` only; Ban Appeal OAuth requests `identify guilds guilds.join` when initiated from `/appeal/...` so auto-rejoin works cleanly without over-requesting permissions on regular dashboard login. Built-in `/invite` route redirects to Discord OAuth2 bot invite (`bot applications.commands`, `permissions=8`).
- **[Builder Call — Dashboard RBAC PageKeys]:** Granular permissions map strictly to the 21 dashboard pages (`overview`, `settings`, `commands`, `usageLogs`, and the 17 remaining plugin pages), each supporting `view` + applicable `create`/`edit`/`delete` flags, with entry syncing and up to 50 entries per guild.
- **[Builder Call — Custom Commands & Auto Reply Rules]:** Custom Commands respond via `<prefix><name>` even when `enablePrefixCommands` is disabled for built-in commands (plus an optional `/cc <name> [args]` slash runner). Auto Reply triggers enforce guild-wide uniqueness across rules (1–10 triggers per rule).
- **[Builder Call — Automod Detection Deterministic Spec]:** Bad Words Anti-Bypass normalizes NFKC Unicode, strips zero-width/control characters, folds leetspeak (`0/1/3/4/5/7/@/$`) and accents, collapses excess repeated characters, and scans both message text and Discord Poll question/answers. Common Scam/Abuse filter checks curated phishing/fake-nitro domains + lookalike hostname heuristics (`discord`-typo + nitro/gift patterns).
- **[Builder Call — Roblox Verification Method]:** Uses Roblox Public API + Profile Bio Code challenge (`nightbot-verify-<code>`) as the zero-setup primary verification method, with optional Roblox OAuth2 auto-enabled if `ROBLOX_CLIENT_ID` & `ROBLOX_CLIENT_SECRET` are set in `.env`.
- **[Builder Call — Built-in Documentation]:** NightBot includes its own clean `/docs` portal (rewritten in NightBot's name, zero Circle links) powering the `/docs` slash command and the `Docs` button on every plugin page.
- **[Builder Call — PluralKit & Forwarded Message Support]:** Logging and Automod gracefully support forwarded message snapshots and PluralKit proxy message grace delays (short delay check before logging human-deleted proxied messages when enabled).
- **[Builder Call — What's Left to Deployment]:** We build and thoroughly verify the entire platform locally first; before live deployment to `NightBot` server (`nightbot.awtadlabs.com:20027`), the user will supply `.env` secrets (`DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `MONGODB_URI`) and upgrade the `NightBot` Awtad plan if desired.

---

## 9. Verification Strategy

1. **Automated Unit & Integration Tests (`vitest`):**
   - Variable Engine (all 16 categories, nested `{c!...}`, `{pick...}`, `{splitArgsWithPipe}`, `{time...}`).
   - Time Parser (multi-unit, `a`/`an`, min/max clamping, trailing reason extraction).
   - Automod Engine (all 18 filters, Bad Words anti-bypass normalization, Repeat Offender window).
   - Auto Punish Engine (Points accumulation + Thresholds window evaluation).
   - Forms Validation & Quiz Scorer + Permission Evaluator (Required/Ignored Roles & Channels + Dashboard RBAC sync).
   - MongoDB integration tests against isolated test DB (`nightbot_test`).
2. **Type-check & Production Build:**
   - `tsc --noEmit` across `shared`, `server`, and `web`.
   - `vite build` for `web` + `tsc` for `server`.
3. **Browser & Live Deployment Verification:**
   - Local full-stack verification in Playwright / Browser subagent (HeroUI dark Black & Blue visuals, `Ctrl+K`, Embed & Components V2 live preview, Forms & Suggestions Board drag-and-drop, EN/AR RTL toggle, mobile responsiveness).
   - Deploy to Awtad Host `NightBot` (`nightbot.awtadlabs.com:20027`), configure `.env`, register Discord Slash Commands, verify `console_logs`, `server_status`, and live HTTP `curl` health check.
