import { loadEnv } from '../../config/env.js';
import { appToken, getJson, ServiceError } from './http.js';
import { chunks, nameFrom, type FoundAccount, type LiveStatus } from './types.js';

const PER_REQUEST = 100;

const token = appToken('https://id.twitch.tv/oauth2/token', () => ({
  id: loadEnv().twitchClientId,
  secret: loadEnv().twitchClientSecret,
}));

export const twitchReady = () => Boolean(loadEnv().twitchClientId && loadEnv().twitchClientSecret);

async function helix<T>(path: string): Promise<T[]> {
  const call = async () =>
    getJson<{ data?: T[] }>(`https://api.twitch.tv/helix/${path}`, {
      headers: { Authorization: `Bearer ${await token.get()}`, 'Client-Id': loadEnv().twitchClientId },
    });
  const answer = await call().catch((err) => {
    if (!(err instanceof ServiceError) || err.status !== 401) throw err;
    token.forget();
    return call();
  });
  if (!Array.isArray(answer.data)) throw new ServiceError('Twitch sent an unexpected answer');
  return answer.data;
}

export async function findTwitchUser(input: string): Promise<FoundAccount | null> {
  const login = nameFrom(input, ['twitch.tv'])?.toLowerCase();
  if (!login || !/^[a-z0-9_]{2,25}$/.test(login)) return null;
  const [user] = await helix<{ id: string; login: string; display_name: string }>(`users?login=${login}`);
  return user ? { accountId: user.id, name: user.display_name, url: `https://www.twitch.tv/${user.login}` } : null;
}

interface HelixStream {
  id: string;
  user_id: string;
  title: string;
  game_name: string;
  started_at: string;
  thumbnail_url: string;
}

export async function twitchStatus(userIds: string[]): Promise<LiveStatus> {
  const status: LiveStatus = new Map();
  for (const group of chunks(userIds, PER_REQUEST)) {
    const streams = await helix<HelixStream>(
      `streams?first=${PER_REQUEST}&${group.map((id) => `user_id=${encodeURIComponent(id)}`).join('&')}`
    );
    // Twitch lists only those who are live.
    for (const id of group) status.set(id, null);
    for (const s of streams) {
      status.set(s.user_id, {
        id: s.id,
        title: s.title,
        category: s.game_name,
        startedAt: Date.parse(s.started_at) || Date.now(),
        thumbnailUrl: s.thumbnail_url?.replace('{width}', '640').replace('{height}', '360') || null,
      });
    }
  }
  return status;
}
