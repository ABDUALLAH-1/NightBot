import type { SocialAccount, SocialPlatform } from '@nightbot/shared';
import type { Client, Guild, MessageEditOptions } from 'discord.js';
import { SocialStateModel, type SocialStateDoc } from '../../db/models/Social.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { getGuildConfig } from '../guildConfigCache.js';
import { kickReady, kickStatus } from './kick.js';
import { buildAlert, type AlertContent } from './message.js';
import { twitchReady, twitchStatus } from './twitch.js';
import type { LiveStatus, Stream, Video } from './types.js';
import { readFeed } from './youtube.js';

const MINUTE_MS = 60_000;
const CHECK_EVERY: Record<SocialPlatform, number> = {
  youtube: 5 * MINUTE_MS,
  twitch: 2 * MINUTE_MS,
  kick: 2 * MINUTE_MS,
};
/** A stream that drops for a moment has not ended: it must be offline twice in a row. */
const OFFLINE_CHECKS = 2;
/** A new stream this soon after the last one is the same one carrying on, and pings nobody again. */
const SAME_STREAM_MS = 10 * MINUTE_MS;
/** Videos older than this are never announced, for example after NightBot was off for a long time. */
const VIDEO_MAX_AGE_MS = 24 * 60 * MINUTE_MS;
const REMEMBERED_VIDEOS = 50;
const VIDEOS_AT_ONCE = 3;

export const stateKey = (account: SocialAccount) => `${account.id}:${account.platform}:${account.accountId}`;

export const platformReady = (platform: SocialPlatform): boolean =>
  platform === 'youtube' || (platform === 'twitch' ? twitchReady() : kickReady());

interface Follower {
  guild: Guild;
  cfg: GuildConfigDoc;
  account: SocialAccount;
}

/** When each service last answered or failed, shown on the dashboard. */
const failures = new Map<string, number>();
export const hasFailed = (account: Pick<SocialAccount, 'platform' | 'accountId'>) =>
  failures.has(`${account.platform}:${account.accountId}`);

async function channelOf(guild: Guild, channelId: string | null | undefined) {
  const channel = channelId ? await guild.channels.fetch(channelId).catch(() => null) : null;
  return channel?.isTextBased() ? channel : null;
}

async function send({ guild, cfg, account }: Follower, content: AlertContent): Promise<string | null> {
  const channel = await channelOf(guild, account.channelId);
  if (!channel) return null;
  const sent = await channel.send(await buildAlert(cfg, guild, account, content)).catch((err) => {
    console.warn(`[NightBot] Could not post a social alert in ${guild.id}:`, err?.message ?? err);
    return null;
  });
  return sent?.id ?? null;
}

async function edit(follower: Follower, state: SocialStateDoc, content: AlertContent): Promise<void> {
  if (!state.messageId) return;
  const channel = await channelOf(follower.guild, state.channelId);
  const body = await buildAlert(follower.cfg, follower.guild, follower.account, content);
  await channel?.messages.edit(state.messageId, body as MessageEditOptions).catch(() => null);
}

export async function announceVideos(follower: Follower, videos: Video[], now = Date.now()): Promise<void> {
  const who = { guildId: follower.guild.id, key: stateKey(follower.account) };
  const state = await SocialStateModel.findOne(who).lean<SocialStateDoc | null>();
  const ids = videos.map((v) => v.id);
  // The first look only remembers what is already there.
  if (!state) {
    await SocialStateModel.updateOne(who, { $set: { seen: ids.slice(0, REMEMBERED_VIDEOS) } }, { upsert: true });
    return;
  }
  const fresh = videos
    .filter((v) => !state.seen.includes(v.id) && now - v.publishedAt < VIDEO_MAX_AGE_MS)
    .sort((a, b) => a.publishedAt - b.publishedAt)
    .slice(-VIDEOS_AT_ONCE);
  const unseen = ids.filter((id) => !state.seen.includes(id));
  if (unseen.length === 0) return;
  let seen = [...unseen.filter((id) => !fresh.some((v) => v.id === id)), ...state.seen];
  for (const video of fresh) {
    // Noted first, so a restart cannot announce it twice. When sending fails it is tried again.
    seen = [video.id, ...seen].slice(0, REMEMBERED_VIDEOS);
    await SocialStateModel.updateOne(who, { $set: { seen } });
    const sent = await send(follower, { title: video.title, url: video.url, category: '' });
    if (!sent) {
      seen = seen.filter((id) => id !== video.id);
      await SocialStateModel.updateOne(who, { $set: { seen } });
    }
  }
  await SocialStateModel.updateOne(who, { $set: { seen: seen.slice(0, REMEMBERED_VIDEOS) } });
}

const contentOf = (
  account: SocialAccount,
  stream: Pick<Stream, 'title' | 'category' | 'startedAt'>,
  thumbnailUrl: string | null,
  endedAt: Date | null
): AlertContent => ({
  title: stream.title,
  url: account.url,
  category: stream.category,
  stream: { thumbnailUrl, endedAt, startedAt: new Date(stream.startedAt) },
});

export async function announceStream(follower: Follower, stream: Stream | null, now = Date.now()): Promise<void> {
  const { account, guild } = follower;
  const who = { guildId: guild.id, key: stateKey(account) };
  const state = await SocialStateModel.findOne(who).lean<SocialStateDoc | null>();

  if (!stream) {
    if (!state?.live) return;
    if (state.misses + 1 < OFFLINE_CHECKS) {
      await SocialStateModel.updateOne(who, { $set: { misses: state.misses + 1 } });
      return;
    }
    const endedAt = new Date(now);
    await SocialStateModel.updateOne(who, { $set: { live: false, misses: 0, endedAt } });
    const last = { title: state.title, category: state.category, startedAt: state.startedAt?.getTime() ?? now };
    await edit(follower, state, contentOf(account, last, null, endedAt));
    return;
  }

  const details = { title: stream.title, category: stream.category, seenAt: new Date(now) };
  const content = contentOf(account, stream, stream.thumbnailUrl, null);
  if (state?.live && state.streamId === stream.id) {
    await SocialStateModel.updateOne(who, { $set: { misses: 0, seenAt: details.seenAt } });
    return;
  }
  // The same stream carrying on: it started again soon after the last one was running.
  const stoppedAt = state?.live ? state.seenAt : state?.endedAt;
  const carriesOn = Boolean(state?.messageId && stoppedAt && stream.startedAt - stoppedAt.getTime() < SAME_STREAM_MS);
  // Already announced and over: an old answer, not a new stream.
  if (state && !state.live && state.streamId === stream.id && !carriesOn) return;
  if (carriesOn) {
    await SocialStateModel.updateOne(who, {
      $set: { ...details, streamId: stream.id, live: true, misses: 0, endedAt: null },
    });
    await edit(follower, state!, content);
    return;
  }
  // The last one ended while nobody was looking, for example while NightBot was off.
  if (state?.live) {
    const last = { title: state.title, category: state.category, startedAt: state.startedAt?.getTime() ?? now };
    await edit(follower, state, contentOf(account, last, null, state.seenAt ?? new Date(now)));
  }

  // Noted first, so a restart cannot announce it twice.
  await SocialStateModel.updateOne(
    who,
    {
      $set: {
        ...details,
        streamId: stream.id,
        live: true,
        misses: 0,
        endedAt: null,
        startedAt: new Date(stream.startedAt),
        channelId: account.channelId ?? null,
        messageId: null,
      },
    },
    { upsert: true }
  );
  const messageId = await send(follower, content);
  await SocialStateModel.updateOne(who, { $set: messageId ? { messageId } : { live: false, streamId: null } });
}

/** Everyone who follows something on a service, grouped by account so it is asked for only once. */
async function followersOf(client: Client, platform: SocialPlatform): Promise<Map<string, Follower[]>> {
  const found = new Map<string, Follower[]>();
  for (const guild of client.guilds.cache.values()) {
    const cfg = await getGuildConfig(guild.id);
    if (!cfg.enabledPlugins?.['social-alerts'] || !guild.available) continue;
    for (const account of cfg.socialAlerts.accounts) {
      if (account.platform !== platform || !account.channelId) continue;
      const list = found.get(account.accountId) ?? [];
      list.push({ guild, cfg, account });
      found.set(account.accountId, list);
    }
  }
  return found;
}

function noteResult(platform: SocialPlatform, accountId: string, ok: boolean, err?: unknown): void {
  const key = `${platform}:${accountId}`;
  if (ok) failures.delete(key);
  else if (!failures.has(key)) {
    failures.set(key, Date.now());
    console.warn(`[NightBot] Cannot check ${key}:`, err instanceof Error ? err.message : err);
  }
}

async function deliver(followers: Follower[], work: (f: Follower) => Promise<void>): Promise<void> {
  for (const follower of followers) {
    await work(follower).catch((err) => console.error(`[NightBot] Social alert in ${follower.guild.id} failed:`, err));
  }
}

async function check(client: Client, platform: SocialPlatform): Promise<void> {
  if (!platformReady(platform)) return;
  const followers = await followersOf(client, platform);
  if (followers.size === 0) return;

  if (platform === 'youtube') {
    for (const [channelId, list] of followers) {
      try {
        const { videos } = await readFeed(channelId);
        noteResult(platform, channelId, true);
        await deliver(list, (f) => announceVideos(f, videos));
      } catch (err) {
        noteResult(platform, channelId, false, err);
      }
    }
    return;
  }

  let status: LiveStatus;
  try {
    status = await (platform === 'twitch' ? twitchStatus : kickStatus)([...followers.keys()]);
  } catch (err) {
    for (const accountId of followers.keys()) noteResult(platform, accountId, false, err);
    return;
  }
  for (const [accountId, list] of followers) {
    const stream = status.get(accountId);
    noteResult(platform, accountId, stream !== undefined, 'not in the answer');
    if (stream !== undefined) await deliver(list, (f) => announceStream(f, stream));
  }
}

const checkedAt = new Map<SocialPlatform, number>();
const running = new Set<SocialPlatform>();

/** Starts the checks that are due. Never waited for by the scheduler: a slow service must not hold up other jobs. */
export async function checkSocialAlerts(client: Client, now = Date.now()): Promise<void> {
  const due = (Object.keys(CHECK_EVERY) as SocialPlatform[]).filter(
    (p) => !running.has(p) && now - (checkedAt.get(p) ?? 0) >= CHECK_EVERY[p]
  );
  await Promise.all(
    due.map(async (platform) => {
      checkedAt.set(platform, now);
      running.add(platform);
      try {
        await check(client, platform);
      } finally {
        running.delete(platform);
      }
    })
  );
}
