# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
The owner of NightBot, their staff team, and a small number of other Discord server owners who run NightBot in their servers. They come to the site to log in and configure the bot for a server: moderation, automod, logging, welcome messages, forms, ban appeals, and the other plugins. Most are on desktop, managing a live community.

## Product Purpose
NightBot is a Discord moderation and community bot with a web dashboard. The dashboard lets server staff configure every plugin, review form submissions and ban appeals, and see command and dashboard usage logs, without typing configuration commands in Discord. Success means staff find a setting fast, change it safely, and trust what the bot will do.

## Positioning
Every plugin is included with no paid tier. The same dashboard covers moderation, automation, community tools, and Roblox account verification, with a Components V2 message builder, English and Arabic (RTL) interfaces, and per-page role permissions for staff.

## Operating Context
Staff open the dashboard from Discord, log in with Discord OAuth, pick a server, and edit one plugin at a time. Changes are saved through an unsaved-changes bar. The public site also hosts form and ban-appeal pages that members reach from links in Discord.

## Capabilities and Constraints
- Plugins and commands come from the shared catalogs (`shared/src/constants/plugins.ts`, `shared/src/constants/commands.ts`); counts shown on the site are computed from these, never typed by hand.
- Stack: React 19, Vite, HeroUI v3 (`@heroui/react`, `@heroui/styles`), Tailwind CSS v4, lucide-react icons, react-i18next (EN and AR with RTL).
- Served by the Fastify server from `web/dist` on Awtad hosting.
- Primary landing action: log in with Discord and open the dashboard. Adding the bot to a server is secondary.

## Brand Commitments
- Name: NightBot, with the existing moon logo (`web/src/components/NightBotLogo.tsx`).
- The owner asked for a full-black dark interface with blue accents and white text, matching the look of heroui.com.
- Bilingual: English and Arabic, with RTL layout.

## Evidence on Hand
- Real feature set in the code: plugin registry, built-in command catalog, variable engine, automod filters, forms, ban appeals, suggestions board, Roblox verification.
- No testimonials, user counts, server counts, or press. Do not invent them.

## Product Principles
1. Describe the bot truthfully, with full specifications drawn from the code.
2. Staff speed first: a setting should be one or two clicks from the server overview.
3. Safe changes: show what will change before it is saved.
4. Equal quality in English and Arabic.
