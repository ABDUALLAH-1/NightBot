/* eslint-disable @typescript-eslint/no-explicit-any -- a small in-memory Discord server */
import { MessageFlags, PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  xp: new Map<string, { xp: number; inServer: boolean; lastTextAt: number; announced: number }>(),
  cfg: null as any,
  card: Buffer.from('card') as Buffer | null,
  cards: [] as any[],
}));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => db.cfg }));
vi.mock('../services/imageCard.js', () => ({
  renderLevelCard: async (input: any) => (db.cards.push(input), db.card),
  renderWelcomeCard: async (input: any) => (db.cards.push(input), db.card),
}));
vi.mock('../services/levelStore.js', async () => {
  const { levelProgress } = await import('@nightbot/shared');
  const of = (id: string) => {
    if (!db.xp.has(id)) db.xp.set(id, { xp: 0, inServer: true, lastTextAt: 0, announced: 0 });
    return db.xp.get(id)!;
  };
  const earn = (id: string, amount: number) => {
    const e = of(id);
    e.xp += amount;
    const { level } = levelProgress(e.xp);
    if (level <= e.announced) return null;
    return (e.announced = level);
  };
  return {
    earnTextXp: async (m: any, amount: number, cooldown: number) => {
      const e = of(m.userId);
      if (Date.now() - e.lastTextAt < cooldown) return { earned: 0, newLevel: null };
      e.lastTextAt = Date.now();
      return { earned: amount, newLevel: earn(m.userId, amount) };
    },
    earnXp: async (m: any, amount: number) => earn(m.userId, amount),
    takeBackXp: async (_g: string, id: string, amount: number) => void (of(id).xp -= amount),
    editXp: async (_g: string, id: string, edit: (xp: number) => number) => {
      const e = of(id);
      e.xp = Math.max(0, edit(e.xp));
      return { xp: e.xp, level: levelProgress(e.xp).level };
    },
    xpOf: async (_g: string, id: string) => of(id).xp,
    rankOf: async (_g: string, xp: number) => [...db.xp.values()].filter((e) => e.xp > xp).length + 1,
    setInServer: async (_g: string, id: string, inServer: boolean) => void (of(id).inServer = inServer),
    topMembers: async (_g: string, skip: number, limit: number) => {
      const all = [...db.xp].map(([userId, e]) => ({ userId, ...e })).sort((a, b) => b.xp - a.xp);
      return { members: all.slice(skip, skip + limit), total: all.length };
    },
  };
});

import { executeLevelCommand } from '../bot/commands/levels.js';
import {
  awardMessageXp,
  awardVoiceXp,
  buildLeaderboard,
  earningInVoice,
  restoreLevel,
  takeBackMessageXp,
} from '../bot/plugins/levels.js';
import { handleMemberWelcomeJoin } from '../bot/plugins/welcome.js';
import { attachCard, hasContent } from '../services/cardMessage.js';

const SARA = '200000000000000001';
const MOD = '200000000000000002';
const ADMIN = '200000000000000003';
const R5 = '300000000000000005';
const R1 = '300000000000000001';
const DANGER = '300000000000000009';

function setup(levels: any = {}) {
  db.cfg = {
    core: { language: 'en' },
    enabledPlugins: { levels: true, welcome: true },
    levels: {
      textXp: { enabled: true, min: 15, max: 25, cooldownSec: 60 },
      voiceXp: { enabled: true, perMinute: 10 },
      ignoredChannels: [],
      ignoredRoles: [],
      rewards: [
        { id: 'a', level: 1, roleId: R1 },
        { id: 'b', level: 5, roleId: R5 },
        { id: 'c', level: 1, roleId: DANGER },
      ],
      announce: { where: 'same', message: { mode: 'text', content: '{user.nick} is level {level}!' }, showCard: false },
      card: { backgroundColor: '#000000', accentColor: '#000000', textColor: '#ffffff' },
      webLeaderboard: false,
      ...levels,
    },
    welcome: { regularAutoroles: [], botAutoroles: [], messages: [] },
  };
  const roles = new Map<string, any>();
  const role = (id: string, position: number, bits = 0n) =>
    roles.set(id, { id, name: id, position, managed: false, permissions: new PermissionsBitField(bits) });
  role(R1, 1);
  role(R5, 2);
  role(DANGER, 3, P.Administrator);
  const channels = new Map<string, any>();
  const channel = (id: string, over: any = {}) => {
    const c = {
      id,
      parentId: null,
      parent: null,
      sent: [] as any[],
      isTextBased: () => true,
      isDMBased: () => false,
      send: async (body: any) => void c.sent.push(body),
      ...over,
    };
    channels.set(id, c);
    return c;
  };
  const guild: any = {
    id: '100000000000000000',
    name: 'Night Town',
    ownerId: '9',
    memberCount: 3,
    afkChannelId: 'afk',
    voiceStates: { cache: new Map() },
    roles: { cache: roles },
    channels: { cache: channels, fetch: async (id: string) => channels.get(id) ?? null },
    members: { me: { roles: { highest: { position: 10 } } }, cache: new Map(), fetch: async () => null },
  };
  const member = (id: string, name: string, bits = 0n, bot = false) => {
    const m: any = {
      id,
      guild,
      displayName: name,
      nickname: name,
      user: { id, username: `user_${id.slice(-1)}`, globalName: null, bot, displayAvatarURL: () => 'u' },
      displayAvatarURL: () => 'avatar',
      permissions: { has: (bit: bigint) => new PermissionsBitField(bits).has(bit) },
      dms: [] as any[],
      send: async (body: any) => void m.dms.push(body),
      roles: {
        cache: new Map(),
        add: vi.fn(async (ids: string[]) => ids.forEach((r) => m.roles.cache.set(r, roles.get(r)))),
        remove: vi.fn(async (ids: string[]) => ids.forEach((r) => m.roles.cache.delete(r))),
      },
    };
    guild.members.fetch = async (q: any) => (typeof q === 'string' ? known.get(q) : null) ?? null;
    known.set(id, m);
    return m;
  };
  const known = new Map<string, any>();
  guild.members.cache = { find: () => undefined, get: (id: string) => known.get(id) };
  const general = channel('general');
  const sara = member(SARA, 'Sara');
  const say = (m: any, where: any = general, over: any = {}) => {
    const message: any = { id: `m${Math.random()}`, guild, member: m, channel: where, system: false, ...over };
    return awardMessageXp(message, db.cfg).then(() => message.id as string);
  };
  const run = async (actor: any, commandName: string, text = '') => {
    const replies: any[] = [];
    await executeLevelCommand({
      commandName,
      guild,
      member: actor,
      config: db.cfg,
      args: text.split(' ').filter(Boolean),
      reply: async (r: any) => void replies.push(typeof r === 'string' ? { content: r } : r),
    } as any);
    return replies[0];
  };
  return { guild, general, sara, channel, member, say, run };
}
const xp = (id = SARA) => db.xp.get(id)?.xp ?? 0;
const setXp = (value: number, id = SARA) => db.xp.set(id, { xp: value, inServer: true, lastTextAt: 0, announced: 0 });

beforeEach(() => {
  db.xp.clear();
  db.cards = [];
  db.card = Buffer.from('card');
  vi.useFakeTimers({ now: 1_000_000_000 });
});

describe('XP in chat', () => {
  it('is between the two limits, once per cooldown', async () => {
    const s = setup();
    await s.say(s.sara);
    expect(xp()).toBeGreaterThanOrEqual(15);
    expect(xp()).toBeLessThanOrEqual(25);
    const before = xp();
    await s.say(s.sara);
    expect(xp()).toBe(before);
    vi.advanceTimersByTime(60_000);
    await s.say(s.sara);
    expect(xp()).toBeGreaterThan(before);
  });

  it('is not earned in ignored places, with ignored roles, by system messages, or while it is off', async () => {
    const s = setup({ ignoredChannels: ['general', 'category'], ignoredRoles: [R5] });
    await s.say(s.sara);
    await s.say(s.sara, s.channel('thread', { parentId: 'general' }));
    await s.say(s.sara, s.channel('deep', { parentId: 'x', parent: { parentId: 'category' } }));
    await s.say(s.sara, s.channel('free'), { system: true });
    s.sara.roles.cache.set(R5, {});
    await s.say(s.sara, s.channel('free'));
    s.sara.roles.cache.clear();
    db.cfg.levels.textXp.enabled = false;
    await s.say(s.sara, s.channel('free'));
    expect(xp()).toBe(0);
  });

  it('is taken back when the message is deleted, once, and only for a while', async () => {
    const s = setup();
    const id = await s.say(s.sara);
    await takeBackMessageXp([id, id, 'unknown']);
    expect(xp()).toBe(0);
    vi.advanceTimersByTime(60_000);
    const old = await s.say(s.sara);
    const earned = xp();
    vi.advanceTimersByTime(16 * 60_000);
    await takeBackMessageXp([old]);
    expect(xp()).toBe(earned);
  });
});

describe('XP in voice', () => {
  const state = (member: any, over: any = {}) => ({ member, mute: false, deaf: false, suppress: false, ...over });

  it('needs someone who can hear you, and is not for muted, deafened, or audience members', () => {
    const s = setup();
    const [a, b, bot] = [s.member('1', 'a'), s.member('2', 'b'), s.member('3', 'bot', 0n, true)];
    const earning = (...states: any[]) => earningInVoice(states).map((v: any) => v.member.id);
    expect(earning(state(a))).toEqual([]);
    expect(earning(state(a), state(bot))).toEqual([]);
    expect(earning(state(a), state(b))).toEqual(['1', '2']);
    expect(earning(state(a), state(b, { mute: true }))).toEqual(['1']);
    expect(earning(state(a), state(b, { mute: true, deaf: true }))).toEqual([]);
    expect(earning(state(a), state(b, { suppress: true }))).toEqual(['1']);
  });

  it('comes once a minute, not in the AFK channel, and not for time NightBot was off', async () => {
    const s = setup();
    const b = s.member('2', 'b');
    const room = s.channel('room');
    const join = (channelId: string) => {
      s.guild.voiceStates.cache.set('a', { ...state(s.sara), channelId, channel: room });
      s.guild.voiceStates.cache.set('b', { ...state(b), channelId, channel: room });
    };
    const client: any = { guilds: { cache: new Map([['g', s.guild]]) } };
    join('room');
    const start = 5_000_000_000;
    await awardVoiceXp(client, start);
    expect(xp()).toBe(10);
    await awardVoiceXp(client, start + 45_000);
    expect(xp()).toBe(10);
    await awardVoiceXp(client, start + 60_500);
    await awardVoiceXp(client, start + 120_000);
    expect(xp()).toBe(30);
    await awardVoiceXp(client, start + 3_600_000);
    expect(xp()).toBe(40);
    join('afk');
    await awardVoiceXp(client, start + 3_700_000);
    expect(xp()).toBe(40);
  });
});

describe('levelling up', () => {
  it('gives every reward up to the level, but never a dangerous role', async () => {
    const s = setup();
    setXp(5000);
    await s.say(s.sara);
    expect(s.sara.roles.add).toHaveBeenCalledWith([R1, R5], expect.anything());
    expect(s.sara.roles.cache.has(DANGER)).toBe(false);
  });

  it('is announced where staff want, and pings nobody but the member', async () => {
    const s = setup();
    s.sara.nickname = s.sara.displayName = '@everyone <@&300000000000000009>';
    setXp(99);
    await s.say(s.sara);
    const [sent] = s.general.sent;
    expect(sent.content).not.toMatch(/@everyone|<@&/);
    expect(sent.content).toContain('is level 1!');
    expect(sent.allowedMentions).toEqual({ users: [SARA] });

    const news = s.channel('news');
    for (const [where, count] of [
      ['channel', () => news.sent.length],
      ['dm', () => s.sara.dms.length],
      ['off', () => 1],
    ] as const) {
      Object.assign(db.cfg.levels.announce, { where, channelId: 'news' });
      setXp(99);
      await s.say(s.sara);
      expect(count()).toBe(1);
    }
    expect(s.general.sent).toHaveLength(1);
  });

  it('can show the Level Card, and still says it when no card can be drawn', async () => {
    const s = setup();
    db.cfg.levels.announce.showCard = true;
    setXp(99);
    await s.say(s.sara);
    expect(s.general.sent[0].files).toHaveLength(1);
    db.card = null;
    setXp(99);
    await s.say(s.sara);
    expect(s.general.sent[1].files).toBeUndefined();
    expect(s.general.sent[1].content).toContain('level 1');
  });

  it('is remembered when someone comes back', async () => {
    const s = setup();
    setXp(5000);
    db.xp.get(SARA)!.inServer = false;
    await restoreLevel(s.sara, db.cfg);
    expect(s.sara.roles.add).toHaveBeenCalledWith([R1, R5], expect.anything());
    expect(db.xp.get(SARA)!.inServer).toBe(true);
    expect(s.general.sent).toEqual([]);
  });
});

describe('/xp', () => {
  it('gives, takes, sets, and resets, and keeps the reward roles in step', async () => {
    const s = setup();
    const mod = s.member(MOD, 'Mod', P.ModerateMembers);
    expect((await s.run(mod, 'xp', `give ${SARA} 5,000`)).content).toBe(
      `<@${SARA}> now has **5,000 XP** and is level **10**.`
    );
    expect([...s.sara.roles.cache.keys()]).toEqual([R1, R5]);
    await s.run(mod, 'xp', `take ${SARA} 4800`);
    expect(xp()).toBe(200);
    expect([...s.sara.roles.cache.keys()]).toEqual([R1]);
    await s.run(mod, 'xp', `set ${SARA} 42`);
    expect(xp()).toBe(42);
    await s.run(mod, 'xp', `reset ${SARA}`);
    expect(xp()).toBe(0);
    expect(s.sara.roles.cache.size).toBe(0);
  });

  it('works by ID for someone who left', async () => {
    const s = setup();
    setXp(500, '299999999999999999');
    await s.run(s.member(MOD, 'Mod'), 'xp', 'reset 299999999999999999');
    expect(xp('299999999999999999')).toBe(0);
  });

  it('does not let moderators change their own XP, and refuses nonsense', async () => {
    const s = setup();
    const mod = s.member(MOD, 'Mod', P.ModerateMembers);
    expect((await s.run(mod, 'xp', `give ${MOD} 500`)).content).toMatch(/Only administrators/);
    expect(xp(MOD)).toBe(0);
    await s.run(s.member(ADMIN, 'Admin', P.Administrator), 'xp', `give ${ADMIN} 500`);
    expect(xp(ADMIN)).toBe(500);
    for (const text of [
      '',
      `give ${SARA}`,
      `give ${SARA} -5`,
      `give ${SARA} 1.5`,
      `give ${SARA} 9999999999`,
      `toString ${SARA} 5`,
    ]) {
      expect((await s.run(mod, 'xp', text)).content).toMatch(/^Usage/);
    }
    expect((await s.run(mod, 'xp', `give ${s.member('200000000000000007', 'bot', 0n, true).id} 5`)).content).toMatch(
      /Bots/
    );
  });
});

describe('/rank and /leaderboard', () => {
  it('shows the card, or the same facts as text', async () => {
    const s = setup();
    setXp(340);
    const other = s.member('200000000000000005', '日本');
    expect((await s.run(s.sara, 'rank')).files).toHaveLength(1);
    expect(db.cards[0]).toMatchObject({ name: 'Sara', rank: 1, level: 2, into: 85, needed: 220 });
    await s.run(s.sara, 'rank', `<@${other.id}>`);
    expect(db.cards[1]).toMatchObject({ name: 'user_5', level: 0 });
    db.card = null;
    expect((await s.run(s.sara, 'rank')).embed.toJSON().description).toContain('**Level:** 2');
    db.cfg.enabledPlugins.levels = false;
    expect((await s.run(s.sara, 'rank')).content).toBe('Levels are off in this server.');
  });

  it('turns pages, never past the end, and links to the website only when it is on', async () => {
    const s = setup();
    for (let i = 0; i < 25; i++) setXp(1000 - i, `user${i}`);
    const first = await buildLeaderboard(s.guild, db.cfg, 0);
    expect(first.embed!.toJSON().description!.split('\n')).toHaveLength(10);
    const ids = (r: any) =>
      r.components[0].toJSON().components.map((b: any) => [b.custom_id ?? b.url, Boolean(b.disabled)]);
    expect(ids(first)).toEqual([
      ['nb_lb:-1', true],
      ['nb_lb:1', false],
    ]);
    db.cfg.levels.webLeaderboard = true;
    const past = await buildLeaderboard(s.guild, db.cfg, 99);
    expect(past.embed!.toJSON().description).toContain('**21.** <@user20>');
    expect(ids(past)[2][0]).toMatch(/\/leaderboard\/100000000000000000$/);
    expect((await buildLeaderboard(s.guild, db.cfg, -5)).embed!.toJSON().description).toContain('**1.**');
  });
});

describe('Welcome cards', () => {
  const style = { backgroundColor: '#000000', accentColor: '#000000', textColor: '#ffffff' };
  const item = (over: any = {}) => ({
    id: 'w',
    type: 'join',
    channelId: 'general',
    message: { mode: 'embed', embed: { title: 'Hi' } },
    card: { enabled: true, title: 'Welcome {user}!', subtitle: 'Member {server.members}', style },
    ...over,
  });

  it('are drawn with a readable name and shown inside the embed', async () => {
    const s = setup();
    s.sara.nickname = 'Sara 🎮';
    db.cfg.welcome.messages = [item()];
    await handleMemberWelcomeJoin(s.sara, db.cfg);
    expect(db.cards[0]).toMatchObject({ name: 'Sara', title: 'Welcome Sara!', subtitle: 'Member 3' });
    expect(s.general.sent[0].embeds[0].data.image.url).toBe('attachment://card.png');
  });

  it('never stop the message, and an empty message is not sent', async () => {
    const s = setup();
    db.card = null;
    db.cfg.welcome.messages = [item(), item({ message: { mode: 'text', content: '' } }), item({ card: undefined })];
    await handleMemberWelcomeJoin(s.sara, db.cfg);
    expect(s.general.sent).toHaveLength(2);
  });

  it('fit every kind of message', () => {
    const card = Buffer.from('x');
    const v2 = attachCard({ flags: MessageFlags.IsComponentsV2, components: [] }, card) as any;
    expect(v2.components[0].items[0].media.url).toBe('attachment://card.png');
    const own = attachCard({ embeds: [{ image: { url: 'https://x/y.png' } }] }, card) as any;
    expect(own.embeds[0].image.url).toBe('https://x/y.png');
    expect(own.files).toHaveLength(1);
    expect(attachCard({ content: 'a' }, null)).toEqual({ content: 'a' });
    expect(hasContent({})).toBe(false);
  });
});
