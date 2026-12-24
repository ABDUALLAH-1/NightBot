import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const GUILD_ID = '111111111111111111';
const OTHER_GUILD_ID = '111111111111111112';
const USER_ID = '222222222222222222';
const OWNER_ID = '999999999999999999';
const CHANNEL_ID = '333333333333333333';
const FOREIGN_CHANNEL_ID = '444444444444444444';

const state = vi.hoisted(() => ({
  entries: [] as unknown[],
  isAdmin: false,
  createdReminders: [] as Array<Record<string, unknown>>,
  updates: [] as unknown[],
}));

vi.mock('../db/models/System.js', async (orig) => ({
  ...(await orig<object>()),
  UserSessionModel: {
    findById: () => ({
      lean: async () => ({
        _id: 'sess',
        userId: USER_ID,
        username: 'tester',
        accessToken: 't',
        scopes: ['identify'],
        expiresAt: new Date(Date.now() + 3_600_000),
      }),
    }),
  },
}));

vi.mock('../services/usageLogService.js', () => ({
  recordUsageLog: vi.fn(async () => undefined),
  getUsageLogs: vi.fn(),
}));

vi.mock('../services/guildConfigCache.js', () => ({
  getGuildConfig: vi.fn(async () => ({
    _id: GUILD_ID,
    dashboardPermissions: { lockToOwnerOnly: false, managerRoles: [], entries: state.entries },
    automod: { dmOnWarn: false, ignoredRoles: [] },
    moderation: { moderatorRoles: [] },
    enabledPlugins: {},
    core: {},
    commands: {},
  })),
  updateGuildConfig: vi.fn(async (_id: string, update: unknown) => {
    state.updates.push(update);
    return { automod: { dmOnWarn: true }, dashboardPermissions: {} };
  }),
  invalidateGuildConfig: vi.fn(),
}));

vi.mock('../db/models/Automation.js', async (orig) => ({
  ...(await orig<object>()),
  RecurringReminderModel: {
    create: vi.fn(async (doc: Record<string, unknown>) => {
      state.createdReminders.push(doc);
      return { toObject: () => doc };
    }),
  },
}));

const { registerPluginRoutes } = await import('../api/routes/plugins.js');
const { registerSettingsRoutes } = await import('../api/routes/settings.js');

function fakeClient() {
  const member = {
    id: USER_ID,
    permissions: { has: () => state.isAdmin },
    roles: { cache: new Map(), highest: { position: 1 } },
  };
  const guild = {
    id: GUILD_ID,
    ownerId: OWNER_ID,
    members: { fetch: async () => member, me: { roles: { highest: { position: 50 } } } },
    channels: { cache: new Map([[CHANNEL_ID, { id: CHANNEL_ID }]]) },
    roles: { cache: new Map() },
  };
  return { guilds: { cache: new Map([[GUILD_ID, guild]]) } } as never;
}

async function buildApp() {
  const app = Fastify();
  await app.register(cookie);
  const client = fakeClient();
  await registerPluginRoutes(app, client);
  await registerSettingsRoutes(app, client);
  return app;
}

function grant(pages: Record<string, Record<string, boolean>>) {
  state.entries = [{ id: 'e1', targetType: 'user', targetId: USER_ID, pages }];
}

const cookies = { nb_session: 'sess' };

describe('dashboard route security', () => {
  beforeEach(() => {
    state.entries = [];
    state.isAdmin = false;
    state.createdReminders = [];
    state.updates = [];
  });

  it('plugin config uses the plugin page permission, not "overview"', async () => {
    const app = await buildApp();
    grant({ overview: { view: true, edit: true } });
    const read = await app.inject({ method: 'GET', url: `/api/v1/guilds/${GUILD_ID}/config/automod`, cookies });
    expect(read.statusCode).toBe(403);
    const write = await app.inject({
      method: 'PATCH',
      url: `/api/v1/guilds/${GUILD_ID}/config/automod`,
      cookies,
      payload: { dmOnWarn: true },
    });
    expect(write.statusCode).toBe(403);
    expect(state.updates).toHaveLength(0);

    grant({ automod: { view: true, edit: true } });
    const ok = await app.inject({
      method: 'PATCH',
      url: `/api/v1/guilds/${GUILD_ID}/config/automod`,
      cookies,
      payload: { dmOnWarn: true },
    });
    expect(ok.statusCode).toBe(200);
  });

  it('rejects unknown or wrongly typed config fields', async () => {
    const app = await buildApp();
    grant({ automod: { edit: true } });
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/v1/guilds/${GUILD_ID}/config/automod`,
      cookies,
      payload: { dmOnWarn: 'yes' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('a reminder cannot target another server', async () => {
    const app = await buildApp();
    grant({ 'recurring-reminders': { create: true } });

    const foreign = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_ID}/reminders`,
      cookies,
      payload: { name: 'x', channelId: FOREIGN_CHANNEL_ID, payload: {}, intervalValue: 1, intervalUnit: 'hours' },
    });
    expect(foreign.statusCode).toBe(400);

    const spoofed = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_ID}/reminders`,
      cookies,
      payload: {
        name: 'x',
        guildId: OTHER_GUILD_ID,
        channelId: CHANNEL_ID,
        payload: {},
        intervalValue: 1,
        intervalUnit: 'hours',
      },
    });
    expect(spoofed.statusCode).toBe(200);
    expect(state.createdReminders[0]!.guildId).toBe(GUILD_ID);
  });

  it('only Discord admins can change dashboard permissions', async () => {
    const app = await buildApp();
    grant({ settings: { view: true, edit: true } });
    const denied = await app.inject({
      method: 'PUT',
      url: `/api/v1/guilds/${GUILD_ID}/settings/permissions`,
      cookies,
      payload: { managerRoles: [], entries: [] },
    });
    expect(denied.statusCode).toBe(403);

    state.isAdmin = true;
    const allowed = await app.inject({
      method: 'PUT',
      url: `/api/v1/guilds/${GUILD_ID}/settings/permissions`,
      cookies,
      payload: { managerRoles: [], entries: [] },
    });
    expect(allowed.statusCode).toBe(200);
  });

  it('requests without a session are rejected', async () => {
    const app = await buildApp();
    const res = await app.inject({ method: 'GET', url: `/api/v1/guilds/${GUILD_ID}/reminders` });
    expect(res.statusCode).toBe(401);
  });
});

describe('saving plugin settings through the API', () => {
  it('a channel can be picked for the first time and cleared again', async () => {
    const app = await buildApp();
    grant({ automod: { view: true, edit: true } });
    state.updates = [];
    const save = (payload: Record<string, unknown>) =>
      app.inject({ method: 'PATCH', url: `/api/v1/guilds/${GUILD_ID}/config/automod`, cookies, payload });

    expect((await save({ logChannelId: CHANNEL_ID })).statusCode).toBe(200);
    expect(state.updates.at(-1)).toMatchObject({ $set: { automod: { logChannelId: CHANNEL_ID } } });

    expect((await save({ logChannelId: null })).statusCode).toBe(200);
    const cleared = (state.updates.at(-1) as { $set: { automod: object } }).$set.automod;
    expect(cleared).not.toHaveProperty('logChannelId');
  });
});
