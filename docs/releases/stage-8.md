# Stage 8 release notes: Small tools

## What is new

- **AFK:** `/afk [reason]`. Whoever mentions you is told. It ends when you next write.
- **Highlights:** `/highlight add <word>`, up to 10 words. You get a DM when one is said in a channel you can see, at most
  once in 5 minutes per channel, and not while you are talking there.
- **Auto-purge** (Moderation page): empties a channel every 1 to 168 hours. Pinned messages and messages older than 14 days
  stay. At most 500 messages each time.
- **Dropdown role menus:** a new panel type on Reaction Roles, for one role at a time or several. Picking a role you have
  takes it away.
- **Slash custom commands:** each custom command is typed, slash, or both. Up to 50 slash commands per server.

## Before you use it

- `/afk` and `/highlight` are on for everyone. Turn them off on the Commands page if you do not want them.
- **Auto-purge cannot be undone.** Only administrators can set it up. It needs View Channel, Read Message History, and
  Manage Messages, and the Moderation plugin must be on.
- Typed `n!highlight add <word>` shows the word in the channel. `/highlight` answers only you.
- Highlights are not sent from private threads.
- A slash command cannot use the name of a NightBot command. A new one can take a minute to appear.
