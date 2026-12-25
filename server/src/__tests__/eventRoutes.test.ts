/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import cookie from '@fastify/cookie';
import { PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const GUILD = '111111111111111111';
const USER = '222222222222222222';
const CHANNEL = '333333333333333333';

const state = vi.hoisted(() => ({
  cfg: {} as any,
  updates: [] as any[],
  calls: [] as any[],
  answer: {} as any,
  filter: null as any,
}));
vi.mock('../db/models/System.js', async (orig) => ({
  ...(await orig<object>()),
  UserSessionModel: {
    findById: () => ({
      lean: async () => ({
        _id: 's',
        userId: '222222222222222222',
        username: 'tester',
        accessToken: 't',
        expiresAt: new Date(Date.now() + 3_600_000),
      }),
    }),
  },
}));
const giveaway = vi.hoisted(() => ({
  _id: 'g1',
  number: 3,
  prize: 'Nitro',
  channelId: '333333333333333333',
  messageId: 'm',
  winnerCount: 1,
  entryCount: 5,
  status: 'ended',
  winnerIds: ['222222222222222222', '9'],
}));
vi.mock('../db/models/Events.js', () => ({
  GiveawayModel: {
    find: (f: any) => {
      state.filter = f;
      const chain: any = { sort: () => chain, skip: () => chain, limit: () => chain, lean: async () => [giveaway] };
      return chain;
    },
  },
}));
vi.mock('../services/usageLogService.js', () => ({ recordUsageLog: async () => undefined, getUsageLogs: vi.fn() }));
vi.mock('../services/guildConfigCache.js', () => ({
  getGuildConfig: async () => state.cfg,
  updateGuildConfig: async (_id: string, u: any) => {
    state.updates.push(u.$set);
    return { ...state.cfg, ...u.$set };
  },
}));
vi.mock('../services/quarantineService.js', () => ({ isQuarantined: async () => false }));
vi.mock('../services/giveawayService.js', () => ({
  startGiveaway: async (...args: any[]) => (state.calls.push(['start', args[3]]), state.answer.start ?? { giveaway }),
  findGiveaway: async (_g: string, n: number) => (n === 3 ? giveaway : null),
  endGiveaway: async () => state.answer.end ?? null,
  rerollGiveaway: async (...args: any[]) => (state.calls.push(['reroll', args[3]]), state.answer.reroll),
  cancelGiveaway: async () => state.answer.cancel ?? false,
}));
vi.mock('../services/birthdayService.js', () => ({
  nextBirthdays: async () => [{ userId: USER, day: 25, month: 12 }],
}));
vi.mock('../services/inviteTracker.js', () => ({ topInviters: async () => [{ inviterId: USER, count: 7 }] }));

const { registerEventRoutes } = await import('../api/routes/events.js');
const { registerPluginRoutes } = await import('../api/routes/plugins.js');
const { defaultSections } = await import('../db/models/GuildConfig.js');

let app: ReturnType<typeof Fastify>;
let memberBits = 0n;

beforeEach(async () => {
  Object.assign(state, { updates: [], calls: [], answer: {} });
  memberBits = P.Administrator;
  state.cfg = structuredClone(defaultSections());
  state.cfg.enabledPlugins.giveaways = true;
  const member = {
    id: USER,
    displayName: 'Sara',
    user: { username: 'tester' },
    permissions: { has: (bit: bigint) => new PermissionsBitField(memberBits).has(bit) },
    roles: { cache: new Map(), highest: { position: 1 } },
  };
  const guild: any = {
    id: GUILD,
    ownerId: '9',
    roles: { cache: new Map() },
    channels: { cache: new Map([[CHANNEL, { id: CHANNEL, name: 'general' }]]) },
    members: {
      me: { permissions: new PermissionsBitField([P.SendMessages]) },
      cache: new Map([[USER, member]]),
      fetch: async () => member,
    },
  };
  app = Fastify();
  await app.register(cookie);
  const client: any = { guilds: { cache: new Map([[GUILD, guild]]) }, user: { id: '8' } };
  await registerEventRoutes(app, client);
  await registerPluginRoutes(app, client);
});
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: any) =>
  app.inject({ method, url: `/api/v1/guilds/${GUILD}${url}`, cookies: { nb_session: 's' }, payload });
const input = {
  channelId: CHANNEL,
  prize: 'Nitro',
  description: '',
  winnerCount: 1,
  durationMs: 3_600_000,
  pingRoleId: null,
  requirements: { roleIds: [], minLevel: 0, minAccountDays: 0 },
  bonusEntries: [],
};

describe('the Giveaways page', () => {
  it('lists giveaways with names, and starts new ones', async () => {
    const [first] = (await call('GET', '/giveaways?state=ended')).json().giveaways;
    expect(state.filter.status).toEqual({ $in: ['ended', 'cancelled'] });
    expect(first).toMatchObject({ number: 3, channelName: 'general' });
    expect(first.winners).toEqual([
      { id: USER, name: 'Sara' },
      { id: '9', name: '9' },
    ]);
    expect((await call('POST', '/giveaways', input)).statusCode).toBe(200);
    expect(state.calls[0]).toEqual(['start', input]);
  });

  it('refuses impossible giveaways, and explains problems', async () => {
    for (const bad of [
      { prize: ' ' },
      { winnerCount: 0 },
      { durationMs: 1000 },
      { durationMs: 1e12 },
      { bonusEntries: [{ roleId: CHANNEL, entries: 999 }] },
      { status: 'ended' },
    ]) {
      expect((await call('POST', '/giveaways', { ...input, ...bad })).statusCode).toBe(400);
    }
    expect(state.calls).toEqual([]);
    state.answer.start = { error: 'too_many' };
    expect((await call('POST', '/giveaways', input)).json().error).toBe('TOO_MANY');
    state.cfg.enabledPlugins.giveaways = false;
    expect((await call('POST', '/giveaways', input)).json().error).toBe('PLUGIN_OFF');
  });

  it('ends, rerolls, and cancels', async () => {
    expect((await call('POST', '/giveaways/3/end')).json().error).toBe('ALREADY_OVER');
    state.answer = { end: giveaway, reroll: { ok: true, winners: [] }, cancel: true };
    expect((await call('POST', '/giveaways/3/end')).statusCode).toBe(200);
    expect((await call('POST', '/giveaways/3/reroll', { replace: USER })).statusCode).toBe(200);
    expect((await call('POST', '/giveaways/3/reroll', { replace: 'x' })).statusCode).toBe(200);
    expect(state.calls).toEqual([
      ['reroll', USER],
      ['reroll', null],
    ]);
    state.answer.reroll = { ok: false, error: 'nobody' };
    expect((await call('POST', '/giveaways/3/reroll', {})).json().error).toBe('NOBODY_LEFT');
    expect((await call('DELETE', '/giveaways/3')).statusCode).toBe(200);
    expect((await call('DELETE', '/giveaways/99')).statusCode).toBe(404);
  });
});

describe('Birthdays and Invite Tracker', () => {
  it('show names, and say when NightBot cannot see invites', async () => {
    expect((await call('GET', '/birthdays')).json().next).toEqual([{ userId: USER, name: 'Sara', day: 25, month: 12 }]);
    expect((await call('GET', '/invite-tracker')).json()).toEqual({
      canSeeInvites: false,
      top: [{ userId: USER, name: 'Sara', count: 7 }],
    });
  });

  it('are closed to members without access', async () => {
    memberBits = 0n;
    for (const url of ['/giveaways', '/birthdays', '/invite-tracker']) {
      expect((await call('GET', url)).statusCode).toBe(403);
    }
    expect((await call('POST', '/giveaways', input)).statusCode).toBe(403);
    expect((await call('POST', '/giveaways/3/end')).statusCode).toBe(403);
  });

  it('save only real settings', async () => {
    expect((await call('PATCH', '/config/birthdays', { timeZone: 'Asia/Riyadh', hour: 8 })).statusCode).toBe(200);
    expect((await call('PATCH', '/config/birthdays', { timeZone: 'Moon/Base' })).statusCode).toBe(400);
    expect((await call('PATCH', '/config/birthdays', { hour: 24 })).statusCode).toBe(400);
    expect((await call('PATCH', '/config/birthdays', { birthdaysDoneOn: 'x' })).statusCode).toBe(400);
    expect((await call('PATCH', '/config/inviteTracker', { minAccountDays: 14, logChannelId: null })).statusCode).toBe(
      200
    );
    expect((await call('PATCH', '/config/giveaways', { color: 'red' })).statusCode).toBe(400);
    expect(state.updates).toHaveLength(2);
  });
});
