# Stage 4 release notes: Levels and Image Cards

One new plugin, **off** until staff turn it on, and image cards for Welcome messages.

## Levels

- **Chat:** 15 to 25 XP for a message, at most once a minute. **Voice:** 10 XP a minute. All numbers can be changed.
- **No XP** for commands, deleted messages, being alone, muted, or deafened in voice, the AFK channel, bots, and the
  channels and roles you pick.
- **Rewards:** up to 50 roles for reaching levels. Members keep the earlier ones. NightBot never gives a role with
  Administrator or Manage Server.
- **Level-up message:** where the member is, in one channel, as a DM, or nowhere. It can include the card.
- **`/rank`**, **`/leaderboard`**, and for moderators **`/xp give`, `take`, `set`, `reset`**. In Arabic: `n!مستوى`,
  `n!المتصدرين`, `n!خبرة`.
- Moderators cannot change their own XP, only administrators can.
- XP is kept when a member leaves. They get it back, with their reward roles, when they return.
- **Leaderboard on the website:** off until you make it public. It shows names, avatars, and levels of the top 100, never
  user IDs or members who left.

## Image cards

- One design for both: background color or picture, highlight color, and text color, with a live preview.
- Cards are mirrored in Arabic, and Arabic names are written correctly.
- Upload any picture your browser can open. It is cut to the shape of the card.
- **Welcome:** each join, goodbye, or ban message can have a card with your own two lines of text.
- Emojis and alphabets other than Latin and Arabic are left out of names on cards. If nothing is left, the card shows the
  username.

## Before you update

- The first start installs a picture library, which needs about 70 MB of disk space.
- The library uses about 40 to 110 MB of memory from the first card on. NightBot sends text instead of cards while it uses
  more than 350 MB in total. Change `CARD_MEMORY_LIMIT_MB` in `.env` if your server has more than 400 MB. **Look at the
  memory in the hosting panel after a day.**

## Also fixed

- A member could name themselves `@everyone` and ping the whole server through a welcome message that shows their
  nickname. Names can no longer ping anyone.

## Good to know

- XP is saved every 30 seconds and when NightBot stops. A crash can lose the last half minute.
- `rank`, `level`, `leaderboard`, `top`, `lb`, and `xp` are now built-in commands. Custom commands with these names no
  longer run.
- Changing the XP numbers does not change XP members already have.
- Removing a reward does not take the role away from members who have it.
