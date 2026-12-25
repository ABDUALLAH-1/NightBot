/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import cookie from '@fastify/cookie';
import { PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const GUILD = '111111111111111111';
const USER = '222222222222222222';

const state = vi.hoisted(() => ({
  cfg: {} as any,
  updates: [] as any[],
  drawn: [] as any[],
  card: null as Buffer | null,
  clean: null as any,
  count: 0,
  deleted: null as any,
  created: [] as any[],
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
vi.mock('../db/models/Levels.js', () => ({
  CardBackgroundModel: {
    deleteMany: async (f: any) => void (state.deleted = f),
    countDocuments: async () => state.count,
    create: async (d: any) => (state.created.push(d), { _id: 'b'.repeat(24) }),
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
vi.mock('../services/imageCard.js', () => ({
  renderLevelCard: async (i: any) => (state.drawn.push(i), state.card),
  renderWelcomeCard: async (i: any) => (state.drawn.push(i), state.card),
  cleanBackground: async () => state.clean,
}));
vi.mock('../services/levelStore.js', () => ({
  topMembers: async () => ({
    total: 1,
    members: [{ guildId: GUILD, userId: USER, xp: 340, name: 'Sara', avatarUrl: '', inServer: true }],
  }),
}));

const { registerLevelRoutes } = await import('../api/routes/levels.js');
const { registerPluginRoutes } = await import('../api/routes/plugins.js');
const { defaultSections } = await import('../db/models/GuildConfig.js');

let app: ReturnType<typeof Fastify>;
let memberBits = 0n;

beforeEach(async () => {
  Object.assign(state, { updates: [], drawn: [], card: Buffer.from('png'), clean: Buffer.from('jpg'), count: 0 });
  Object.assign(state, { deleted: null, created: [] });
  memberBits = P.Administrator;
  state.cfg = structuredClone(defaultSections());
  const member = {
    id: USER,
    displayName: 'Tester 🎮',
    displayAvatarURL: () => 'https://cdn.discordapp.com/a.png',
    user: { username: 'tester' },
    permissions: { has: (bit: bigint) => new PermissionsBitField(memberBits).has(bit) },
    roles: { cache: new Map(), highest: { position: 1 } },
  };
  const guild: any = {
    id: GUILD,
    ownerId: '9',
    name: 'Night Town',
    memberCount: 42,
    iconURL: () => null,
    roles: {
      cache: new Map([
        [
          '333333333333333333',
          {
            id: '333333333333333333',
            name: 'Boss',
            position: 9,
            permissions: new PermissionsBitField(P.Administrator),
          },
        ],
      ]),
    },
    channels: { cache: new Map() },
    members: { cache: new Map([[USER, member]]), fetch: async () => member },
  };
  app = Fastify();
  await app.register(cookie);
  const client: any = { guilds: { cache: new Map([[GUILD, guild]]) }, user: { id: '8' } };
  await registerLevelRoutes(app, client);
  await registerPluginRoutes(app, client);
});
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: any) =>
  app.inject({ method, url: `/api/v1/guilds/${GUILD}${url}`, cookies: { nb_session: 's' }, payload });
const style = { backgroundColor: '#112233', accentColor: '#3b82f6', textColor: '#ffffff' };
const board = () => app.inject({ method: 'GET', url: `/api/v1/portal/leaderboard/${GUILD}` });

describe('card previews', () => {
  it('show the person who edits, with the real text', async () => {
    const res = await call('POST', '/cards/levels/preview', style);
    expect(res.json().image).toBe(`data:image/png;base64,${Buffer.from('png').toString('base64')}`);
    expect(state.drawn[0]).toMatchObject({ name: 'Tester', style });
    const card = { enabled: true, title: 'Hi {user}', subtitle: '#{server.members}', style };
    await call('POST', '/cards/welcome/preview', card);
    expect(state.drawn[1]).toMatchObject({ title: 'Hi Tester', subtitle: '#42' });
  });

  it('refuse strangers and nonsense, and say when cards cannot be drawn', async () => {
    expect((await call('POST', '/cards/levels/preview', { ...style, textColor: 'red' })).statusCode).toBe(400);
    expect((await call('POST', '/cards/levels/preview', { ...style, url: 'http://x' })).statusCode).toBe(400);
    state.card = null;
    expect((await call('POST', '/cards/levels/preview', style)).json().error).toBe('CARDS_UNAVAILABLE');
    memberBits = 0n;
    expect((await call('POST', '/cards/levels/preview', style)).statusCode).toBe(403);
    expect((await call('POST', '/cards/levels/backgrounds', { image: 'aGk=' })).statusCode).toBe(403);
  });
});

describe('backgrounds', () => {
  it('are stored cleaned, and ones no card uses are removed', async () => {
    state.cfg.levels.card.backgroundId = 'a'.repeat(24);
    state.cfg.welcome.messages = [{ card: { style: { backgroundId: 'c'.repeat(24) } } }, {}];
    expect((await call('POST', '/cards/levels/backgrounds', { image: 'aGk=' })).json()).toEqual({ id: 'b'.repeat(24) });
    expect(state.created[0]).toEqual({ guildId: GUILD, data: Buffer.from('jpg') });
    expect(state.deleted._id.$nin).toEqual(['a'.repeat(24), 'c'.repeat(24)]);
    expect(state.deleted.guildId).toBe(GUILD);
  });

  it('are refused when wrong, too big, or too many', async () => {
    state.count = 10;
    expect((await call('POST', '/cards/levels/backgrounds', { image: 'aGk=' })).json().error).toBe('TOO_MANY_PICTURES');
    state.count = 0;
    const big = Buffer.alloc(700 * 1024).toString('base64');
    for (const image of [undefined, 5, big]) {
      expect((await call('POST', '/cards/levels/backgrounds', { image })).json().error).toBe('INVALID_PICTURE');
    }
    state.clean = 'not_a_card_picture';
    expect((await call('POST', '/cards/levels/backgrounds', { image: 'aGk=' })).json().error).toBe('INVALID_PICTURE');
    expect(state.created).toEqual([]);
  });
});

describe('the web leaderboard', () => {
  it('is closed until staff turn it on, and never shows user IDs', async () => {
    expect((await board()).statusCode).toBe(404);
    state.cfg.levels.webLeaderboard = true;
    expect((await board()).statusCode).toBe(404);
    state.cfg.enabledPlugins.levels = true;
    const res = await board();
    expect(res.json()).toMatchObject({
      guild: { name: 'Night Town' },
      members: [{ rank: 1, name: 'Sara', xp: 340, level: 2, into: 85, needed: 220 }],
    });
    expect(res.body).not.toContain(USER);
    expect((await app.inject({ method: 'GET', url: '/api/v1/portal/leaderboard/nope' })).statusCode).toBe(404);
  });
});

describe('saving level settings', () => {
  const patch = (levels: any) => call('PATCH', '/config/levels', levels);

  it('accepts the defaults with changes, and refuses impossible values', async () => {
    const { levels } = state.cfg;
    expect((await patch({ ...levels, webLeaderboard: true })).statusCode).toBe(200);
    for (const bad of [
      { textXp: { ...levels.textXp, min: 30, max: 20 } },
      { textXp: { ...levels.textXp, cooldownSec: 9999 } },
      { rewards: [{ id: 'a', level: 0, roleId: '333333333333333333' }] },
      { card: { ...levels.card, backgroundId: 'http://169.254.169.254' } },
    ]) {
      expect((await patch(bad)).statusCode).toBe(400);
    }
    expect(state.updates).toHaveLength(1);
  });

  it('does not let staff without Administrator reward a role above them', async () => {
    memberBits = 0n;
    state.cfg.dashboardPermissions = {
      lockToOwnerOnly: false,
      managerRoles: [],
      entries: [{ id: 'e', type: 'user', targetId: USER, pages: { levels: { view: true, edit: true } } }],
    };
    const res = await patch({ rewards: [{ id: 'a', level: 1, roleId: '333333333333333333' }] });
    expect([400, 403]).toContain(res.statusCode);
    expect(state.updates).toEqual([]);
  });

  it('checks the card of a Welcome message', async () => {
    const message = { id: 'w', type: 'join', message: { mode: 'text' } };
    const card = { enabled: true, title: 'Hi', subtitle: '', style };
    expect((await call('PATCH', '/config/welcome', { messages: [{ ...message, card }, message] })).statusCode).toBe(
      200
    );
    const wrong = { ...card, style: { ...style, backgroundId: '../x' } };
    expect((await call('PATCH', '/config/welcome', { messages: [{ ...message, card: wrong }] })).statusCode).toBe(400);
  });
});
