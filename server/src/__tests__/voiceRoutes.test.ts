/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import cookie from '@fastify/cookie';
import { PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const GUILD = '111111111111111111';
const USER = '222222222222222222';
const CHANNEL = '333333333333333333';
const state = vi.hoisted(() => ({ cfg: {} as any, updates: [] as any[], open: [] as any[], refuse: false }));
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
vi.mock('../db/models/Voice.js', () => ({
  TempVoiceModel: { find: () => ({ sort: () => ({ lean: async () => state.open }) }) },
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

const { registerVoiceRoutes } = await import('../api/routes/voice.js');
const { registerPluginRoutes } = await import('../api/routes/plugins.js');
const { defaultSections } = await import('../db/models/GuildConfig.js');

let app: ReturnType<typeof Fastify>;
let memberBits = 0n;
let made: any[] = [];

beforeEach(async () => {
  Object.assign(state, { updates: [], open: [], refuse: false });
  made = [];
  memberBits = P.Administrator;
  state.cfg = structuredClone(defaultSections());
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
    client: { user: { id: '8' } },
    roles: { cache: new Map() },
    channels: {
      cache: new Map([[CHANNEL, { id: CHANNEL, name: 'Sara', isVoiceBased: () => true, members: { size: 2 } }]]),
      create: async (o: any) => {
        if (state.refuse) throw new Error('Missing Permissions');
        made.push(o);
        return { id: CHANNEL };
      },
    },
    members: {
      me: { permissions: new PermissionsBitField([P.ManageChannels, P.ViewChannel, P.Connect, P.SendMessages]) },
      cache: new Map([[USER, member]]),
      fetch: async () => member,
    },
  };
  app = Fastify();
  await app.register(cookie);
  const client: any = { guilds: { cache: new Map([[GUILD, guild]]) }, user: { id: '8' } };
  await registerVoiceRoutes(app, client);
  await registerPluginRoutes(app, client);
});
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: any) =>
  app.inject({ method, url: `/api/v1/guilds/${GUILD}${url}`, cookies: { nb_session: 's' }, payload });

describe('the Voice page', () => {
  it('shows what is open and what NightBot is missing', async () => {
    state.open = [
      { channelId: CHANNEL, ownerId: USER, locked: true, hidden: false },
      { channelId: 'gone', ownerId: USER },
    ];
    expect((await call('GET', '/voice')).json()).toEqual({
      missingPermissions: ['Manage Roles', 'Move Members', 'Embed Links'],
      open: [{ id: CHANNEL, name: 'Sara', owner: 'Sara', people: 2, locked: true, hidden: false }],
    });
  });

  it('makes channels: counters cannot be joined', async () => {
    expect((await call('POST', '/voice/channels', { kind: 'creator' })).json()).toEqual({ id: CHANNEL });
    await call('POST', '/voice/channels', { kind: 'counter' });
    expect(made[0].permissionOverwrites).toBeUndefined();
    expect(made[1].permissionOverwrites[0]).toMatchObject({ id: GUILD, deny: [P.Connect] });
    expect((await call('POST', '/voice/channels', { kind: 'text' })).statusCode).toBe(400);
    state.refuse = true;
    expect((await call('POST', '/voice/channels', { kind: 'creator' })).json().error).toBe('CANNOT_CREATE');
  });

  it('is closed to members without access', async () => {
    memberBits = 0n;
    expect((await call('GET', '/voice')).statusCode).toBe(403);
    expect((await call('POST', '/voice/channels', { kind: 'creator' })).statusCode).toBe(403);
  });

  it('saves only settings that make sense', async () => {
    const creator = { id: 'a', channelId: CHANNEL, categoryId: null, nameTemplate: '{user.nick}', userLimit: 0 };
    const counter = { id: 'b', channelId: CHANNEL, kind: 'members', template: 'Members: {count}' };
    expect((await call('PATCH', '/config/voice', { creators: [creator], counters: [counter] })).statusCode).toBe(200);
    for (const bad of [
      { creators: [{ ...creator, nameTemplate: ' ' }] },
      { creators: [{ ...creator, userLimit: 100 }] },
      { creators: Array.from({ length: 6 }, () => creator) },
      { counters: [{ ...counter, template: 'Members' }] },
      { counters: [{ ...counter, kind: 'secrets' }] },
    ]) {
      expect((await call('PATCH', '/config/voice', bad)).statusCode).toBe(400);
    }
    expect(state.updates).toHaveLength(1);
  });
});
