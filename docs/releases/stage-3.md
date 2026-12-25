# Stage 3 release notes: Tickets

One new plugin, **off** until staff turn it on.

## Set it up

1. Turn on **Tickets** on the dashboard. There is already one type, "Support", and one panel.
2. Pick a **Transcript Channel** that only staff can see. Without it, staff keep nothing of a ticket after it closes.
3. For each type, pick the staff roles. Empty means all moderators.
4. Pick a channel for the panel, save, and press **Post or Update**.

NightBot needs these permissions: Manage Channels, Manage Roles (to add and remove people), View Channels, Send Messages,
Embed Links, Attach Files, and Read Message History. The page says which ones are missing.

## What it does

- **Types:** up to 15, each with its own button, color, staff roles, category, first message, and up to 5 questions.
- **Panels:** up to 10 messages with buttons, in any channels.
- **Private channel:** only the member, the staff of that type, and Discord administrators see it.
- **One open ticket per member per type.**
- **Claim:** shows who handles the ticket. It does not stop others from helping. Administrators can take a ticket over.
- **`/ticket close`, `claim`, `add`, `remove`**, or `n!تذكرة`. Members can close their own ticket unless you switch that off.
- **Transcript:** when a ticket closes, the conversation goes to the staff channel as a file, and to the member as a DM.
  The file opens in any browser. Then the channel is deleted.
- **If the conversation cannot be saved, the ticket stays open** and nothing is deleted.
- The dashboard lists open and closed tickets with links.

## Good to know

- Pictures and files sent in a ticket are listed by name in the transcript, but not copied. Save important ones first.
- A member can open 5 tickets an hour, and a server can have 100 open. This stops someone from filling your server with
  channels.
- When a member leaves, NightBot says so in their ticket. Staff close it.
- If someone deletes a ticket channel by hand, there is no transcript. With anti-nuke on, that also counts as deleting a
  channel. Closing tickets with NightBot never counts.
- Server Backup skips open tickets, so a restore does not bring them back.
- If Logging is on for channels, every new and closed ticket also appears there.
- `ticket` is now a built-in command. A custom command with that name no longer runs.
