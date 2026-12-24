import { AUTO_REPLY_TRIGGERS, AutoReplySchema } from '@nightbot/shared';
import { EmbedBuilder } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildNightEmbed, toReplyBody } from '../bot/commands/helpers.js';
import { matchesAutoReplyRule, type AutoReplyEventContext } from '../bot/plugins/autoReply.js';
import { resolveLogChannelId } from '../bot/plugins/logging.js';
import { countStars, replyQuote, starboardColor } from '../bot/plugins/starboard.js';
import { handleMemberWelcomeLeave, noteBan } from '../bot/plugins/welcome.js';

describe('Auto Reply triggers', () => {
  const rule = (type: string, value = '') =>
    ({ id: 'r', name: 'r', enabled: true, triggers: [{ type, value, wildcard: false }] }) as never;

  const HAPPENS: Record<string, [value: string, ctx: AutoReplyEventContext]> = {
    text: ['hi', { eventType: 'message', content: 'hi' }],
    pin: ['', { eventType: 'pin' }],
    boost: ['', { eventType: 'boost' }],
    boost_level_1: ['', { eventType: 'boost', boostTier: 1 }],
    boost_level_2: ['', { eventType: 'boost', boostTier: 2 }],
    boost_level_3: ['', { eventType: 'boost', boostTier: 3 }],
    discord_invite: ['', { eventType: 'message', content: 'discord.gg/abc' }],
    spotify_invite: ['', { eventType: 'message', content: 'https://open.spotify.com/x' }],
    poll: ['', { eventType: 'message', hasPoll: true }],
    sticker: ['', { eventType: 'message', hasSticker: true }],
    specific_sticker: ['5', { eventType: 'message', stickerIds: ['5'] }],
    custom_emoji: ['', { eventType: 'message', customEmojiIds: ['7'] }],
    specific_emoji: ['7', { eventType: 'message', customEmojiIds: ['7'] }],
    image: ['', { eventType: 'message', hasImage: true }],
    video: ['', { eventType: 'message', hasVideo: true }],
    file: ['', { eventType: 'message', hasFile: true }],
  };

  it('every trigger offered on the dashboard is covered here', () => {
    expect(AUTO_REPLY_TRIGGERS.map((t) => t.type).sort()).toEqual(Object.keys(HAPPENS).sort());
  });

  it.each(Object.entries(HAPPENS))('%s can be saved and reacts', (type, [value, ctx]) => {
    const saved = AutoReplySchema.safeParse({
      name: 'r',
      triggers: [{ type, value, wildcard: false }],
      responseType: 'reaction',
    });
    expect(saved.success).toBe(true);
    expect(matchesAutoReplyRule(rule(type, value), ctx)).toBe(true);
    expect(matchesAutoReplyRule(rule(type, value), { eventType: 'message', content: 'nothing' })).toBe(false);
  });
});

describe('Welcome: banned members', () => {
  const sent: string[] = [];
  const guild = {
    id: '111111111111111111',
    name: 'T',
    memberCount: 1,
    ownerId: '1',
    channels: {
      fetch: async () => ({
        isTextBased: () => true,
        isDMBased: () => false,
        send: async (p: { content: string }) => void sent.push(p.content),
      }),
    },
  };
  const member = (id: string) =>
    ({
      id,
      guild,
      nickname: null,
      joinedTimestamp: 0,
      user: { username: 'sam', createdTimestamp: 0, displayAvatarURL: () => 'https://x.test/a.png' },
    }) as never;
  const item = (type: string) => ({
    id: type,
    type,
    channelId: '333333333333333333',
    message: { mode: 'text', content: `${type} message` },
  });
  const cfg = (...types: string[]) =>
    ({ enabledPlugins: { welcome: true }, welcome: { messages: types.map(item) } }) as never;

  beforeEach(() => {
    sent.length = 0;
    vi.useFakeTimers();
  });
  const leave = async (id: string, c: never) => {
    const done = handleMemberWelcomeLeave(member(id), c);
    await vi.runAllTimersAsync();
    await done;
    vi.useRealTimers();
  };

  it('get the ban message only', async () => {
    noteBan(guild.id, 'u1');
    await leave('u1', cfg('goodbye', 'ban'));
    expect(sent).toEqual(['ban message']);
  });

  it('get the ban message even when Discord reports the ban second', async () => {
    const done = handleMemberWelcomeLeave(member('u2'), cfg('goodbye', 'ban'));
    noteBan(guild.id, 'u2');
    await vi.runAllTimersAsync();
    await done;
    vi.useRealTimers();
    expect(sent).toEqual(['ban message']);
  });

  it('still get the goodbye when no ban message is set up', async () => {
    noteBan(guild.id, 'u3');
    await leave('u3', cfg('goodbye'));
    expect(sent).toEqual(['goodbye message']);
  });

  it('a ban from earlier is not repeated when the member is back and leaves again', async () => {
    noteBan(guild.id, 'u5', Date.now() - 2 * 60_000);
    await leave('u5', cfg('goodbye', 'ban'));
    vi.useFakeTimers();
    noteBan(guild.id, 'u6');
    await leave('u6', cfg('goodbye', 'ban'));
    vi.useFakeTimers();
    await leave('u6', cfg('goodbye', 'ban'));
    expect(sent).toEqual(['goodbye message', 'ban message', 'goodbye message']);
  });

  it('members who simply leave get the goodbye', async () => {
    await leave('u4', cfg('goodbye', 'ban'));
    expect(sent).toEqual(['goodbye message']);
  });
});

describe('"respond with embeds"', () => {
  const cfg = (on: boolean) => ({ core: { respondWithEmbeds: on } }) as never;

  it('turns plain replies into embeds', () => {
    const body = toReplyBody('Warned.', cfg(true));
    expect(body.content).toBeUndefined();
    expect((body.embeds![0] as EmbedBuilder).data.description).toBe('Warned.');
  });
  it('leaves them as text when off', () => {
    expect(toReplyBody('Warned.', cfg(false))).toMatchObject({ content: 'Warned.' });
  });
  it('never pings anyone', () => {
    expect(toReplyBody('@everyone', cfg(false)).allowedMentions).toEqual({ parse: [] });
    expect(toReplyBody('@everyone', cfg(true)).allowedMentions).toEqual({ parse: [] });
  });
});

describe('Starboard', () => {
  const sb = (over: object) => ({ colorChoice: 'specific', embedColor: '#112233', ...over }) as never;

  it('the random color is random per message but stays the same on that message', () => {
    const random = sb({ colorChoice: 'random' });
    const colors = Array.from({ length: 20 }, (_, i) => starboardColor(random, `msg${i}`, null, null));
    expect(new Set(colors).size).toBeGreaterThan(10);
    expect(starboardColor(random, 'msg1', null, null)).toBe(colors[1]);
    for (const c of colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('role colors are used, with the chosen color when there is none', () => {
    expect(starboardColor(sb({ colorChoice: 'user_role' }), 'm', '#abcdef', null)).toBe('#abcdef');
    expect(starboardColor(sb({ colorChoice: 'user_role' }), 'm', '#000000', null)).toBe('#112233');
    expect(starboardColor(sb({ colorChoice: 'bot_role' }), 'm', null, '#00ff00')).toBe('#00ff00');
  });

  it('super reactions count by their weight', async () => {
    const reaction = {
      users: {
        fetch: async ({ type }: { type: number }) => new Map((type === 1 ? ['s1', 's2'] : ['a']).map((id) => [id, {}])),
      },
    };
    expect(
      await countStars(reaction as never, 'author', { allowSelfStar: false, superReactionValue: 3 } as never)
    ).toBe(7);
  });

  it('the replied-to message is quoted on one line', () => {
    expect(replyQuote({}, 'sam', 'line one\nline two')).toBe('> **Replying to sam:** line one line two');
    expect(replyQuote({}, 'sam', 'x'.repeat(500)).length).toBeLessThan(260);
    expect(replyQuote({}, 'sam', '')).toBe('> **Replying to sam:** *attachment*');
  });
});

describe('colors and log routing', () => {
  it('a mistyped color falls back instead of breaking the message', () => {
    expect(buildNightEmbed('t', 'd', '#12').data.color).toBe(0x3b82f6);
    expect(buildNightEmbed('t', 'd', '#ff0000').data.color).toBe(0xff0000);
  });

  it('events go to the default channel again once separate channels are switched off', () => {
    const cfg = (separateEvents: boolean) =>
      ({
        logging: {
          separateEvents,
          defaultChannelId: 'main',
          ignoredChannels: [],
          privateChannelLogs: [],
          events: { memberJoin: { enabled: true, channelId: 'joins' } },
        },
      }) as never;
    expect(resolveLogChannelId(cfg(true), 'memberJoin')).toBe('joins');
    expect(resolveLogChannelId(cfg(false), 'memberJoin')).toBe('main');
  });
});
