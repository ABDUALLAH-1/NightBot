/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import cookie from '@fastify/cookie';
import { DiscordAPIError, PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryModel } from './memoryModel.js';

const GUILD = '111111111111111111';
const USER = '222222222222222222';
const CHANNEL = '333333333333333333';
const STAFF = '444444444444444444';

const db = vi.hoisted(() => ({
  subs: [] as any[],
  rows: [] as any[],
  issues: [] as any[],
  logs: [] as any[],
  updates: [] as any[],
  cfg: {} as any,
  number: 0,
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
vi.mock('../db/models/NightNews.js', () => ({
  SubscriberModel: memoryModel(db.subs, () => ({ dmChannelId: null })),
  DeliveryModel: memoryModel(db.rows, () => ({ state: 'waiting', at: null, deleteAt: null })),
  IssueModel: memoryModel(db.issues, () => ({
    version: 1,
    status: 'draft',
    parentId: null,
    sendAt: null,
    startedAt: null,
    finishedAt: null,
    pausedReason: null,
    post: 'waiting',
    postMessageId: null,
    total: 0,
    results: null,
  })),
}));
vi.mock('../db/models/GuildConfig.js', async (orig) => ({
  ...(await orig<object>()),
  allocateIssueNumber: async () => ++db.number,
}));
vi.mock('../services/usageLogService.js', () => ({
  recordUsageLog: async (l: any) => void db.logs.push(l),
  getUsageLogs: vi.fn(),
}));
vi.mock('../services/guildConfigCache.js', () => ({
  getGuildConfig: async () => db.cfg,
  updateGuildConfig: async (_id: string, u: any) => (db.updates.push(u.$set), { ...db.cfg, ...u.$set }),
}));
vi.mock('../services/quarantineService.js', () => ({ isQuarantined: async () => false }));

const { registerNightNewsRoutes } = await import('../api/routes/nightNews.js');
const { registerPluginRoutes } = await import('../api/routes/plugins.js');
const { defaultSections } = await import('../db/models/GuildConfig.js');

const issue = (over: any = {}) => ({
  name: 'Update',
  message: { mode: 'text', content: 'Hello', allowMentions: false },
  audience: { kind: 'all', requiredRoles: [], excludedRoles: [] },
  channelPost: { enabled: false, channelId: null, ping: 'none', pingRoleId: null, subscribeButton: true },
  schedule: { mode: 'now', at: null, every: 1, unit: 'days' },
  ...over,
});

let app: ReturnType<typeof Fastify>;
let memberBits = 0n;
let dms: any[];
let posts: any[];
let refuseDm: any;

beforeEach(async () => {
  for (const list of [db.subs, db.rows, db.issues, db.logs, db.updates]) list.length = 0;
  db.number = 0;
  dms = [];
  posts = [];
  refuseDm = null;
  memberBits = P.Administrator;
  db.cfg = structuredClone(defaultSections());
  db.cfg.enabledPlugins.nightnews = true;
  const member: any = {
    id: USER,
    displayName: 'Sara',
    nickname: null,
    joinedTimestamp: 0,
    displayAvatarURL: () => 'https://example.com/a.png',
    user: { username: 'tester', globalName: null, createdTimestamp: 0 },
    permissions: { has: (bit: bigint) => new PermissionsBitField(memberBits).has(bit) },
    roles: { cache: new Map([[STAFF, {}]]), highest: { position: 1 } },
    send: async (body: any) => {
      if (refuseDm) throw refuseDm;
      dms.push(body);
    },
  };
  const channel = {
    id: CHANNEL,
    name: 'general',
    guildId: GUILD,
    isTextBased: () => true,
    isDMBased: () => false,
    send: async (body: any) => (posts.push(body), { id: 'p1' }),
  };
  const guild: any = {
    id: GUILD,
    name: 'Town',
    ownerId: '9',
    available: true,
    iconURL: () => null,
    roles: {
      cache: new Map([
        [STAFF, { id: STAFF, name: 'Staff', managed: false, position: 9, permissions: { has: () => false } }],
      ]),
    },
    channels: { cache: new Map([[CHANNEL, channel]]), fetch: async (id: string) => (id === CHANNEL ? channel : null) },
    members: { me: null, cache: new Map([[USER, member]]), fetch: async () => member },
  };
  member.guild = guild;
  app = Fastify();
  await app.register(cookie);
  const client: any = { guilds: { cache: new Map([[GUILD, guild]]) }, user: { id: '8' } };
  await registerNightNewsRoutes(app, client);
  await registerPluginRoutes(app, client);
});
afterEach(() => app.close());

const call = async (method: any, path: string, payload?: any) => {
  const res = await app.inject({
    method,
    url: `/api/v1/guilds/${GUILD}/${path}`,
    cookies: { nb_session: 's' },
    ...(payload && { payload }),
  });
  return { code: res.statusCode, body: res.json() };
};
const allow = (perms: object) => {
  memberBits = 0n;
  db.cfg.dashboardPermissions.entries = [{ id: 'e', targetType: 'role', targetId: STAFF, pages: { nightnews: perms } }];
};

describe('NightNews on the dashboard', () => {
  it('saves drafts, and shows them in their own list', async () => {
    const made = await call('POST', 'nightnews/issues', issue());
    expect(made).toMatchObject({ code: 200, body: { issue: { number: 1, status: 'draft', version: 1 } } });
    const edited = await call('PUT', 'nightnews/issues/1', issue({ name: 'New' }));
    expect(edited.body.issue).toMatchObject({ name: 'New', version: 2 });
    expect((await call('GET', 'nightnews/issues?state=drafts')).body.issues).toHaveLength(1);
    expect((await call('GET', 'nightnews/issues?state=active')).body.issues).toEqual([]);
    expect((await call('DELETE', 'nightnews/issues/1')).code).toBe(200);
    expect(db.issues).toEqual([]);
  });

  it('refuses an empty message and a channel of another server', async () => {
    const empty = await call('POST', 'nightnews/issues', issue({ message: { mode: 'text', content: '' } }));
    expect(empty.code).toBe(400);
    const channelPost = { ...issue().channelPost, enabled: true, channelId: '5'.repeat(18) };
    const other = await call('POST', 'nightnews/issues', issue({ channelPost }));
    expect(other.body.error).toBe('INVALID_CHANNEL');
    expect(db.issues).toEqual([]);
  });

  it('counts who would get it', async () => {
    db.subs.push({ guildId: GUILD, userId: USER });
    const all = await call('POST', 'nightnews/recipients', issue().audience);
    expect(all.body).toEqual({ count: 1 });
    const none = await call('POST', 'nightnews/recipients', { ...issue().audience, excludedRoles: [STAFF] });
    expect(none.body).toEqual({ count: 0 });
    expect((await call('GET', 'nightnews')).body).toMatchObject({ subscribers: 1, restingUntil: null });
  });

  it('names the Subscriber Roles NightBot cannot give', async () => {
    expect((await call('GET', 'nightnews')).body.blockedRoles).toEqual([]);
    db.cfg.nightNews.subscriberRoles = [STAFF, '5'.repeat(18)];
    expect((await call('GET', 'nightnews')).body.blockedRoles).toEqual([STAFF]);
  });

  it('sends only what the person saw, and writes it in the usage log', async () => {
    await call('POST', 'nightnews/issues', issue());
    expect((await call('POST', 'nightnews/issues/1/send', { version: 9 })).body.error).toBe('CHANGED');
    const sent = await call('POST', 'nightnews/issues/1/send', { version: 1 });
    expect(sent.code).toBe(200);
    await vi.waitFor(() => expect(db.issues[0].status).toBe('sending'));
    expect(db.logs.at(-1)).toMatchObject({ summary: 'Sent NightNews #1', dangerous: true });
    expect((await call('PUT', 'nightnews/issues/1', issue())).body.error).toBe('NOT_A_DRAFT');
    expect((await call('DELETE', 'nightnews/issues/1')).body.error).toBe('STILL_SENDING');
  });

  it('pauses, resumes and cancels', async () => {
    await call('POST', 'nightnews/issues', issue());
    Object.assign(db.issues[0], { status: 'sending', startedAt: new Date() });
    expect((await call('POST', 'nightnews/issues/1/pause')).body.issue.status).toBe('paused');
    expect((await call('POST', 'nightnews/issues/1/pause')).body.error).toBe('NOT_POSSIBLE');
    expect((await call('POST', 'nightnews/issues/1/resume')).body.issue.status).toBe('sending');
    expect((await call('POST', 'nightnews/issues/1/cancel')).body.issue.status).toBe('cancelled');
    expect((await call('POST', 'nightnews/issues/1/retry')).body.error).toBe('NOTHING_FAILED');
    expect((await call('POST', 'nightnews/issues/1/explode')).code).toBe(404);
  });

  it('shows what happened for each person', async () => {
    await call('POST', 'nightnews/issues', issue());
    const { _id } = db.issues[0];
    db.rows.push({ issueId: _id, userId: USER, state: 'closed' }, { issueId: _id, userId: '7', state: 'sent' });
    const res = await call('GET', 'nightnews/issues/1/results?state=closed');
    expect(res.body).toMatchObject({ hasMore: false, results: [{ userId: USER, name: 'Sara', state: 'closed' }] });
  });

  it('sends a test only to the person who asks', async () => {
    db.subs.push({ guildId: GUILD, userId: '7' });
    expect((await call('POST', 'nightnews/test', { message: issue().message })).code).toBe(200);
    expect(dms).toHaveLength(1);
    expect(dms[0].content).toBe('Hello');
    refuseDm = new DiscordAPIError({ code: 50007, message: 'no' } as any, 50007, 403, 'POST', '', {} as any);
    expect((await call('POST', 'nightnews/test', { message: issue().message })).body.error).toBe('DMS_CLOSED');
  });

  it('posts the Subscribe button', async () => {
    expect((await call('POST', 'nightnews/invite', { channelId: CHANNEL })).code).toBe(200);
    expect(posts).toHaveLength(1);
    expect((await call('POST', 'nightnews/invite', { channelId: '5'.repeat(18) })).body.error).toBe('INVALID_CHANNEL');
  });

  it('does nothing while the plugin is off', async () => {
    await call('POST', 'nightnews/issues', issue());
    db.cfg.enabledPlugins.nightnews = false;
    expect((await call('POST', 'nightnews/issues/1/send', { version: 1 })).body.error).toBe('PLUGIN_OFF');
    expect((await call('POST', 'nightnews/invite', { channelId: CHANNEL })).body.error).toBe('PLUGIN_OFF');
    expect(db.issues[0].status).toBe('draft');
  });

  it('does not let an old plan through', async () => {
    const schedule = { mode: 'at', at: new Date(Date.now() - 60_000).toISOString(), every: 1, unit: 'days' };
    await call('POST', 'nightnews/issues', issue({ schedule }));
    expect((await call('POST', 'nightnews/issues/1/send', { version: 1 })).body.error).toBe('TIME_IS_OVER');
  });
});

describe('who may send', () => {
  it('needs its own permission', async () => {
    allow({ view: true, create: true, edit: true, delete: true });
    await call('POST', 'nightnews/issues', issue());
    for (const action of ['send', 'pause', 'resume', 'cancel', 'retry', 'unschedule']) {
      expect((await call('POST', `nightnews/issues/1/${action}`, { version: 1 })).code).toBe(403);
    }
    allow({ view: true, send: true });
    expect((await call('POST', 'nightnews/issues/1/send', { version: 1 })).code).toBe(200);
    expect((await call('POST', 'nightnews/issues', issue())).code).toBe(403);
  });
});

describe('the NightNews settings', () => {
  it('are saved and checked', async () => {
    const speed = { mode: 'fixed', perMinute: 10 };
    expect((await call('PATCH', 'config/nightNews', { speed })).code).toBe(200);
    expect(db.updates).toHaveLength(1);
    expect((await call('PATCH', 'config/nightNews', { speed: { mode: 'fixed', perMinute: 0 } })).code).toBe(400);
    allow({ view: true });
    expect((await call('PATCH', 'config/nightNews', { speed })).code).toBe(403);
  });
});
