# Stage 10: NightNews

Staff write one Issue, and NightBot sends it to every Subscriber in a DM. Terms are in `CONTEXT.md`, the main rule is in
`docs/adr/0005-nightnews-only-messages-subscribers.md`.

## Parts

1. **Shared:** the `send` dashboard permission, the plugin, `NightNewsConfigSchema`, `NightNewsIssueInputSchema`, `/nightnews`.
2. **Subscribing** (`server/src/services/nightNewsSubscribers.ts`): the only place that creates a Subscriber. It is called by
   the Subscribe button, `/nightnews`, and Reaction Roles panels that say the role means DMs.
3. **Sending** (`server/src/services/nightNews.ts`): starts Issues, writes one row per Subscriber, posts in the channel.
4. **Queue** (`server/src/services/nightNewsQueue.ts`): one for the whole bot. Servers take turns. `nightNewsPace.ts` decides
   how long to wait, and slows down or stops when Discord says so.
5. **Dashboard:** `server/src/api/routes/nightNews.ts` and `web/src/pages/plugins/NightNewsPage.tsx`.

## Sending without doubles

A row goes `waiting` -> `claimed` -> a result. It is claimed before the DM is sent. After a restart, a claimed row may or
may not have arrived, so it becomes `unknown` and is never sent again.

## Discord's answers

| Answer | What happens |
|---|---|
| 50007 | The member's DMs are closed. |
| 50278 | The member left the server. |
| 40003 | Too many new DMs: the row waits again and the whole queue pauses, longer each time. |
| 20026 | Discord flagged the bot: every running Issue is paused until staff continue it. |
| Rate limit on opening DMs | The queue slows down. |
| No answer | `unknown`, because the DM may have arrived. |
