/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import cookie from '@fastify/cookie';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const GUILD = '111111111111111111';
const USER = '222222222222222222';
const OWNER = '999999999999999999';
const BACKUP = 'a'.repeat(24);

const state = vi.hoisted(() => ({
  user: '',
  cfg: {} as any,
  updates: [] as any[],
  quarantined: false,
  releasedBy: [] as any[],
  captcha: 'passed',
  passed: [] as string[],
  outcome: 'done',
  backups: [] as string[],
}));
vi.mock('../db/models/System.js', async (orig) => ({
  ...(await orig<object>()),
  UserSessionModel: {
    findById: () => ({
      lean: async () => ({
        _id: 's',
        userId: state.user,
        username: 'tester',
        accessToken: 't',
        expiresAt: new Date(Date.now() + 3_600_000),
      }),
    }),
  },
}));
vi.mock('../db/models/Security.js', () => ({
  QuarantineModel: { find: () => ({ sort: () => ({ limit: () => ({ lean: async () => [] }) }) }) },
  ServerBackupModel: { deleteOne: async () => (state.backups.push('delete'), { deletedCount: 1 }) },
}));
vi.mock('../services/usageLogService.js', () => ({ recordUsageLog: async () => undefined, getUsageLogs: vi.fn() }));
vi.mock('../services/guildConfigCache.js', () => ({
  getGuildConfig: async () => state.cfg,
  updateGuildConfig: async (_id: string, u: any) => {
    state.updates.push(u.$set);
    return { ...state.cfg, ...u.$set };
  },
}));
vi.mock('../services/quarantineService.js', () => ({
  isQuarantined: async () => state.quarantined,
  releaseMember: async (r: any) => {
    state.releasedBy.push(r.actor);
    return { ok: false, error: 'role', roleName: 'Admin' };
  },
}));
vi.mock('../services/turnstile.js', () => ({
  isTurnstileReady: () => state.captcha !== 'off',
  checkTurnstile: async (c: unknown) => (c === 'solved' ? state.captcha : 'failed'),
}));
vi.mock('../bot/plugins/joinVerification.js', () => ({
  needsJoinVerification: () => true,
  postJoinPrompt: async () => undefined,
  passJoinVerification: async (m: any) => {
    state.passed.push(m.id);
    return state.outcome;
  },
}));
vi.mock('../services/serverBackup.js', () => ({
  createBackup: async (_g: any, kind: string) => (state.backups.push(kind), {}),
  listBackups: async () => [],
  getRestoreJob: () => null,
  previewRestore: async () => (state.backups.push('preview'), {}),
  readBackup: async () => ({}),
  startRestore: async () => (state.backups.push('restore'), { state: 'running' }),
}));

const { withDefaultSections } = await import('../db/models/GuildConfig.js');
const { createVerificationToken } = await import('../services/verificationLink.js');
const { registerSecurityRoutes } = await import('../api/routes/security.js');
const { registerPluginRoutes } = await import('../api/routes/plugins.js');
const { registerGuildRoutes } = await import('../api/routes/guilds.js');

let member: any;
async function app() {
  const guild = {
    id: GUILD,
    name: 'Town',
    ownerId: OWNER,
    iconURL: () => null,
    members: {
      cache: new Map(),
      fetch: async () => member,
      me: { permissions: { has: () => true }, roles: { cache: new Map(), highest: { position: 50 } } },
    },
    channels: { cache: new Map() },
    roles: { cache: new Map() },
  };
  const server = Fastify();
  await server.register(cookie);
  const client = { guilds: { cache: new Map([[GUILD, guild]]) } } as never;
  await registerSecurityRoutes(server, client);
  await registerPluginRoutes(server, client);
  await registerGuildRoutes(server, client);
  return async (method: any, path: string, payload?: object) => {
    const res = await server.inject({
      method,
      url: path.startsWith('/api') ? path : `/api/v1/guilds/${GUILD}${path}`,
      cookies: { nb_session: 's' },
      ...(payload ? { payload } : {}),
    });
    return { status: res.statusCode, body: res.json() as any };
  };
}

const ANTI_NUKE = { enabled: false, limit: 5, trustedLimit: 15, windowSec: 60, trustedUsers: [] };

beforeEach(() => {
  Object.assign(state, {
    user: USER,
    updates: [],
    quarantined: false,
    releasedBy: [],
    captcha: 'passed',
    passed: [],
    outcome: 'done',
    backups: [],
    cfg: withDefaultSections({ _id: GUILD } as never),
  });
  state.cfg.enabledPlugins = { security: true, 'server-backup': true };
  state.cfg.antiNuke = { ...ANTI_NUKE, enabled: true };
  // An administrator, as a hacked admin account would be.
  member = {
    id: USER,
    user: { username: 'sam' },
    permissions: { has: () => true },
    roles: { cache: new Map(), highest: { position: 9 } },
  };
});
afterEach(() => vi.unstubAllEnvs());

describe('what only the server owner can do', () => {
  it('change anti-nuke, by any route', async () => {
    const call = await app();
    expect((await call('PUT', '/security/anti-nuke', ANTI_NUKE)).status).toBe(403);
    expect((await call('PATCH', '/config/antiNuke', ANTI_NUKE)).status).toBe(404);
    expect((await call('PATCH', '/config/security', { antiNuke: ANTI_NUKE })).status).toBe(400);
    expect(state.updates).toEqual([]);
    state.user = OWNER;
    expect((await call('PUT', '/security/anti-nuke', ANTI_NUKE)).body.antiNuke).toEqual(ANTI_NUKE);
    expect((await call('PUT', '/security/anti-nuke', { ...ANTI_NUKE, trustedLimit: 3 })).status).toBe(400);
    expect((await call('PUT', '/security/anti-nuke', { ...ANTI_NUKE, limit: 0 })).status).toBe(400);
  });

  it('turn Security off while anti-nuke is on', async () => {
    const call = await app();
    const toggle = (enabled: boolean, id = 'security') => call('PATCH', `/plugins/${id}/toggle`, { enabled });
    expect((await toggle(false)).body.error).toBe('OWNER_REQUIRED');
    expect((await toggle(true)).status).toBe(200);
    expect((await toggle(false, 'welcome')).status).toBe(200);
    state.cfg.antiNuke.enabled = false;
    expect((await toggle(false)).status).toBe(200);
    state.cfg.antiNuke.enabled = true;
    state.user = OWNER;
    expect((await toggle(false)).status).toBe(200);
  });

  it('look into, restore, and delete backups', async () => {
    const call = await app();
    const all = () =>
      Promise.all([
        call('GET', `/backups/${BACKUP}/preview`),
        call('POST', `/backups/${BACKUP}/restore`, {}),
        call('DELETE', `/backups/${BACKUP}`),
      ]);
    expect((await all()).map((r) => r.status)).toEqual([403, 403, 403]);
    expect(state.backups).toEqual([]);
    state.user = OWNER;
    expect((await all()).map((r) => r.status)).toEqual([200, 200, 200]);
    expect((await call('POST', '/backups/not-an-id/restore', {})).status).toBe(404);
  });
});

describe('staff', () => {
  it('in quarantine cannot use the dashboard, even with access given to them by name', async () => {
    const call = await app();
    state.quarantined = true;
    expect((await call('GET', '/security')).status).toBe(200);
    member.communicationDisabledUntilTimestamp = Date.now() + 60_000;
    expect((await call('GET', '/security')).body.error).toBe('QUARANTINED');
  });

  it('release members with their own rank', async () => {
    const call = await app();
    const res = await call('POST', '/security/quarantine/333333333333333333/release');
    expect(res.status).toBe(403);
    expect(res.body.message).toContain('"Admin"');
    expect(state.releasedBy[0]).toEqual({ id: USER, isOwner: false, isAdmin: true, highestPosition: 9 });
  });

  it('can copy the server by hand only while the plugin is on', async () => {
    const call = await app();
    expect((await call('POST', '/backups')).status).toBe(200);
    state.cfg.enabledPlugins['server-backup'] = false;
    expect((await call('POST', '/backups')).status).toBe(400);
    expect(state.backups).toEqual(['manual']);
  });

  it('get nonsense numbers and an unprepared website check refused', async () => {
    const call = await app();
    const raid = { enabled: true, joins: 10, windowSec: 10, quietMinutes: 10 };
    expect((await call('PATCH', '/config/security', { raid })).status).toBe(200);
    expect((await call('PATCH', '/config/security', { raid: { ...raid, joins: 1 } })).status).toBe(400);
    expect((await call('PATCH', '/config/security', { raid: { ...raid, extra: 1 } })).status).toBe(400);
    expect((await call('PATCH', '/config/security', { logChannelId: null })).status).toBe(200);
    expect((await call('PATCH', '/config/joinVerification', { method: 'website' })).status).toBe(200);
    state.captcha = 'off';
    expect((await call('PATCH', '/config/joinVerification', { method: 'website' })).status).toBe(400);
    expect((await call('PATCH', '/config/joinVerification', { method: 'button' })).status).toBe(200);
  });
});

describe('the public check page', () => {
  const link = () => `/api/v1/portal/verify/${createVerificationToken(GUILD, USER)}`;

  it('shows the server, and nothing for a link that is not ours', async () => {
    const call = await app();
    expect((await call('GET', link())).body).toMatchObject({ guild: { name: 'Town' }, passed: false, language: 'en' });
    expect((await call('GET', '/api/v1/portal/verify/abc.def')).body.error).toBe('LINK_NOT_VALID');
    member = null;
    expect((await call('GET', link())).body.error).toBe('NOT_IN_SERVER');
  });

  it('lets nobody in without a solved check', async () => {
    const call = await app();
    expect((await call('POST', link(), {})).status).toBe(400);
    expect((await call('POST', link(), { captcha: 'wrong' })).status).toBe(400);
    state.captcha = 'unavailable';
    expect((await call('POST', link(), { captcha: 'solved' })).status).toBe(503);
    expect(state.passed).toEqual([]);
    state.captcha = 'passed';
    expect((await call('POST', link(), { captcha: 'solved' })).status).toBe(200);
    expect(state.passed).toEqual([USER]);
    state.outcome = 'cannot_give';
    expect((await call('POST', link(), { captcha: 'solved' })).status).toBe(409);
  });
});
