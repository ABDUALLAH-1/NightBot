# Stage 2 release notes: Security, Join Verification, Server Backup

Three new plugins. All of them are **off** until staff turn them on, in every server.

## Before you use them

- **Drag the NightBot role to the top of the role list.** NightBot cannot stop anyone whose role is not below its own.
  The Security page and `/diagnose` list the roles that are out of reach.
- NightBot needs these permissions: Manage Roles, Manage Channels, Timeout Members, Kick Members, Ban Members, and View
  Audit Log.
- The website check needs two free Cloudflare keys in `.env` (see the README). The button check needs nothing.

## Security

- **Raids:** when 10 accounts join within 10 seconds, NightBot removes them and everyone who joins until 10 minutes after
  the last wave. It is one alert, without a goodbye message or a log line for each account. Bots that staff add are never
  removed.
- **Anti-nuke**, set by the server owner only: whoever deletes channels or roles, bans, kicks, or changes webhooks 5
  times in a minute loses their roles and cannot write. The owner gets a DM. Trusted Staff get 15. Bans and kicks made
  with NightBot commands count for the person who used the command.
- **Honeypot Channel:** an account that writes there is removed, its messages from the last day are deleted, and it gets
  a DM that explains why. It can join again. If it removes 10 accounts in 10 minutes it switches itself off and asks the
  owner whether it is the right channel.
- **Quarantine:** `/quarantine add`, `release`, and `list`, or `n!عزل`. Roles are saved and come back on release. Only the
  owner can release someone anti-nuke stopped.

## Join Verification

- New members press a button, or open a private link to a Cloudflare check on your website.
- The welcome message, automatic roles, and Roblox roles wait until they pass.
- Removing people who never check in is optional and off.
- `/verify` is still the Roblox command.

## Server Backup

- One copy a day, the last 7 are kept, and one made by hand.
- Only the owner can restore. It shows what is missing first, adds only that, and never deletes. Restoring twice does not
  create anything twice.
- NightBot's own settings move to the new channels and roles.
- Not in a copy: messages, who had which role, emojis, and the server icon.

## Also fixed

- Servers that use Discord's own rules screen got the welcome message twice.
- `/mute` and `/unmute` no longer replace the hold of a quarantined member.
- A few error messages were only in English.

## Good to know

- `quarantine` is now a built-in command. A custom command with that name no longer runs.
- Protection works only while NightBot is online.
- Discord needs a moment to write its audit log, so a fast nuke can go a few actions over the limit.
