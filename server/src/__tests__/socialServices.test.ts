import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/env.js', () => ({
  loadEnv: () => ({ twitchClientId: 'id', twitchClientSecret: 's', kickClientId: 'k', kickClientSecret: 's' }),
}));

const { getText } = await import('../services/social/http.js');
const { nameFrom } = await import('../services/social/types.js');
const { findChannel, parseFeed } = await import('../services/social/youtube.js');
const { findTwitchUser, twitchStatus } = await import('../services/social/twitch.js');
const { findKickChannel, kickStatus } = await import('../services/social/kick.js');

const ID = 'UC1234567890123456789012';
const FEED = `<?xml version="1.0"?><feed xmlns:yt="x"><title>Sara &amp; Friends</title>
<entry><yt:videoId>abcdefghijk</yt:videoId><title>&#x41;nswers &lt;3</title><published>2026-12-25T10:00:00+00:00</published></entry>
<entry><yt:videoId>bad id</yt:videoId><title>x</title><published>nope</published></entry></feed>`;

const asked: Array<{ url: string; init?: RequestInit }> = [];
const serve = (pages: Array<[RegExp, unknown, number?]>) =>
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push({ url, init });
    const [, body, status] = pages.find(([match]) => match.test(url)) ?? [/./, '', 404];
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: status ?? 200 });
  });
afterEach(() => {
  vi.unstubAllGlobals();
  asked.length = 0;
});

describe('what staff type', () => {
  it('can be a name or a link, of the right site only', () => {
    expect(nameFrom(' @sara ', ['twitch.tv'])).toBe('sara');
    expect(nameFrom('https://www.twitch.tv/sara/about?x=1', ['twitch.tv'])).toBe('sara');
    expect(nameFrom('youtube.com/channel/' + ID, ['youtube.com'])).toBe(ID);
    expect(nameFrom('https://evil.com/sara', ['twitch.tv'])).toBeNull();
    expect(nameFrom('two words', ['kick.com'])).toBeNull();
  });

  it('never makes NightBot visit another address', async () => {
    await expect(getText('https://evil.com/x')).rejects.toThrow('Not an allowed address');
    await expect(getText('http://www.youtube.com/x')).rejects.toThrow('Not an allowed address');
    serve([]);
    for (const bad of ['../../etc', 'a?b=1', 'x'.repeat(80)]) {
      expect(await findKickChannel(bad)).toBeNull();
      expect(await findTwitchUser(bad)).toBeNull();
    }
    expect(asked).toEqual([]);
  });
});

describe('YouTube', () => {
  it('reads the feed', () => {
    expect(parseFeed(FEED)).toEqual({
      name: 'Sara & Friends',
      videos: [
        {
          id: 'abcdefghijk',
          title: 'Answers <3',
          url: 'https://www.youtube.com/watch?v=abcdefghijk',
          publishedAt: Date.parse('2026-12-25T10:00:00Z'),
        },
      ],
    });
    expect(() => parseFeed('<html>Sorry</html>')).toThrow();
  });

  it('finds a channel by handle or id', async () => {
    serve([
      [/@sara$/, `<link rel="canonical" href="https://www.youtube.com/channel/${ID}">`],
      [/feeds\/videos/, FEED],
    ]);
    const found = { accountId: ID, name: 'Sara & Friends', url: `https://www.youtube.com/channel/${ID}` };
    expect(await findChannel('https://youtube.com/@sara')).toEqual(found);
    expect(await findChannel(ID)).toEqual(found);
    expect(await findChannel('@nobody')).toBeNull();
  });
});

describe('Twitch', () => {
  it('logs in once, finds people, and tells live from offline', async () => {
    serve([
      [/oauth2\/token/, { access_token: 't', expires_in: 3600 }],
      [/users\?login=sara/, { data: [{ id: '42', login: 'sara', display_name: 'Sara' }] }],
      [/users\?/, { data: [] }],
      [
        /streams/,
        {
          data: [
            {
              id: 's',
              user_id: '42',
              title: 'T',
              game_name: 'G',
              started_at: '2026-12-25T10:00:00Z',
              thumbnail_url: 'https://i/{width}x{height}.jpg',
            },
          ],
        },
      ],
    ]);
    expect(await findTwitchUser('Sara')).toEqual({ accountId: '42', name: 'Sara', url: 'https://www.twitch.tv/sara' });
    expect(await findTwitchUser('ghost')).toBeNull();
    const status = await twitchStatus(['42', '43']);
    expect(status.get('42')).toMatchObject({ id: 's', thumbnailUrl: 'https://i/640x360.jpg' });
    expect(status.get('43')).toBeNull();
    expect(asked.filter((a) => a.url.includes('oauth2'))).toHaveLength(1);
    expect(asked[1]!.init?.headers).toMatchObject({ Authorization: 'Bearer t', 'Client-Id': 'id' });
  });
});

describe('Kick', () => {
  it('tells live from offline, and concludes nothing from an answer it does not understand', async () => {
    serve([
      [/oauth\/token/, { access_token: 't', expires_in: '3600' }],
      [
        /channels/,
        {
          data: [
            {
              slug: 'sara',
              stream_title: 'T',
              category: { name: 'G' },
              stream: { is_live: true, start_time: '2026-12-25T10:00:00Z' },
            },
            { slug: 'omar', stream: { is_live: false } },
            { slug: 'odd' },
            { slug: 'new', stream: { is_live: true, start_time: '0001-01-01T00:00:00Z' } },
          ],
        },
      ],
    ]);
    const status = await kickStatus(['sara', 'omar', 'odd', 'new', 'gone']);
    expect(status.get('new')).toMatchObject({ id: 'live' });
    expect(status.get('new')!.startedAt).toBeGreaterThan(Date.parse('2026-01-01'));
    expect(status.get('sara')).toMatchObject({ title: 'T', category: 'G' });
    expect(status.get('omar')).toBeNull();
    expect([status.has('odd'), status.has('gone')]).toEqual([false, false]);
  });
});
