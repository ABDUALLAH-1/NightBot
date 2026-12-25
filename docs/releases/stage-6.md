# Stage 6 release notes: Voice Channels

One new plugin, **off** until staff turn it on.

## Set it up

1. Turn on **Voice Channels**, and press **Add Creator Channel**.
2. Pick a voice channel, or press **Make one for me**. Save.
3. For a counter, press **Add Counter**, choose what to count, and do the same.

NightBot needs these permissions: Manage Channels, Manage Roles, Move Members, View Channels, Connect, Send Messages, and
Embed Links. The page says which ones are missing.

## Temporary channels

- Whoever joins the creator channel gets a voice channel of their own and is moved there. It is deleted when everyone has
  left.
- The owner controls it with buttons in the chat of the voice channel: rename, limit, lock, hide, let someone in, kick, and
  hand over. Moderators can use them too.
- **Take over** gives the channel to someone who is still there after the owner has left.
- **Moderators can always see and join**, also when a channel is locked or hidden. They cannot be kicked.
- Someone who is kicked cannot come back to that channel, unless the owner lets them in again.
- New channels copy the permissions of the creator channel. Locking and unlocking never opens them to more people.
- New names are checked against Automod's blocked words, when that filter is on.
- One channel for each member, 50 in a server, and 10 seconds between two channels.

## Live counters

- Voice channels nobody can join, whose name shows a number: all members, members online, people in voice, boosts, or
  members with a role.
- Updated every 10 minutes.

## Good to know

- Discord allows two renames of a channel in 10 minutes. The rename button says when the next one is possible.
- Temporary channels and counters do not appear in the logs, and Server Backup skips temporary channels.
- When you turn the plugin off, open channels stay until everyone has left. Then they are deleted.
- Removing a counter on the dashboard does not delete its channel.

## Also fixed

- Settings that start empty were missing from the defaults. A server without the whole section could not save them.
