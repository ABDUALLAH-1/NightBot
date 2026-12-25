# NightBot all-in-one: plan

**Date:** 2026-12-24
**Status:** approved. Stages 1A, 1B, 2, 3, 4, 5, 6, 7 and 8 are built and waiting for a test on "NightBot Test".
**Words used:** see [CONTEXT.md](../../../CONTEXT.md). **Decision notes:** see [docs/adr](../../adr).

## Goal

One bot that replaces the usual mix of ProBot, Sapphire, MEE6, Dyno, Wick and Honeypot. Everything stays free, in English and Arabic, for up to about 100 servers.

**Done means:** every switch on the dashboard does what it says, the 11 new Plugins work, and Arabic covers both the dashboard and the bot's replies.

**Not included:** music, AI, TikTok and Reddit alerts, gambling games, real-money payments, a drag-and-drop card editor, importing data from other bots.

## Releases

Each stage is one release, tested on the "NightBot Test" bot before it is merged to `main`. New Plugins are off by default.

| Stage | Contents |
|---|---|
| 1A | Fix what is broken or unfinished |
| 1B | Arabic everywhere |
| 2 | Security, Join Verification, Server Backup |
| 3 | Tickets |
| 4 | Levels, Image Cards |
| 5 | Giveaways, `/poll`, Birthdays, Invite Tracker |
| 6 | Voice |
| 7 | Social Alerts |
| 8 | Small tools |
| 9 | Economy |

## Stage 1A: fixes

**Settings shown today that do nothing**
- Logging: channel, role and invite changes, member updates, member kicks (10 of the 21 events shown).
- Automod: Ghost Mentions.
- Welcome: the ban message.
- Auto Reply: Message Pinned, Sticker and Image triggers are rejected on save, because the page and the validation use different names.
- Suggestions: the form style.
- Report: exempt roles, preset reasons.
- Core Settings: respond with embeds. Starboard: reply context.

**Unfinished settings with no dashboard control**
- 16 more log events: server, emoji, sticker, scheduled event, Discord AutoMod rule, message publish, member prune and command logs.
- About 20 settings, mainly suggestion form fields, custom report reasons, Roblox messages and logs, reaction role DMs and the default modlogs page.

**Found while building**
- 14 channel and role pickers in 8 Plugins could not be saved on a server that had never set them.
- Forms could not be created or saved at all. The editor and the public page were rebuilt.
- Reaction Roles in Buttons mode posted no buttons. Components V2 suggestions lost their content.
- Forms still to do later: several pages, themes, editing a sent answer, showing the right answers after a quiz.

**Privacy**
- Save message copies only in servers where Logging is on. Today every message is saved for 5 days everywhere.
- Delete a server's data 30 days after it removes the bot, and cancel that if it returns. Removals that happen while the bot is offline are found at startup.

**Watch out:** settings staff already switched on will start working at once. The release notes list every one.

**Technical notes:** needs Discord's scheduled-events intent (not a privileged one). Kicks, prunes and "who did it" come from the audit log event. A test must fail if a dashboard setting has no code reading it, so this cannot happen again.

## Stage 1B: Arabic

- **Bot Language** per server, English by default. About 190 places in the bot send text and need to use it.
- **Dashboard:** 18 of the 19 plugin page files and the Docs page have English-only settings text, as do the sidebar's plugin names and group titles.
- **Commands:** slash commands stay in English. Common typed commands get ready-made Arabic names, such as `حظر` for ban.
- A test must fail if a text exists in one language only.
- An Arabic speaker (you) reviews the wording before release.

## Stage 2: Security, Join Verification, Server Backup

**Security**
- **Raid:** 10 or more joins within 10 seconds. Kick the wave, alert staff, end after 10 quiet minutes, record it as one event.
- **Anti-nuke:** watches deleting channels and roles, mass bans and kicks, and webhook changes. Going over the limit means Quarantine and an alert to the owner. Trusted Staff get higher limits. Only the owner is exempt and only the owner can change these settings.
- **Honeypot Channel:** softban, with a DM explaining why. Staff are exempt.
- **Quarantine:** `/quarantine` to add, release or list. Roles are remembered and given back on release.
- Honeypot softbans and anti-nuke Quarantines create a Case. Raid kicks and failed Join Verification only go to the log channel.
- The bot can only act on people below its own role, so the page and `/diagnose` warn when its role is too low.

**Join Verification**
- A button, or a captcha on the website using Cloudflare Turnstile (recommended). IP addresses are never stored.
- Welcome messages, automatic roles and invite credit wait until the member passes.
- Kicking people who never verify is optional and off by default.
- `/verify` stays the Roblox Link command.

**Server Backup**
- Daily copy of roles, channels, permissions and server settings, keeping the last 7. No messages and no member roles.
- Only the owner can restore. Restoring adds back what is missing and never deletes.

## Stage 3: Tickets

- Panels with buttons, several ticket types, up to 5 questions per type.
- One private channel per Ticket. One open Ticket per member per type.
- Staff can claim, add or remove people, and close.
- The Transcript goes to a staff channel and to the member ([ADR 0001](../../adr/0001-ticket-transcripts-live-in-discord.md)).
- If the Transcript cannot be saved, the Ticket stays open.
- Without staff roles, a type belongs to the server's moderators.
- At most 100 open Tickets in a server and 5 new ones per member per hour, so nobody can fill a server with channels.
- Claiming shows who helps. It locks nobody out.
- Files sent in a Ticket are listed by name, not copied.
- Server Backup leaves open Tickets out.

## Stage 4: Levels and Image Cards

- 15 to 25 XP per message, at most once a minute. 10 XP per minute in voice, except when alone, muted or deafened.
- Role rewards add up. XP is kept when a member leaves.
- `/rank`, `/leaderboard`, and `/xp` for staff to give, set or reset.
- Web leaderboard, off until staff turn it on.
- One card system for Welcome and Levels: background, colours and text. It must draw Arabic names correctly.
- Deleted messages and commands earn nothing.
- Moderators can use `/xp`, but only administrators can change their own XP.
- In voice, someone else has to be able to hear the member.
- Card backgrounds are uploaded, never loaded from a link ([ADR 0004](../../adr/0004-card-backgrounds-are-uploaded.md)).
- A card may be missing when memory is short. Then the same facts are sent as text.

## Stage 5: Giveaways, polls, Birthdays, Invite Tracker

- **Giveaways:** button entry; role, level or account-age requirements; bonus entries; reroll; winners who left are replaced.
- **`/poll`:** Discord's own polls, up to 10 answers and 32 days.
- **Birthdays:** day and month only, a message and an optional role for the day.
- **Invite Tracker:** accounts under 7 days old count as fake; credit is removed if the person leaves; leaderboard.
- A draw that gets no answer from Discord is tried again. Former winners are never drawn again.
- Bonus entries count the roles a member has when they enter.
- A birthday is deleted when the member leaves, and celebrated once in 300 days at most.
- When it does not know who invited someone, the Invite Tracker says so and credits nobody.

## Stage 6: Voice

- Temporary channels with creator buttons: rename, limit, lock, hide, kick, hand over. Deleted when empty.
- Live counter channels, updated every 10 minutes because Discord limits renames.
- A locked channel needs a way in, so there is a button to let someone in, and one to take over when the owner has left.
- Moderators always see and can join every temporary channel, so nobody can make a secret room.
- Permissions are always worked out from the ones the creator channel had, never from the current ones.

## Stage 7: Social Alerts

- YouTube, Twitch and Kick. Up to 10 accounts per server, each with its own message, channel and optional role ping.
- Live messages are updated when the stream ends. Kick's live alerts are reported as unreliable, so the bot also checks on a timer.
- All three are checked on a timer, without webhooks: it is enough for these limits and needs no public callback.
- YouTube uses the channel's public feed, so it announces videos, not live status.

## Stage 8: Small tools

- **Custom Commands:** typed, slash or both, up to 50 slash commands per server.
- **Reaction Roles:** dropdown menus, pick one or several.
- **Moderation:** auto-purge, hourly at most, skipping pinned messages and anything over 14 days old.
- **Commands:** `/afk` (clears when you speak) and `/highlight` (10 keywords, by DM, only from channels you can see).
- Only administrators can change auto-purge, because it deletes messages by itself.

## Stage 9: Economy

- Coins per server, separate from XP: 100 a day, 1 to 3 per message once a minute, 50 per level.
- Shop sells roles, permanent or for a set time.
- Members can send Coins once their account is 7 days old. Staff can give and reset.

## Rules for every stage

- **Access:** the owner and Discord admins see new pages. Staff need to be given each page. Every action is checked on the server side, not only hidden on the page.
- **Roles:** every feature that hands out roles uses the existing role safety check, so none can give Administrator or Manage Server.
- **Limits:** 400 MB memory, 60% of one CPU core and a 512 MB shared database. XP and Coins are saved in batches, not on every message. Check memory after each release.
- **Commands:** 70 of Discord's 100 slash commands are used. New ones are grouped so the total stays under 95.
- **Arabic:** from Stage 2 on, a feature is not finished until its text exists in both languages.

## Defaults chosen while writing this, not discussed before

- Anti-nuke limit: 5 destructive actions in 60 seconds, 15 for Trusted Staff.
- Staff who are given the Security page can change everything on it except anti-nuke.
- Only the owner can release someone anti-nuke stopped. Otherwise two hacked admins could release each other.
- Only the owner can turn Security off while anti-nuke is on.
- Trusted Staff are people, not roles: an admin could give a role to anyone.
- A Raid ends 10 minutes after the last wave, not after the last join, so a busy server does not stay locked.
- The Honeypot Channel switches itself off after removing 10 accounts in 10 minutes and tells the owner.
- A bot that nukes a server is kicked, because Discord does not let anyone take its role away.
- A copy made by hand never pushes out a daily one.
- After a restore, NightBot's own settings are moved to the new channel and role ids.
- XP needed for the next level: 5 x level² + 50 x level + 100 (the formula MEE6 reportedly uses).
- XP and Coins are saved about every 30 seconds, so a crash can lose up to that much.

## What the owner needs to provide

| Before | Needed |
|---|---|
| Testing Stage 1A | A second Discord app, "NightBot Test", and a private test server |
| Stage 2 | Free Cloudflare Turnstile keys |
| Stage 7 | A Twitch app and a Kick app (YouTube needs nothing) |

Keys go in the server's `.env`, never in chat or in the code.
