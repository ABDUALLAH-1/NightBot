/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import cookie from '@fastify/cookie';
import { PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const GUILD = '111111111111111111';
const USER = '222222222222222222';
const CHANNEL = '333333333333333333';
const state = vi.hoisted(() => ({ cfg: {} as any, updates: [] as any[], found: null as any, ready: true }));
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
vi.mock('../services/usageLogService.js', () => ({ recordUsageLog: async () => undefined, getUsageLogs: vi.fn() }));
vi.mock('../services/guildConfigCache.js', () => ({
  getGuildConfig: async () => state.cfg,
  updateGuildConfig: async (_id: string, u: any) => {
    state.updates.push(u.$set);
    return { ...state.cfg, ...u.$set };
  },
}));
vi.mock('../services/quarantineService.js', () => ({ isQuarantined: async () => false }));
vi.mock('../services/social/alerts.js', () => ({ platformReady: () => state.ready, hasFailed: () => true }));
vi.mock('../services/social/youtube.js', () => ({
  findChannel: async () => {
    if (state.found instanceof Error) throw state.found;
    return state.found;
  },
}));

const { registerSocialRoutes } = await import('../api/routes/social.js');
const { registerPluginRoutes } = await import('../api/routes/plugins.js');
const { defaultSections } = await import('../db/models/GuildConfig.js');

let app: ReturnType<typeof Fastify>;
let memberBits = 0n;
const sent: any[] = [];
const account = {
  id: 'a',
  platform: 'youtube',
  accountId: 'UC1234567890123456789012',
  name: 'Sara',
  url: 'https://www.youtube.com/channel/UC1234567890123456789012',
  channelId: CHANNEL,
  pingRoleId: '444444444444444444',
  message: { mode: 'text', content: '{creator}: {title}' },
};

beforeEach(async () => {
  Object.assign(state, { updates: [], found: null, ready: true });
  sent.length = 0;
  memberBits = P.Administrator;
  state.cfg = structuredClone(defaultSections());
  state.cfg.socialAlerts.accounts = [account];
  const member = {
    id: USER,
    user: { username: 'tester' },
    permissions: { has: (bit: bigint) => new PermissionsBitField(memberBits).has(bit) },
    roles: { cache: new Map(), highest: { position: 1 } },
  };
  const guild: any = {
    id: GUILD,
    name: 'Town',
    ownerId: '9',
    roles: { cache: new Map() },
    channels: {
      fetch: async (id: string) =>
        id === CHANNEL
          ? { isTextBased: () => true, isDMBased: () => false, send: async (b: any) => void sent.push(b) }
          : null,
    },
    members: { cache: new Map([[USER, member]]), fetch: async () => member },
  };
  app = Fastify();
  await app.register(cookie);
  const client: any = { guilds: { cache: new Map([[GUILD, guild]]) }, user: { id: '8' } };
  await registerSocialRoutes(app, client);
  await registerPluginRoutes(app, client);
});
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: any) =>
  app.inject({ method, url: `/api/v1/guilds/${GUILD}${url}`, cookies: { nb_session: 's' }, payload });

describe('the Social Alerts page', () => {
  it('shows which services work and which accounts do not answer', async () => {
    expect((await call('GET', '/social-alerts')).json()).toEqual({
      available: { youtube: true, twitch: true, kick: true },
      failing: ['a'],
    });
  });

  it('finds an account, and says why it could not', async () => {
    const find = () => call('POST', '/social-alerts/find', { platform: 'youtube', input: '@sara' });
    expect((await find()).json().error).toBe('NOT_FOUND');
    state.found = { accountId: account.accountId, name: 'Sara', url: account.url };
    expect((await find()).json().account.name).toBe('Sara');
    state.found = new Error('503');
    expect((await find()).json().error).toBe('SERVICE_DOWN');
    state.ready = false;
    expect((await find()).json().error).toBe('NOT_SET_UP');
    expect((await call('POST', '/social-alerts/find', { platform: 'tiktok', input: 'x' })).statusCode).toBe(400);
  });

  it('sends a test that pings nobody, only into this server', async () => {
    expect((await call('POST', '/social-alerts/test', account)).statusCode).toBe(200);
    expect(sent[0]).toMatchObject({ content: 'Sara: This is a test alert', allowedMentions: { parse: [], roles: [] } });
    const elsewhere = { ...account, channelId: '999999999999999999' };
    expect((await call('POST', '/social-alerts/test', elsewhere)).json().error).toBe('INVALID_CHANNEL');
  });

  it('is closed to members without access', async () => {
    memberBits = 0n;
    expect((await call('GET', '/social-alerts')).statusCode).toBe(403);
    expect((await call('POST', '/social-alerts/test', account)).statusCode).toBe(403);
    expect(sent).toEqual([]);
  });

  it('saves only accounts that make sense', async () => {
    expect((await call('PATCH', '/config/socialAlerts', { accounts: [account] })).statusCode).toBe(200);
    for (const bad of [
      { accounts: [{ ...account, accountId: '../x' }] },
      { accounts: [{ ...account, platform: 'twitch' }] },
      { accounts: Array.from({ length: 11 }, () => account) },
      { accounts: [{ ...account, extra: 1 }] },
    ]) {
      expect((await call('PATCH', '/config/socialAlerts', bad)).statusCode).toBe(400);
    }
    expect(state.updates).toHaveLength(1);
  });
});
