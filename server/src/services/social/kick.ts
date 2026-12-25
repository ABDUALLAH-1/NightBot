import { ACCOUNT_ID } from '@nightbot/shared';
import { loadEnv } from '../../config/env.js';
import { appToken, getJson, ServiceError } from './http.js';
import { chunks, nameFrom, type FoundAccount, type LiveStatus } from './types.js';

const PER_REQUEST = 50;

const token = appToken('https://id.kick.com/oauth/token', () => ({
  id: loadEnv().kickClientId,
  secret: loadEnv().kickClientSecret,
}));

export const kickReady = () => Boolean(loadEnv().kickClientId && loadEnv().kickClientSecret);

interface KickChannel {
  slug: string;
  stream_title?: string;
  category?: { name?: string };
  stream?: { is_live?: boolean; start_time?: string; thumbnail?: string };
}

async function channels(slugs: string[]): Promise<KickChannel[]> {
  const query = slugs.map((s) => `slug=${encodeURIComponent(s)}`).join('&');
  const call = async () =>
    getJson<{ data?: KickChannel[] }>(`https://api.kick.com/public/v1/channels?${query}`, {
      headers: { Authorization: `Bearer ${await token.get()}` },
    });
  const answer = await call().catch((err) => {
    if (!(err instanceof ServiceError) || err.status !== 401) throw err;
    token.forget();
    return call();
  });
  if (!Array.isArray(answer.data)) throw new ServiceError('Kick sent an unexpected answer');
  return answer.data;
}

export async function findKickChannel(input: string): Promise<FoundAccount | null> {
  const slug = nameFrom(input, ['kick.com'])?.toLowerCase();
  if (!slug || !ACCOUNT_ID.kick.test(slug)) return null;
  const [channel] = await channels([slug]);
  return channel ? { accountId: channel.slug, name: channel.slug, url: `https://kick.com/${channel.slug}` } : null;
}

export async function kickStatus(slugs: string[]): Promise<LiveStatus> {
  const status: LiveStatus = new Map();
  for (const group of chunks(slugs, PER_REQUEST)) {
    for (const channel of await channels(group)) {
      // An answer without the live flag is not understood, so nothing is concluded from it.
      if (typeof channel.stream?.is_live !== 'boolean') continue;
      // Kick writes an unset time as the year 1.
      const startedAt = Date.parse(channel.stream.start_time ?? '');
      const known = startedAt > 0;
      status.set(
        channel.slug.toLowerCase(),
        channel.stream.is_live
          ? {
              // Kick gives no stream id; the start time tells streams apart.
              id: known ? channel.stream.start_time! : 'live',
              title: channel.stream_title ?? '',
              category: channel.category?.name ?? '',
              startedAt: known ? startedAt : Date.now(),
              thumbnailUrl: channel.stream.thumbnail || null,
            }
          : null
      );
    }
  }
  return status;
}
