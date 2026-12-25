/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import { MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ states: [] as any[], cfg: {} as any }));
const matches = (doc: any, f: any) => Object.entries(f).every(([k, v]) => doc[k] === v);
vi.mock('../db/models/Social.js', () => ({
  SocialStateModel: {
    findOne: (f: any) => ({ lean: async () => structuredClone(db.states.find((d) => matches(d, f)) ?? null) }),
    updateOne: async (f: any, u: any, o?: any) => {
      let doc = db.states.find((d) => matches(d, f));
      const blank = { seen: [], streamId: null, live: false, misses: 0, endedAt: null, messageId: null, seenAt: null };
      if (!doc && o?.upsert) db.states.push((doc = { ...blank, ...f }));
      if (doc) Object.assign(doc, structuredClone(u.$set));
    },
  },
}));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => db.cfg }));
const env = vi.hoisted(() => ({
  twitchClientId: 'id',
  twitchClientSecret: 's',
  kickClientId: 'k',
  kickClientSecret: 's',
}));
vi.mock('../config/env.js', () => ({ loadEnv: () => env }));

const MIN = 60_000;
const T0 = Date.parse('2026-12-25T12:00:00Z');
let alerts: typeof import('../services/social/alerts.js');
let message: typeof import('../services/social/message.js');

const account = (over: any = {}) => ({
  id: 'a',
  platform: 'twitch',
  accountId: '42',
  name: 'Sara',
  url: 'https://www.twitch.tv/sara',
  channelId: 'c',
  pingRoleId: '300000000000000000',
  message: { mode: 'text', content: '{creator} is live: {title} {url}' },
  ...over,
});

function setup(over: any = {}) {
  const posted: any[] = [];
  const edits: any[] = [];
  const fail = { send: false };
  const channel = {
    isTextBased: () => true,
    send: vi.fn(async (body: any) => {
      if (fail.send) throw new Error('Missing Permissions');
      posted.push(body);
      return { id: `m${posted.length}` };
    }),
    messages: { edit: async (id: string, body: any) => void edits.push({ id, ...body }) },
  };
  const guild: any = { id: 'g', name: 'Town', available: true, channels: { fetch: async () => channel } };
  const follower: any = { guild, cfg: { core: { language: 'en' } }, account: account(over) };
  return { follower, guild, posted, edits, fail, channel };
}
const live = (over: any = {}) => ({
  id: 's1',
  title: 'Playing @everyone',
  category: 'Games',
  startedAt: T0,
  thumbnailUrl: 'https://img/x.jpg',
  ...over,
});
const video = (id: string, publishedAt = T0) => ({
  id,
  title: `Video ${id}`,
  url: `https://youtu.be/${id}`,
  publishedAt,
});

beforeEach(async () => {
  db.states = [];
  vi.resetModules();
  vi.restoreAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  alerts = await import('../services/social/alerts.js');
  message = await import('../services/social/message.js');
});

describe('stream alerts', () => {
  it('are posted once, ping only the chosen role, and change when the stream ends', async () => {
    const s = setup();
    await alerts.announceStream(s.follower, live(), T0);
    await alerts.announceStream(s.follower, live(), T0 + 2 * MIN);
    expect(s.posted).toHaveLength(1);
    expect(s.posted[0].content).toBe(
      '<@&300000000000000000> Sara is live: Playing @everyone https://www.twitch.tv/sara'
    );
    expect(s.posted[0].allowedMentions).toEqual({ parse: [], roles: ['300000000000000000'] });
    expect(s.posted[0].embeds.at(-1).data.image.url).toBe('https://img/x.jpg');

    await alerts.announceStream(s.follower, null, T0 + 60 * MIN);
    expect(s.edits).toEqual([]);
    await alerts.announceStream(s.follower, null, T0 + 62 * MIN);
    expect(s.edits).toHaveLength(1);
    expect(s.edits[0].id).toBe('m1');
    expect(s.edits[0].embeds.at(-1).data.description).toContain('The stream has ended');
    expect(s.edits[0].embeds.at(-1).data.image).toBeUndefined();
    await alerts.announceStream(s.follower, null, T0 + 64 * MIN);
    expect(s.edits).toHaveLength(1);
  });

  it('treat a short drop as the same stream, and a later one as new', async () => {
    const s = setup();
    await alerts.announceStream(s.follower, live(), T0);
    await alerts.announceStream(s.follower, null, T0 + 2 * MIN);
    await alerts.announceStream(s.follower, live(), T0 + 4 * MIN);
    await alerts.announceStream(s.follower, null, T0 + 6 * MIN);
    await alerts.announceStream(s.follower, null, T0 + 8 * MIN);
    await alerts.announceStream(s.follower, live({ id: 's2', startedAt: T0 + 12 * MIN }), T0 + 12 * MIN);
    expect(s.posted).toHaveLength(1);
    await alerts.announceStream(s.follower, null, T0 + 14 * MIN);
    await alerts.announceStream(s.follower, null, T0 + 16 * MIN);
    await alerts.announceStream(s.follower, live({ id: 's3', startedAt: T0 + 90 * MIN }), T0 + 90 * MIN);
    expect(s.posted).toHaveLength(2);
  });

  it('close the old one and announce the new one after NightBot was off', async () => {
    const s = setup();
    await alerts.announceStream(s.follower, live(), T0);
    await alerts.announceStream(s.follower, live({ id: 's9', startedAt: T0 + 300 * MIN }), T0 + 305 * MIN);
    expect(s.posted).toHaveLength(2);
    expect(s.edits.map((e) => e.id)).toEqual(['m1']);
  });

  it('are tried again when Discord refused the message', async () => {
    const s = setup();
    s.fail.send = true;
    await alerts.announceStream(s.follower, live(), T0);
    s.fail.send = false;
    await alerts.announceStream(s.follower, live(), T0 + 2 * MIN);
    expect(s.posted).toHaveLength(1);
  });

  it('work with the newest kind of message too', async () => {
    const s = setup({ message: { mode: 'components_v2', componentsV2: [{ type: 'text_display', content: 'Live!' }] } });
    const body = await message.buildAlert(s.follower.cfg, s.guild, s.follower.account, {
      title: 't',
      url: 'https://www.twitch.tv/sara',
      category: '',
      stream: { thumbnailUrl: null, startedAt: new Date(T0), endedAt: new Date(T0 + 5 * MIN) },
    });
    expect(body.flags).toBe(MessageFlags.IsComponentsV2);
    expect(JSON.stringify(body.components)).toContain('The stream has ended');
    expect(body.embeds).toBeUndefined();
  });
});

describe('video alerts', () => {
  const youtube = { platform: 'youtube', message: { mode: 'text', content: '{creator}: {title} {url}' } };

  it('skip what was there before, then announce each new video once, oldest first', async () => {
    const s = setup(youtube);
    await alerts.announceVideos(s.follower, [video('old')], T0);
    expect(s.posted).toEqual([]);
    const feed = [video('two', T0 + 2), video('one', T0 + 1), video('old')];
    await alerts.announceVideos(s.follower, feed, T0 + MIN);
    await alerts.announceVideos(s.follower, feed, T0 + 2 * MIN);
    expect(s.posted.map((p) => p.content.split(': ')[1].split(' h')[0])).toEqual(['Video one', 'Video two']);
    expect(s.posted[0].embeds).toBeUndefined();
  });

  it('never post a flood, very old videos, or one that comes back into the feed', async () => {
    const s = setup(youtube);
    await alerts.announceVideos(s.follower, [], T0);
    const many = Array.from({ length: 8 }, (_, i) => video(`v${i}`, T0 + i));
    await alerts.announceVideos(s.follower, many, T0 + MIN);
    expect(s.posted).toHaveLength(3);
    await alerts.announceVideos(s.follower, [video('ancient', T0 - 48 * 60 * MIN)], T0);
    await alerts.announceVideos(s.follower, [], T0);
    await alerts.announceVideos(s.follower, many, T0 + 2 * MIN);
    expect(s.posted).toHaveLength(3);
  });

  it('are tried again when Discord refused', async () => {
    const s = setup(youtube);
    await alerts.announceVideos(s.follower, [], T0);
    s.fail.send = true;
    await alerts.announceVideos(s.follower, [video('a')], T0 + MIN);
    s.fail.send = false;
    await alerts.announceVideos(s.follower, [video('a')], T0 + 2 * MIN);
    expect(s.posted).toHaveLength(1);
  });
});

describe('the checks', () => {
  it('ask once for all servers, never read a failure as offline, and keep their own pace', async () => {
    const s = setup();
    db.cfg = { core: {}, enabledPlugins: { 'social-alerts': true }, socialAlerts: { accounts: [account()] } };
    const other = { ...s.guild, id: 'h' };
    const client: any = {
      guilds: {
        cache: new Map([
          ['g', s.guild],
          ['h', other],
        ]),
      },
    };
    let answer: 'live' | 'down' = 'live';
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      if (url.includes('oauth2')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }));
      if (answer === 'down') return new Response('', { status: 503 });
      const data = [
        {
          id: 's1',
          user_id: '42',
          title: 'T',
          game_name: 'G',
          started_at: new Date(T0).toISOString(),
          thumbnail_url: '',
        },
      ];
      return new Response(JSON.stringify({ data }));
    });
    await alerts.checkSocialAlerts(client, T0);
    expect(urls.filter((u) => u.includes('helix/streams'))).toHaveLength(1);
    expect(s.posted).toHaveLength(2);
    await alerts.checkSocialAlerts(client, T0 + MIN);
    expect(urls.filter((u) => u.includes('helix/streams'))).toHaveLength(1);
    answer = 'down';
    for (let i = 1; i < 5; i++) await alerts.checkSocialAlerts(client, T0 + i * 2 * MIN);
    expect(s.edits).toEqual([]);
    expect(db.states.every((d) => d.live)).toBe(true);
    expect(alerts.hasFailed(account() as any)).toBe(true);
    vi.unstubAllGlobals();
  });

  it('do nothing while the plugin is off', async () => {
    db.cfg = { core: {}, enabledPlugins: {}, socialAlerts: { accounts: [account()] } };
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await alerts.checkSocialAlerts({ guilds: { cache: new Map([['g', setup().guild]]) } } as any, T0);
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
