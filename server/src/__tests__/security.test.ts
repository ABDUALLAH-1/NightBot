/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord objects */
import { AuditLogEvent } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  cfg: {} as any,
  quarantined: [] as any[],
  result: null as any,
  punished: [] as any[],
  saved: [] as any[],
}));
vi.mock('../services/guildConfigCache.js', () => ({
  getGuildConfig: async () => state.cfg,
  updateGuildConfig: async (_id: string, u: any) => void state.saved.push(u.$set),
}));
vi.mock('../services/quarantineService.js', () => ({
  quarantineMember: async (q: any) => {
    state.quarantined.push(q);
    return state.result ?? { ok: true, caseNumber: 7, held: true, stuckRoles: [] };
  },
}));
vi.mock('../services/punishmentService.js', () => ({
  applyAutomaticPunishment: async (p: any) => {
    state.punished.push(p);
    return state.result?.punished ?? true;
  },
}));

const { RaidGuard } = await import('../bot/plugins/raidGuard.js');
const { countDestructiveAction, watchAuditLog } = await import('../bot/plugins/antiNuke.js');
const { handleRaidJoin, closeFinishedRaids, wasRemovedByRaid } = await import('../bot/plugins/raid.js');
const { handleHoneypotMessage } = await import('../bot/plugins/honeypot.js');

const OWNER = '900000000000000000';
let nextGuild = 100000000000000000n;

function setup(over: { antiNuke?: object; raid?: object; honeypot?: object; plugin?: boolean } = {}) {
  const id = String(nextGuild++);
  const posts: any[] = [];
  const ownerDms: string[] = [];
  state.cfg = {
    core: { language: 'en' },
    enabledPlugins: { security: over.plugin ?? true },
    moderation: { moderatorRoles: ['mod'] },
    security: {
      logChannelId: 'log',
      alertRoles: ['555555555555555555'],
      raid: { enabled: true, joins: 3, windowSec: 10, quietMinutes: 10, ...over.raid },
      honeypot: { enabled: true, channelId: 'trap', ...over.honeypot },
    },
    antiNuke: { enabled: true, limit: 3, trustedLimit: 6, windowSec: 60, trustedUsers: ['777'], ...over.antiNuke },
  };
  const members = new Map<string, any>();
  const guild: any = {
    id,
    name: 'Town',
    ownerId: OWNER,
    client: {
      user: { id: '888' },
      users: { fetch: async () => ({ send: async (m: any) => void ownerDms.push(m.embeds[0].data.description) }) },
      guilds: { cache: new Map() },
    },
    members: { cache: members, fetch: async (u: string) => members.get(u) ?? null },
    channels: {
      fetch: async (c: string) =>
        c === 'log'
          ? {
              isTextBased: () => true,
              isDMBased: () => false,
              send: async (m: any) => {
                const post = { ...m, text: `${m.embeds[0].data.title}\n${m.embeds[0].data.description}` };
                posts.push(post);
                return { edit: async (e: any) => (post.edited = e.embeds[0].data.description) };
              },
            }
          : null,
    },
  };
  guild.client.guilds.cache.set(id, guild);
  const member = (userId: string, o: any = {}) => {
    const m = {
      id: userId,
      guild,
      user: { id: userId, bot: false, username: `u${userId}` },
      permissions: { has: () => false },
      roles: { cache: new Map() },
      kick: vi.fn(async () => null),
      ...o,
    };
    members.set(userId, m);
    return m;
  };
  return { guild, posts, ownerDms, member };
}

beforeEach(() => {
  vi.useRealTimers();
  state.quarantined = [];
  state.punished = [];
  state.result = null;
});

describe('anti-nuke', () => {
  const act = async (s: any, user: string, times: number, kind: any = 'channel') => {
    for (let i = 0; i < times; i++) await countDestructiveAction(s.guild, user, kind);
  };

  it('stops someone at the limit, once, and tells the owner and the staff', async () => {
    const s = setup();
    s.member('1');
    await act(s, '1', 2);
    expect(state.quarantined).toHaveLength(0);
    await act(s, '1', 1, 'ban');
    await act(s, '1', 6);
    expect(state.quarantined).toHaveLength(1);
    expect(state.quarantined[0]).toMatchObject({ source: 'antinuke', moderatorId: '888' });
    expect(s.ownerDms).toHaveLength(1);
    expect(s.ownerDms[0]).toContain('Channels deleted: 2');
    expect(s.ownerDms[0]).toContain('Bans: 1');
    expect(s.posts[0].content).toBe('<@&555555555555555555>');
  });

  it('gives Trusted Staff more room but no free pass', async () => {
    const s = setup();
    s.member('777');
    await act(s, '777', 5);
    expect(state.quarantined).toHaveLength(0);
    await act(s, '777', 1);
    expect(state.quarantined).toHaveLength(1);
  });

  it('never counts the owner, NightBot itself, or a server that has it off', async () => {
    const s = setup();
    await act(s, OWNER, 20);
    await act(s, '888', 20);
    setup({ antiNuke: { enabled: false } });
    await act(s, '1', 20);
    setup({ plugin: false });
    await act(s, '1', 20);
    expect(state.quarantined).toHaveLength(0);
  });

  it('forgets actions outside the window', async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const s = setup();
    s.member('2');
    await act(s, '2', 2);
    vi.setSystemTime(1_000_000 + 61_000);
    await act(s, '2', 2);
    expect(state.quarantined).toHaveLength(0);
  });

  it('kicks a bot, and says so loudly when it cannot stop someone', async () => {
    const s = setup();
    const bot = s.member('3', { user: { bot: true } });
    await act(s, '3', 3);
    expect(bot.kick).toHaveBeenCalled();
    expect(state.quarantined).toHaveLength(0);

    s.member('4');
    state.result = { ok: true, caseNumber: 8, held: false, stuckRoles: ['Boss'] };
    await act(s, '4', 3);
    expect(s.ownerDms.at(-1)).toContain('could not stop them');
  });

  it('reads the audit log, and counts a prune by how many it removed', async () => {
    const s = setup();
    s.member('5');
    const entry = (action: AuditLogEvent, extra: any = null) => ({ action, executorId: '5', extra }) as any;
    await watchAuditLog(entry(AuditLogEvent.ChannelCreate), s.guild);
    await watchAuditLog(entry(AuditLogEvent.WebhookCreate), s.guild);
    await watchAuditLog({ action: AuditLogEvent.RoleDelete, executorId: null } as any, s.guild);
    expect(state.quarantined).toHaveLength(0);
    await watchAuditLog(entry(AuditLogEvent.MemberPrune, { removed: 40 }), s.guild);
    expect(state.quarantined).toHaveLength(1);
  });
});

describe('noticing a Raid', () => {
  const rules = { enabled: true, joins: 3, windowSec: 10, quietMinutes: 10 };
  const MIN = 60_000;

  it('removes the whole wave, then everyone who follows', () => {
    const g = new RaidGuard();
    expect(g.join('g', 'a', rules, 0).remove).toEqual([]);
    expect(g.join('g', 'b', rules, 1000).remove).toEqual([]);
    expect(g.join('g', 'c', rules, 2000)).toMatchObject({ remove: ['a', 'b', 'c'], started: true });
    expect(g.join('g', 'd', rules, 60_000)).toMatchObject({ remove: ['d'], started: false });
    expect(g.join('other', 'e', rules, 60_000).remove).toEqual([]);
  });

  it('ends after the last wave, even when people keep joining at a normal pace', () => {
    const g = new RaidGuard();
    for (const [i, id] of ['a', 'b', 'c'].entries()) g.join('g', id, rules, i);
    for (let m = 1; m < 10; m++) expect(g.join('g', `n${m}`, rules, m * MIN).remove).toHaveLength(1);
    expect(g.finished(9 * MIN)).toEqual([]);
    expect(g.join('g', 'late', rules, 10 * MIN + 5).remove).toEqual([]);
    expect(g.finished(10 * MIN + 10)).toHaveLength(1);
    expect(g.finished(10 * MIN + 20)).toEqual([]);
  });

  it('a second Raid does not swallow the summary of the first', () => {
    const g = new RaidGuard();
    for (const id of ['a', 'b', 'c']) g.join('g', id, rules, 0);
    for (const id of ['d', 'e', 'f']) g.join('g', id, rules, 11 * MIN);
    expect(g.finished(11 * MIN)).toHaveLength(1);
    expect(g.finished(22 * MIN)).toHaveLength(1);
  });

  it('a normal busy server is never a Raid', () => {
    const g = new RaidGuard();
    for (let i = 0; i < 100; i++) expect(g.join('g', `u${i}`, rules, i * 5_000).raid).toBeNull();
  });
});

describe('Raid protection', () => {
  it('kicks the wave but not bots, alerts once, and ends with one summary', async () => {
    const s = setup();
    const joined = ['10', '11', '12', '13'].map((id) => s.member(id));
    expect(await handleRaidJoin(joined[0], state.cfg)).toBe(false);
    expect(await handleRaidJoin(s.member('bot', { user: { bot: true } }), state.cfg)).toBe(false);
    expect(await handleRaidJoin(joined[1], state.cfg)).toBe(false);
    expect(await handleRaidJoin(joined[2], state.cfg)).toBe(true);
    joined[3].kick = vi.fn(async () => Promise.reject(new Error('no')));
    expect(await handleRaidJoin(joined[3], state.cfg)).toBe(true);
    for (const m of joined.slice(0, 3)) expect(m.kick).toHaveBeenCalledTimes(1);
    expect(wasRemovedByRaid(s.guild.id, '10')).toBe(true);
    expect(wasRemovedByRaid(s.guild.id, '13')).toBe(false);
    expect(s.posts).toHaveLength(1);

    await closeFinishedRaids(s.guild.client, Date.now() + 11 * 60_000);
    expect(s.posts).toHaveLength(1);
    expect(s.posts[0].edited).toContain('**Removed accounts:** 3');
    expect(s.posts[0].edited).toContain('**Could not be removed:** 1');
  });

  it('does nothing when it is off', async () => {
    const s = setup({ raid: { enabled: false } });
    for (const id of ['1', '2', '3', '4']) expect(await handleRaidJoin(s.member(id), state.cfg)).toBe(false);
  });
});

describe('Honeypot Channel', () => {
  const write = async (s: any, o: any = {}) => {
    const order: string[] = [];
    const member = o.member ?? s.member('20');
    const message: any = {
      guild: s.guild,
      member,
      channel: { id: o.channel ?? 'trap' },
      content: 'free nitro',
      author: { id: member.id, bot: Boolean(o.bot), username: 'x', send: async () => void order.push('dm') },
      delete: vi.fn(async () => null),
    };
    const caught = await handleHoneypotMessage(message, state.cfg);
    return { caught, order, message };
  };

  it('tells the account why, softbans it, and logs it', async () => {
    const s = setup();
    const { caught, order } = await write(s);
    expect(caught).toBe(true);
    expect(order).toEqual(['dm']);
    expect(state.punished[0]).toMatchObject({ action: 'softban', targetId: '20' });
    expect(s.posts[0].text).toContain('free nitro');
    expect(s.posts[0].content).toBeUndefined();
  });

  it('leaves staff, bots and other channels alone', async () => {
    const s = setup();
    const mod = s.member('21', { roles: { cache: new Map([['mod', {}]]) } });
    expect((await write(s, { member: mod })).caught).toBe(false);
    expect((await write(s, { bot: true })).caught).toBe(false);
    expect((await write(s, { channel: 'chat' })).caught).toBe(false);
    setup({ honeypot: { enabled: false } });
    expect((await write(s)).caught).toBe(false);
    expect(state.punished).toEqual([]);
  });

  it('switches itself off when it removes too many people: it is probably the wrong channel', async () => {
    const s = setup();
    state.saved = [];
    for (let i = 0; i < 10; i++) await write(s, { member: s.member(`5${i}`) });
    expect(state.punished).toHaveLength(10);
    expect(state.saved).toEqual([{ 'security.honeypot.enabled': false }]);
    expect(s.ownerDms).toHaveLength(1);
    expect(s.ownerDms[0]).toContain('<#trap>');
  });

  it('removes at least the message and calls staff when it cannot remove the account', async () => {
    const s = setup();
    state.result = { punished: false };
    const { message } = await write(s);
    expect(message.delete).toHaveBeenCalled();
    expect(s.posts[0].content).toBe('<@&555555555555555555>');
  });
});
