# Stage 7 release notes: Social Alerts

One new plugin, **off** until staff turn it on.

## What it does

- **YouTube:** a message for each new video. **Twitch and Kick:** a message when a stream starts, which changes when it
  ends.
- Up to 10 accounts per server, each with its own message, channel, and optional role ping.
- Add an account by name or link, and press **Send a Test** to see how it looks. A test pings nobody.
- Videos are seen within about 5 minutes, streams within about 2 minutes. NightBot checks on a timer.

## Keys

YouTube needs none. Twitch and Kick need their own, in `.env` (see the README). Without them the page says so.

## Good to know

- Adding an account does not post its old videos. An account that is already live is announced.
- A stream that drops and comes back within 10 minutes is the same stream, and pings nobody again.
- YouTube alerts are for videos in the channel's public feed. They do not say when a video is a live stream.
- YouTube was tried for real from a test machine. Twitch and Kick were checked against their published specifications, not
  with real keys yet.
- When a service does not answer, NightBot concludes nothing and tries again. The page shows which account.
- **YouTube's feed has had outages, and some report that it refuses requests from hosting companies.** Check after a day
  on your server that new videos arrive.
