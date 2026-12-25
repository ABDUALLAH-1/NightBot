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
  tickets: [] as any[],
  filter: null as any,
  skip: 0,
  post: 'posted' as string | Error,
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
vi.mock('../db/models/Tickets.js', () => ({
  TicketModel: {
    find: (filter: any) => {
      state.filter = filter;
      const chain: any = {
        sort: () => chain,
        skip: (n: number) => ((state.skip = n), chain),
        limit: () => chain,
        lean: async () => state.tickets,
      };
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
vi.mock('../bot/plugins/tickets.js', () => ({
  postTicketPanel: async () => {
    if (state.post instanceof Error) throw state.post;
    return state.post;
  },
}));

const { registerTicketRoutes } = await import('../api/routes/tickets.js');
const { registerPluginRoutes } = await import('../api/routes/plugins.js');
const { defaultSections } = await import('../db/models/GuildConfig.js');

let app: ReturnType<typeof Fastify>;
let memberBits = 0n;

beforeEach(async () => {
  Object.assign(state, { updates: [], tickets: [], post: 'posted', skip: 0 });
  memberBits = P.Administrator;
  state.cfg = structuredClone(defaultSections());
  state.cfg.tickets.panels[0].channelId = CHANNEL;
  const channel = { id: CHANNEL, isTextBased: () => true, isDMBased: () => false };
  const member = {
    id: USER,
    user: { username: 'tester' },
    permissions: { has: (bit: bigint) => new PermissionsBitField(memberBits).has(bit) },
    roles: { cache: new Map(), highest: { position: 1 } },
  };
  const guild: any = {
    id: GUILD,
    ownerId: '9',
    name: 'Night Town',
    roles: { cache: new Map() },
    channels: { cache: new Map([[CHANNEL, channel]]), fetch: async () => channel },
    members: {
      me: { permissions: new PermissionsBitField([P.ManageChannels, P.ViewChannel, P.SendMessages, P.EmbedLinks]) },
      cache: new Map([[USER, member]]),
      fetch: async () => member,
    },
  };
  app = Fastify();
  await app.register(cookie);
  const client: any = { guilds: { cache: new Map([[GUILD, guild]]) }, user: { id: '8' } };
  await registerTicketRoutes(app, client);
  await registerPluginRoutes(app, client);
});
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: any) =>
  app.inject({ method, url: `/api/v1/guilds/${GUILD}${url}`, cookies: { nb_session: 's' }, payload });
const patch = (tickets: any) => call('PATCH', '/config/tickets', tickets);

describe('the Tickets page', () => {
  it('lists Tickets page by page and says what NightBot is missing', async () => {
    state.tickets = Array.from({ length: 26 }, (_, i) => ({
      _id: `t${i}`,
      number: i,
      typeName: 'Support',
      openerName: 'sara',
      claimedBy: USER,
      closedBy: null,
      active: true,
      channelId: CHANNEL,
      transcriptUrl: null,
    }));
    const body = (await call('GET', '/tickets?state=open&page=2')).json();
    expect(state.filter).toEqual({ guildId: GUILD, active: true });
    expect(state.skip).toBe(50);
    expect(body.tickets).toHaveLength(25);
    expect(body.hasMore).toBe(true);
    expect(body.tickets[0]).toMatchObject({
      opener: 'sara',
      claimedBy: 'tester',
      url: `https://discord.com/channels/${GUILD}/${CHANNEL}`,
    });
    expect(body.missingPermissions).toEqual(['Manage Roles', 'Attach Files', 'Read Message History']);
    await call('GET', '/tickets?state=closed&page=-5');
    expect(state.filter.active).toBe(false);
    expect(state.skip).toBe(0);
  });

  it('is closed to members without access', async () => {
    memberBits = 0n;
    expect((await call('GET', '/tickets')).statusCode).toBe(403);
    expect((await call('POST', '/tickets/panels/main/publish')).statusCode).toBe(403);
    expect((await patch({ membersCanClose: false })).statusCode).toBe(403);
  });

  it('posts a panel, and explains what is missing', async () => {
    expect((await call('POST', '/tickets/panels/main/publish')).json()).toEqual({ result: 'posted' });
    expect((await call('POST', '/tickets/panels/nope/publish')).json().error).toBe('INVALID_CHANNEL');
    state.post = 'no_types';
    expect((await call('POST', '/tickets/panels/main/publish')).json().error).toBe('NO_TYPES');
    state.post = new Error('Invalid emoji');
    expect((await call('POST', '/tickets/panels/main/publish')).json().error).toBe('CANNOT_POST');
  });
});

describe('saving ticket settings', () => {
  const type = () => structuredClone(state.cfg.tickets.types[0]);

  it('accepts what the page sends, including a cleared transcript channel', async () => {
    const res = await patch({ types: [type(), { ...type(), id: 't_2', categoryId: null }], transcriptChannelId: null });
    expect(res.statusCode).toBe(200);
    expect(state.updates[0].tickets.types).toHaveLength(2);
  });

  it('refuses ids that would break the buttons, doubles, and more than 5 questions', async () => {
    const question = (id: string) => ({ id, type: 'short', label: 'Q', required: false });
    for (const types of [
      [{ ...type(), id: 'a:b' }],
      [type(), type()],
      [{ ...type(), name: '' }],
      [{ ...type(), questions: ['1', '2', '3', '4', '5', '6'].map(question) }],
      [{ ...type(), extra: 1 }],
    ]) {
      expect((await patch({ types })).statusCode).toBe(400);
    }
    expect((await patch({ panels: [{ id: '$x', typeIds: [], message: { mode: 'text' } }] })).statusCode).toBe(400);
    expect(state.updates).toEqual([]);
  });
});
