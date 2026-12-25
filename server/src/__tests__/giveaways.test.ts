/* eslint-disable @typescript-eslint/no-explicit-any -- a small in-memory Discord server and database */
import { DiscordAPIError, PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ giveaways: [] as any[], entries: [] as any[], number: 0, cfg: null as any, xp: 0 }));

const matches = (doc: any, filter: any): boolean =>
  Object.entries(filter).every(([key, want]: [string, any]) => {
    if (key === '$or') return want.some((f: any) => matches(doc, f));
    const value = doc[key];
    if (Array.isArray(want)) return JSON.stringify(value) === JSON.stringify(want);
    if (want && typeof want === 'object' && !(want instanceof Date)) {
      if ('$gt' in want) return value > want.$gt;
      if ('$lt' in want) return value !== null && value < want.$lt;
      if ('$lte' in want) return value <= want.$lte;
      if ('$in' in want) return want.$in.includes(value);
    }
    return value === want;
  });
const chain = (value: any): any => ({
  lean: () => Promise.resolve(structuredClone(value)),
  select: () => chain(value),
  sort: () => chain(value),
  limit: () => chain(value),
});
const change = (doc: any, u: any) => {
  Object.assign(doc, u.$set);
  for (const [key, { $each }] of Object.entries<any>(u.$addToSet ?? {}))
    doc[key] = [...new Set([...doc[key], ...$each])];
};
vi.mock('../db/models/Events.js', () => ({
  GiveawayModel: {
    create: async (d: any) => {
      const doc = {
        _id: `g${db.giveaways.length + 1}`,
        messageId: null,
        status: 'running',
        drawingAt: null,
        endedAt: null,
        winnerIds: [],
        replacedIds: [],
        entryCount: 0,
        ...d,
      };
      db.giveaways.push(doc);
      return { toObject: () => structuredClone(doc) };
    },
    countDocuments: async (f: any) => db.giveaways.filter((g) => matches(g, f)).length,
    findOne: (f: any) => chain(db.giveaways.find((g) => matches(g, f)) ?? null),
    find: (f: any) => chain(db.giveaways.filter((g) => matches(g, f))),
    updateOne: async (f: any, u: any) => {
      const doc = db.giveaways.find((g) => matches(g, f));
      if (doc) change(doc, u);
    },
    findOneAndUpdate: (f: any, u: any) => {
      const doc = db.giveaways.find((g) => matches(g, f));
      if (doc) change(doc, u);
      return chain(doc ?? null);
    },
    deleteOne: async (f: any) => void (db.giveaways = db.giveaways.filter((g) => !matches(g, f))),
  },
  GiveawayEntryModel: {
    updateOne: async (f: any, u: any) => {
      if (db.entries.some((e) => matches(e, f))) return { upsertedCount: 0 };
      db.entries.push({ ...f, ...u.$setOnInsert });
      return { upsertedCount: 1 };
    },
    updateMany: async (f: any, u: any) => db.entries.filter((e) => matches(e, f)).forEach((e) => change(e, u)),
    find: (f: any) => chain(db.entries.filter((e) => matches(e, f))),
    countDocuments: async (f: any) => db.entries.filter((e) => matches(e, f)).length,
    deleteOne: async (f: any) => {
      const before = db.entries.length;
      db.entries = db.entries.filter((e) => !matches(e, f));
      return { deletedCount: before - db.entries.length };
    },
    deleteMany: async (f: any) => void (db.entries = db.entries.filter((e) => !matches(e, f))),
  },
}));
vi.mock('../db/models/GuildConfig.js', () => ({ allocateGiveawayNumber: async () => ++db.number }));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => db.cfg }));
vi.mock('../services/levelStore.js', () => ({ xpOf: async () => db.xp }));

import { executeEventCommand, parseGiveawayStart, parsePoll } from '../bot/commands/events.js';
import { handleGiveawayButton } from '../bot/plugins/giveaways.js';
import { drawOrder } from '../services/giveawayDraw.js';
import {
  cancelGiveaway,
  endDueGiveaways,
  endGiveaway,
  refreshEntryCounts,
  rerollGiveaway,
  startGiveaway,
} from '../services/giveawayService.js';

const G = '100000000000000000';
const CH = '400000000000000001';
const VIP = '300000000000000001';
const DAY = 86_400_000;
const id = (n: number) => `2000000000000000${String(n).padStart(2, '0')}`;
const input = (over: any = {}) => ({
  channelId: CH,
  prize: 'Nitro',
  description: '',
  winnerCount: 1,
  durationMs: DAY,
  pingRoleId: null,
  requirements: { roleIds: [], minLevel: 0, minAccountDays: 0 },
  bonusEntries: [],
  ...over,
});

function setup() {
  db.cfg = {
    core: { language: 'en' },
    enabledPlugins: { giveaways: true },
    moderation: { moderatorRoles: [] },
    giveaways: { managerRoles: ['300000000000000009'], dmWinners: true, color: '#3b82f6' },
  };
  const members = new Map<string, any>();
  const dms: any[] = [];
  const channel: any = {
    id: CH,
    sent: [] as any[],
    edits: [] as any[],
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => true }),
    send: vi.fn(async (body: any) => {
      channel.sent.push(body);
      return { id: `m${channel.sent.length}` };
    }),
    messages: { edit: async (_id: string, body: any) => void channel.edits.push(body) },
  };
  const state = { discordIsDown: false };
  const guild: any = {
    id: G,
    name: 'Night Town',
    ownerId: '9',
    available: true,
    channels: { cache: new Map([[CH, channel]]), fetch: async (c: string) => (c === CH ? channel : null) },
    members: {
      fetch: async (userId: string) => {
        if (state.discordIsDown) throw new Error('503 Service Unavailable');
        const member = members.get(userId);
        if (member) return member;
        throw new DiscordAPIError({ code: 10007, message: 'Unknown Member' } as any, 10007, 404, 'GET', '', {} as any);
      },
    },
    client: { users: { fetch: async (u: string) => ({ send: async (text: string) => void dms.push([u, text]) }) } },
  };
  const join = (n: number, over: any = {}) => {
    const m: any = {
      id: id(n),
      guild,
      user: { id: id(n), createdTimestamp: Date.now() - 100 * DAY },
      roles: { cache: new Map() },
      permissions: { has: () => false },
      ...over,
    };
    members.set(m.id, m);
    return m;
  };
  const press = async (n: number, giveawayId = 'g1', kind = 'enter') => {
    const replies: any[] = [];
    await handleGiveawayButton({
      guild,
      customId: `nb_gw_${kind}:${giveawayId}`,
      user: { id: id(n) },
      deferReply: async () => null,
      editReply: async (body: any) => void replies.push(typeof body === 'string' ? { content: body } : body),
    } as any);
    return replies[0];
  };
  const client: any = { guilds: { cache: new Map([[G, guild]]) } };
  return { guild, channel, members, dms, join, press, client, state };
}
const winners = () => db.giveaways[0].winnerIds as string[];

beforeEach(() => {
  Object.assign(db, { giveaways: [], entries: [], number: 0, xp: 0 });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('the draw', () => {
  it('gives everyone the same chance, and three chances count three times', () => {
    const people = [
      { userId: 'a', chances: 1 },
      { userId: 'b', chances: 1 },
      { userId: 'c', chances: 3 },
    ];
    const first: Record<string, number> = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 20_000; i++) first[drawOrder(people)[0]!]!++;
    expect(first.a! / 20_000).toBeCloseTo(0.2, 1);
    expect(first.b! / 20_000).toBeCloseTo(0.2, 1);
    expect(first.c! / 20_000).toBeCloseTo(0.6, 1);
    expect(drawOrder(people).sort()).toEqual(['a', 'b', 'c']);
    expect(drawOrder([])).toEqual([]);
  });
});

describe('entering', () => {
  it('counts once, also when pressed twice at once, and can be undone', async () => {
    const s = setup();
    s.join(1);
    await startGiveaway(s.guild, db.cfg, '9', input());
    const texts = (await Promise.all([s.press(1), s.press(1)])).map((r) => r.content).sort();
    expect(texts).toEqual(['You already entered. Do you want to leave?', 'You are in. Good luck!']);
    expect(db.entries).toHaveLength(1);
    expect((await s.press(1)).components).toHaveLength(1);
    expect((await s.press(1, 'g1', 'leave')).content).toBe('You left the giveaway.');
    expect((await s.press(1, 'g1', 'leave')).content).toBe('You are not in this giveaway.');
    expect(db.entries).toEqual([]);
  });

  it('says exactly what is missing', async () => {
    const s = setup();
    const m = s.join(1, { user: { id: id(1), createdTimestamp: Date.now() - DAY } });
    const requirements = { roleIds: [VIP], minLevel: 2, minAccountDays: 7 };
    await startGiveaway(s.guild, db.cfg, '9', input({ requirements }));
    expect((await s.press(1)).content.split('\n')).toEqual([
      'You cannot enter yet. You need:',
      `• One of these roles: <@&${VIP}>`,
      '• Level 2 or higher',
      '• An account that is at least 7 days old',
    ]);
    m.roles.cache.set(VIP, {});
    m.user.createdTimestamp = Date.now() - 8 * DAY;
    db.xp = 255;
    expect((await s.press(1)).content).toMatch(/^You are in/);
  });

  it('gives extra entries for bonus roles', async () => {
    const s = setup();
    s.join(1, { roles: { cache: new Map([[VIP, {}]]) } });
    await startGiveaway(s.guild, db.cfg, '9', input({ bonusEntries: [{ roleId: VIP, entries: 4 }] }));
    expect((await s.press(1)).content).toBe('You are in, with 5 entries. Good luck!');
    expect(db.entries[0].chances).toBe(5);
  });

  it('is closed when the time is up, even before the winners are drawn, and for made-up buttons', async () => {
    const s = setup();
    s.join(1);
    await startGiveaway(s.guild, db.cfg, '9', input());
    db.giveaways[0].endsAt = new Date(Date.now() - 1);
    expect((await s.press(1)).content).toBe('This giveaway is over.');
    expect((await s.press(1, 'nope')).content).toBe('This giveaway is over.');
  });

  it('shows the number of entries on the button, not on every press', async () => {
    const s = setup();
    await startGiveaway(s.guild, db.cfg, '9', input());
    for (let n = 1; n <= 5; n++) {
      s.join(n);
      await s.press(n);
    }
    expect(s.channel.edits).toEqual([]);
    const now = Date.now() + 1e6;
    await refreshEntryCounts(s.client, now);
    await refreshEntryCounts(s.client, now + 60_000);
    expect(s.channel.edits).toHaveLength(1);
    expect(s.channel.edits[0].components[0].toJSON().components[0].label).toBe('Enter (5)');
  });
});

describe('ending', () => {
  const run = async (people: number, over: any = {}) => {
    const s = setup();
    await startGiveaway(s.guild, db.cfg, '9', input(over));
    for (let n = 1; n <= people; n++) {
      s.join(n);
      await s.press(n);
    }
    return s;
  };

  it('draws winners who are still here, tells them, and closes the button', async () => {
    const s = await run(10, { winnerCount: 3 });
    for (let n = 1; n <= 7; n++) s.members.delete(id(n));
    await endGiveaway(s.guild, 'g1' as any);
    expect([...winners()].sort()).toEqual([id(8), id(9), id(10)]);
    const last = s.channel.sent.at(-1);
    expect(last.content).toContain('You won **Nitro**');
    expect(last.allowedMentions.users).toHaveLength(3);
    expect(s.dms).toHaveLength(3);
    expect(s.channel.edits.at(-1).components).toEqual([]);
    expect(db.giveaways[0]).toMatchObject({ status: 'ended', entryCount: 10 });
    expect(db.entries[0].deleteAt).toBeInstanceOf(Date);
  });

  it('waits when Discord does not answer, instead of saying nobody won', async () => {
    const s = await run(3);
    db.giveaways[0].endsAt = new Date(Date.now() - 1);
    s.state.discordIsDown = true;
    await endDueGiveaways(s.client);
    expect(db.giveaways[0]).toMatchObject({ status: 'running', drawingAt: null });
    expect(s.channel.sent).toHaveLength(1);
    s.state.discordIsDown = false;
    await endDueGiveaways(s.client);
    expect(winners()).toHaveLength(1);
  });

  it('happens once, and picks up a draw that a restart cut off', async () => {
    const s = await run(3);
    await Promise.all([endGiveaway(s.guild, 'g1' as any), endGiveaway(s.guild, 'g1' as any)]);
    expect(s.channel.sent).toHaveLength(2);
    expect(await endGiveaway(s.guild, 'g1' as any)).toBeNull();
    Object.assign(db.giveaways[0], { status: 'running', drawingAt: new Date() });
    expect(await endGiveaway(s.guild, 'g1' as any)).toBeNull();
    db.giveaways[0].drawingAt = new Date(Date.now() - 6 * 60_000);
    expect(await endGiveaway(s.guild, 'g1' as any)).not.toBeNull();
  });

  it('says so when nobody entered', async () => {
    const s = await run(0);
    await endGiveaway(s.guild, 'g1' as any);
    expect(s.channel.sent.at(-1).content).toBe('The giveaway for **Nitro** is over, but nobody won.');
  });

  it('can be cancelled, without winners', async () => {
    const s = await run(3);
    expect(await cancelGiveaway(s.guild, db.cfg, 'g1' as any)).toBe(true);
    expect(await cancelGiveaway(s.guild, db.cfg, 'g1' as any)).toBe(false);
    expect(await endGiveaway(s.guild, 'g1' as any)).toBeNull();
    expect(db.entries).toEqual([]);
    expect(s.channel.sent).toHaveLength(1);
  });
});

describe('rerolling', () => {
  const ended = async (people: number, winnerCount: number) => {
    const s = setup();
    await startGiveaway(s.guild, db.cfg, '9', input({ winnerCount }));
    for (let n = 1; n <= people; n++) {
      s.join(n);
      await s.press(n);
    }
    await endGiveaway(s.guild, 'g1' as any);
    return s;
  };
  const current = () => structuredClone(db.giveaways[0]);

  it('replaces one winner and never brings a former winner back', async () => {
    const s = await ended(4, 2);
    const [out, stays] = winners() as [string, string];
    const seen = new Set(winners());
    for (let i = 0; i < 2; i++) {
      const target = i === 0 ? out : winners().find((w) => w !== stays)!;
      const result: any = await rerollGiveaway(s.guild, db.cfg, current(), target);
      expect(seen.has(result.winners[0])).toBe(false);
      seen.add(result.winners[0]);
      expect(winners()).toContain(stays);
      expect(winners()).toHaveLength(2);
    }
    expect(await rerollGiveaway(s.guild, db.cfg, current(), stays)).toEqual({ ok: false, error: 'nobody' });
    expect(winners()).toContain(stays);
  });

  it('refuses running giveaways, people who did not win, and two rerolls of the same winner at once', async () => {
    const s = await ended(6, 1);
    expect(await rerollGiveaway(s.guild, db.cfg, current(), id(99))).toEqual({ ok: false, error: 'not_a_winner' });
    const before = current();
    const results = await Promise.all([1, 2].map(() => rerollGiveaway(s.guild, db.cfg, before, null)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await rerollGiveaway(s.guild, db.cfg, { ...before, status: 'running' }, null)).toMatchObject({ ok: false });
  });
});

describe('starting', () => {
  it('leaves nothing behind when Discord refuses, and limits how many run', async () => {
    const s = setup();
    s.channel.send.mockRejectedValueOnce(new Error('Missing Permissions'));
    expect(await startGiveaway(s.guild, db.cfg, '9', input())).toEqual({ error: 'refused' });
    expect(db.giveaways).toEqual([]);
    for (let i = 0; i < 25; i++) await startGiveaway(s.guild, db.cfg, '9', input());
    expect(await startGiveaway(s.guild, db.cfg, '9', input())).toEqual({ error: 'too_many' });
  });

  it('pings only the role that was picked', async () => {
    const s = setup();
    await startGiveaway(s.guild, db.cfg, '9', input({ prize: '@everyone', pingRoleId: VIP }));
    expect(s.channel.sent[0]).toMatchObject({ content: `<@&${VIP}>`, allowedMentions: { roles: [VIP] } });
    await startGiveaway(s.guild, db.cfg, '9', input({ prize: '@everyone' }));
    expect(s.channel.sent[1].allowedMentions).toEqual({ roles: [] });
  });
});

describe('/giveaway', () => {
  const run = async (s: ReturnType<typeof setup>, member: any, text: string) => {
    const replies: any[] = [];
    await executeEventCommand({
      commandName: 'giveaway',
      guild: s.guild,
      member,
      authorId: member.id,
      channelId: CH,
      config: db.cfg,
      args: text.split(' ').filter(Boolean),
      reply: async (r: any) => void replies.push(typeof r === 'string' ? { content: r } : r),
    } as any);
    return replies[0].content ?? replies[0].embed.toJSON().description;
  };

  it('is for moderators and the roles staff picked', async () => {
    const s = setup();
    expect(await run(s, s.join(1), 'start 1d 1 Nitro')).toBe('Only staff can run giveaways.');
    const manager = s.join(2, { roles: { cache: { has: (r: string) => r === '300000000000000009' } } });
    expect(await run(s, manager, 'start 1d 1 Nitro')).toBe(`Giveaway #1 started in <#${CH}>.`);
    const mod = s.join(3, { permissions: { has: (b: bigint) => new PermissionsBitField(P.BanMembers).has(b) } });
    expect(await run(s, mod, 'list')).toContain('**#1** Nitro');
    await s.press(1);
    expect(await run(s, mod, 'end 1')).toBe('The giveaway has ended.');
    expect(await run(s, mod, 'end 1')).toBe('This giveaway is already over.');
    expect(await run(s, mod, 'reroll #1')).toBe('There is nobody left to draw.');
    expect(await run(s, mod, 'end 77')).toBe('There is no giveaway with this number.');
    expect(await run(s, mod, 'whatever')).toMatch(/^Usage/);
    db.cfg.enabledPlugins.giveaways = false;
    expect(await run(s, mod, 'list')).toBe('Giveaways are off in this server.');
  });

  it('tells the time from the prize', () => {
    const parse = (text: string, given?: string) => parseGiveawayStart(text, CH, given);
    expect(parse('1d 1 month of Nitro')).toMatchObject({ durationMs: DAY, winnerCount: 1, prize: 'month of Nitro' });
    expect(parse('1d 6h 2 Nitro')).toMatchObject({ durationMs: 1.25 * DAY, winnerCount: 2, prize: 'Nitro' });
    expect(parse('3 أيام 2 نيترو')).toMatchObject({ durationMs: 3 * DAY, winnerCount: 2, prize: 'نيترو' });
    expect(parse(`2h 1 <#${VIP}> <@&${VIP}> A game`)).toMatchObject({
      channelId: VIP,
      pingRoleId: VIP,
      prize: 'A game',
    });
    expect(parse('3 weeks of VIP', '1d')).toMatchObject({ durationMs: DAY, winnerCount: 3, prize: 'weeks of VIP' });
    for (const bad of ['', '1d', 'Nitro', '1d Nitro', '1d 0 Nitro', '1d 21 Nitro', '10s 1 Nitro', '90d 1 Nitro']) {
      expect(parse(bad)).toBeNull();
    }
  });
});

describe('/poll', () => {
  it('reads the question, answers, emojis, and the time', () => {
    expect(parsePoll('3d Pizza or burger? | 🍕 Pizza | 🍔 Burger')).toEqual({
      question: { text: 'Pizza or burger?' },
      answers: [
        { text: 'Pizza', emoji: '🍕' },
        { text: 'Burger', emoji: '🍔' },
      ],
      duration: 72,
      allowMultiselect: false,
    });
    expect(parsePoll('Yes? | 👍 | <:no:123456789012345678> No')!.answers).toEqual([
      { text: '👍' },
      { text: 'No', emoji: '<:no:123456789012345678>' },
    ]);
    expect(parsePoll('90m Now? | a | b')!.duration).toBe(2);
  });

  it('never reads the time from the question of a slash command', () => {
    expect(parsePoll('5 days off? | Yes | No', true, null)).toMatchObject({
      question: { text: '5 days off?' },
      duration: 24,
      allowMultiselect: true,
    });
    expect(parsePoll('5 days off? | Yes | No', false, '2d')!.duration).toBe(48);
  });

  it('refuses what Discord would refuse', () => {
    const many = Array.from({ length: 11 }, (_, i) => `a${i}`).join('|');
    for (const bad of [
      '',
      'Only a question',
      'One | answer',
      `Q | ${many}`,
      `Q | ${'x'.repeat(56)} | b`,
      '| a | b',
      '90d Q | a | b',
      '10m Q | a | b',
    ]) {
      expect(parsePoll(bad)).toBeNull();
    }
  });
});
