# Stage 9 release notes: Economy

## What is new

A new **Economy** plugin, off by default, in English and Arabic.

- Members earn Coins from `/daily` (100), from chatting (1 to 3, once a minute), and for each new level (50, needs the Levels
  plugin). Commands and deleted messages earn nothing.
- `/shop list` and `/shop buy <number>`: roles for good or for a number of hours. Up to 25 roles.
- `/coins balance`, `/coins send`, `/coins top`. Sending needs a Discord account at least 7 days old.
- `/bank give`, `/bank take`, `/bank reset` for moderators. Only administrators can change their own Coins.
- All amounts can be changed on the Economy page. No gambling and no real money.

## Good to know

- NightBot needs **Manage Roles**, and its own role must be above the roles in the shop.
- A role that gives Administrator or other staff powers cannot be sold.
- A bought role comes back if the member leaves and rejoins, even if staff removed it by hand in between. To take it away for
  good, do not rely on removing the role alone: remove it from the shop and delete the role, or keep the member out.
- A level pays once. Turning the Economy on does not pay for levels reached before.
- Coins from chatting are saved about every 30 seconds, so a crash can lose up to that much.
