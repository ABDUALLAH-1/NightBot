# Stage 5 release notes: Giveaways, polls, Birthdays, Invite Tracker

Three new plugins, all **off** until staff turn them on, and the `/poll` command.

## Giveaways

- Start one on the dashboard, or with `/giveaway start` or `n!سحب start 1d 2 Discord Nitro`.
- Members press a button to enter, and can leave again.
- **Requirements:** one of several roles, a level, or an account age. **Bonus entries** give some roles more chances.
- The winners are drawn when the time is up, also after NightBot was offline. Winners who left the server are replaced.
- **Reroll** one winner or all of them for 30 days. Someone who already won is never drawn again.
- If Discord does not answer during a draw, NightBot tries again instead of saying that nobody won.
- Moderators can run giveaways, and so can the roles you pick.
- Limits: 25 running at once, up to 20 winners, from 1 minute to 60 days.

## Polls

- `/poll` starts one of Discord's own polls, with 2 to 10 answers, for 1 hour to 32 days. For moderators.
- Typed: `n!poll 3d Pizza or burger? | 🍕 Pizza | 🍔 Burger`.

## Birthdays

- Members share theirs with `/birthday set`. NightBot stores **only the day and the month**, never the year.
- At the hour you pick, in your time zone, it posts a message and can give a role for 24 hours.
- Someone who shares it on the day itself is congratulated right away.
- 29 February is celebrated on the 28th in other years. Nobody is celebrated twice in a year.
- `/birthday next`, `/birthday show`, `/birthday remove`. A birthday is deleted when the member leaves.

## Invite Tracker

- Shows who invited each new member, and who invited the most, with `/invites` and on the dashboard.
- These do not count: accounts younger than 7 days (you can change this), people who invite themselves, and members who left.
- With Join Verification on, an invite counts once the member has passed.
- In a join message, `{invite.inviter}` names who invited them, and `{invite.uses}` says how many people that is now.
- **NightBot needs the permission Manage Server** to see invites. The page says when it is missing.

## Good to know

- Discord does not say which invite someone used, so NightBot compares the counts. In a raid, and for the first member
  after a restart, it may say that it does not know, and then nobody gets credit. If two people join at the same moment
  with different invites, the two can be swapped.
- Counting starts when you turn the plugin on. Earlier invites are not included.
- `giveaway`, `gw`, `poll`, `birthday`, `bday`, and `invites` are now built-in commands. Custom commands with these names
  no longer run.

## Also fixed

- If one background job failed, such as a reminder, the jobs after it waited until the next round. They are independent now.
- `/dashboard` listed every plugin as a fixed choice. Discord allows 25, and with the 26th plugin it would have refused
  **all** slash commands. It now suggests plugins while you type, by their English or Arabic name.
