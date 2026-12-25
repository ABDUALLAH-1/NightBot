/* eslint-disable @typescript-eslint/no-explicit-any -- a small in-memory Discord server and database */
import { ChannelType, DiscordAPIError, PermissionsBitField } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryModel } from './memoryModel.js';

const db = vi.hoisted(() => ({
  subs: [] as any[],
  rows: [] as any[],
  issues: [] as any[],
  cfgs: {} as any,
  number: 0,
}));
vi.mock('../db/models/NightNews.js', () => ({
  SubscriberModel: memoryModel(db.subs, () => ({ dmChannelId: null }), ['guildId', 'userId']),
  DeliveryModel: memoryModel(db.rows, () => ({ state: 'waiting', at: null, deleteAt: null }), ['issueId', 'userId']),
  IssueModel: memoryModel(db.issues, () => ({
    version: 1,
    status: 'draft',
    parentId: null,
    sentByName: null,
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
vi.mock('../db/models/GuildConfig.js', () => ({ allocateIssueNumber: async () => ++db.number }));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async (id: string) => db.cfgs[id] }));
vi.mock('../services/quarantineService.js', () => ({ isQuarantined: async () => false }));

const news = await import('../services/nightNews.js');
const { NightNewsQueue } = await import('../services/nightNewsQueue.js');

const A = '100000000000000001';
const B = '100000000000000002';
const NEWS = '300000000000000001';
const CH = '400000000000000001';
const HOUR = 3_600_000;
const uid = (n: number) => `2000000000000000${String(n).padStart(2, '0')}`;
const refuse = (code: number, status = 403) =>
  new DiscordAPIError({ code, message: 'no' } as any, code, status, 'POST', '', {} as any);

const by = { id: uid(99), name: 'boss' };
const input = (over: any = {}) => ({
  name: 'Update',
  message: { mode: 'text', content: 'Hello {user.name}' },
  audience: { kind: 'all', requiredRoles: [], excludedRoles: [] },
  channelPost: { enabled: false, channelId: null, ping: 'none', pingRoleId: null, subscribeButton: true },
  schedule: { mode: 'now', at: null, every: 1, unit: 'days' },
  ...over,
});

let now = 0;
let client: any;
let dms: Array<{ user: string; body: any }>;
let opened: string[];
/** What Discord answers for a member: an error on opening the DM or on sending. */
let answers: { open: Record<string, any>; send: Record<string, any> };
let queue: InstanceType<typeof NightNewsQueue>;

function addGuild(id: string) {
  db.cfgs[id] = {
    core: { language: 'en' },
    enabledPlugins: { nightnews: true },
    nightNews: { subscriberRoles: [], button: { label: '', style: 'green' }, speed: { mode: 'auto', perMinute: 30 } },
  };
  const posts: any[] = [];
  const channel: any = {
    id: CH,
    guildId: id,
    isTextBased: () => true,
    isDMBased: () => false,
    send: async (body: any) => (posts.push(body), { id: 'post1' }),
  };
  const cache = new Map<string, any>();
  const guild: any = {
    id,
    name: `Town ${id.slice(-1)}`,
    available: true,
    iconURL: () => null,
    posts,
    roles: { cache: new Map([[NEWS, { id: NEWS, permissions: new PermissionsBitField(0n) }]]) },
    channels: { fetch: async (c: string) => (c === CH ? channel : null) },
    members: {
      cache,
      fetch: async (q: any) => {
        if (typeof q === 'object') return new Map();
        throw refuse(10007, 404);
      },
    },
  };
  client.guilds.cache.set(id, guild);
  return guild;
}

function addSubscriber(guild: any, n: number, roles: string[] = []) {
  const id = uid(n);
  guild.members.cache.set(id, {
    id,
    guild,
    nickname: null,
    joinedTimestamp: 0,
    displayAvatarURL: () => 'https://example.com/a.png',
    user: { username: `user${n}`, globalName: null, createdTimestamp: 0 },
    roles: { cache: new Map(roles.map((r) => [r, {}])) },
  });
  db.subs.push({ _id: `${guild.id}${n}`, guildId: guild.id, userId: id, dmChannelId: null });
  return id;
}

/** Runs the queue without waiting for real time. Stops after `max` steps. */
async function run(max = 200) {
  for (let i = 0; i < max; i++) {
    const wait = await queue.step();
    if (wait === null) return;
    now += wait;
  }
}
const states = () => Object.fromEntries(db.rows.map((r) => [r.userId, r.state]));

async function send(guild: any, over: any = {}) {
  const draft = await news.createDraft(guild.id, input(over), by);
  const result = await news.sendIssue(draft, draft.version, by.name, new Date(now));
  if (!('issue' in result)) throw new Error(result.error);
  if (result.issue.status === 'preparing') await news.launchIssue(client, result.issue._id);
  return db.issues.find((i) => i._id === draft._id);
}

beforeEach(() => {
  db.subs.length = db.rows.length = db.issues.length = 0;
  Object.assign(db, { cfgs: {}, number: 0 });
  now = Date.UTC(2026, 0, 1);
  dms = [];
  opened = [];
  answers = { open: {}, send: {} };
  const channelFor = (user: string) => ({
    id: `dm-${user}`,
    type: ChannelType.DM,
    isDMBased: () => true,
    isSendable: () => true,
    send: async (body: any) => {
      if (answers.send[user]) throw answers.send[user];
      dms.push({ user, body });
      return { id: 'm' };
    },
  });
  client = {
    guilds: { cache: new Map() },
    rest: { on: () => null },
    channels: { cache: new Map(), fetch: async (id: string) => channelFor(id.slice(3)) },
    users: {
      createDM: async (user: string) => {
        if (answers.open[user]) throw answers.open[user];
        opened.push(user);
        return channelFor(user);
      },
    },
  };
  queue = new NightNewsQueue(() => now);
  queue.use(client);
  news.useQueue(queue);
});

describe('sending an Issue', () => {
  it('reaches every Subscriber once, and nobody else', async () => {
    const guild = addGuild(A);
    const [a, b] = [addSubscriber(guild, 1), addSubscriber(guild, 2)];
    guild.members.cache.set(uid(3), { id: uid(3), roles: { cache: new Map([[NEWS, {}]]) } });
    const issue = await send(guild);
    await run();
    expect(dms.map((d) => d.user).sort()).toEqual([a, b]);
    expect(dms[0]!.body.content).toBe('Hello user1');
    expect(issue).toMatchObject({ status: 'done', total: 2, results: { sent: 2 } });
    expect(db.rows[0].deleteAt.getTime()).toBeGreaterThan(now + 29 * 24 * HOUR);
  });

  it('gives each DM its own nonce, so Discord drops a repeated one', async () => {
    const guild = addGuild(A);
    addSubscriber(guild, 1);
    await send(guild);
    await run();
    expect(dms[0]!.body).toMatchObject({ nonce: db.rows[0]._id, enforceNonce: true });
    expect(dms[0]!.body.nonce.length).toBeLessThanOrEqual(25);
  });

  it('opens a DM once and uses it again for the next Issue', async () => {
    const guild = addGuild(A);
    addSubscriber(guild, 1);
    await send(guild);
    await run();
    await send(guild);
    await run();
    expect(dms).toHaveLength(2);
    expect(opened).toHaveLength(1);
  });

  it('respects the roles of the Issue', async () => {
    const guild = addGuild(A);
    addSubscriber(guild, 1);
    const vip = addSubscriber(guild, 2, [NEWS]);
    await send(guild, { audience: { kind: 'roles', requiredRoles: [NEWS], excludedRoles: [] } });
    await run();
    expect(dms.map((d) => d.user)).toEqual([vip]);
    expect(
      await news.countRecipients(guild, { kind: 'all', requiredRoles: [], excludedRoles: [NEWS] }, db.cfgs[A])
    ).toBe(1);
  });

  it('skips someone who unsubscribed or lost the role in the meantime', async () => {
    const guild = addGuild(A);
    db.cfgs[A].nightNews.subscriberRoles = [NEWS];
    const [a, b] = [addSubscriber(guild, 1, [NEWS]), addSubscriber(guild, 2, [NEWS])];
    await send(guild);
    db.subs.splice(0, 1);
    guild.members.cache.get(b).roles.cache.clear();
    await run();
    expect(dms).toEqual([]);
    expect(states()).toEqual({ [a]: 'skipped', [b]: 'skipped' });
  });

  it('refuses to send a draft that was changed after the preview', async () => {
    const guild = addGuild(A);
    const draft = await news.createDraft(A, input(), by);
    await news.updateDraft(A, draft.number, input({ name: 'Changed' }));
    expect(await news.sendIssue(draft, draft.version, by.name)).toEqual({ error: 'changed' });
    expect(guild.posts).toEqual([]);
  });

  it('posts in the channel once', async () => {
    const guild = addGuild(A);
    const channelPost = { enabled: true, channelId: CH, ping: 'everyone', pingRoleId: null, subscribeButton: true };
    const issue = await send(guild, { channelPost });
    expect(guild.posts).toHaveLength(1);
    expect(issue).toMatchObject({ post: 'done', postMessageId: 'post1' });
    issue.status = 'preparing';
    await news.launchIssue(client, issue._id);
    expect(guild.posts).toHaveLength(1);
  });

  it('still sends the DMs when the channel post fails', async () => {
    const guild = addGuild(A);
    addSubscriber(guild, 1);
    const channelPost = {
      enabled: true,
      channelId: '4'.repeat(18),
      ping: 'none',
      pingRoleId: null,
      subscribeButton: true,
    };
    const issue = await send(guild, { channelPost });
    await run();
    expect(issue.post).toBe('failed');
    expect(dms).toHaveLength(1);
  });
});

describe('what Discord answers', () => {
  it('notes closed DMs and members who left', async () => {
    const guild = addGuild(A);
    const ids = [1, 2, 3, 4].map((n) => addSubscriber(guild, n));
    answers.send[ids[0]!] = refuse(50007);
    answers.open[ids[1]!] = refuse(50278);
    guild.members.cache.delete(ids[2]);
    const issue = await send(guild);
    await run();
    expect(states()).toEqual({ [ids[0]!]: 'closed', [ids[1]!]: 'left', [ids[3]!]: 'sent' });
    // The third one had left before the Issue began, so they were never counted.
    expect(issue).toMatchObject({ total: 3, results: { closed: 1, left: 1, sent: 1 } });
  });

  it('pauses the whole queue when DMs are opened too fast, then goes on with the same member', async () => {
    const guild = addGuild(A);
    const id = addSubscriber(guild, 1);
    answers.open[id] = refuse(40003);
    await send(guild);
    await queue.step();
    expect(states()).toEqual({ [id]: 'waiting' });
    expect(queue.restingUntil()).toBe(now + 10 * 60_000);
    expect(await queue.step()).toBe(10 * 60_000);
    answers.open = {};
    await run();
    expect(dms).toHaveLength(1);
  });

  it('stops every Issue when Discord flags the bot', async () => {
    const [a, b] = [addGuild(A), addGuild(B)];
    const id = addSubscriber(a, 1);
    addSubscriber(b, 2);
    answers.send[id] = refuse(20026);
    await send(a);
    await send(b);
    await run();
    expect(db.issues.map((i) => [i.status, i.pausedReason])).toEqual([
      ['paused', 'flagged'],
      ['paused', 'flagged'],
    ]);
    expect(states()[id]).toBe('waiting');
  });

  it('never repeats a DM that may have arrived', async () => {
    const guild = addGuild(A);
    const id = addSubscriber(guild, 1);
    answers.send[id] = new Error('socket hang up');
    const issue = await send(guild);
    await run();
    expect(states()).toEqual({ [id]: 'unknown' });
    expect(await news.retryFailed(issue)).toBe(false);
  });

  it('tries again later when Discord is unreachable before the DM was sent', async () => {
    const guild = addGuild(A);
    const id = addSubscriber(guild, 1);
    answers.open[id] = new Error('getaddrinfo ENOTFOUND');
    await send(guild);
    await queue.step();
    expect(states()).toEqual({ [id]: 'waiting' });
    answers.open = {};
    await run();
    expect(states()).toEqual({ [id]: 'sent' });
  });

  it('stops when Discord refuses the message itself again and again', async () => {
    const guild = addGuild(A);
    for (let n = 1; n <= 9; n++) answers.send[addSubscriber(guild, n)] = refuse(50035, 400);
    const issue = await send(guild);
    await run();
    expect(issue).toMatchObject({ status: 'paused', pausedReason: 'rejected' });
    expect(db.rows.filter((r) => r.state === 'failed')).toHaveLength(3);
  });

  it('can send the failed ones again', async () => {
    const guild = addGuild(A);
    const [a, b] = [addSubscriber(guild, 1), addSubscriber(guild, 2)];
    answers.send[a] = refuse(50001);
    const issue = await send(guild);
    await run();
    expect(states()).toEqual({ [a]: 'failed', [b]: 'sent' });
    answers.send = {};
    expect(await news.retryFailed(issue)).toBe(true);
    await run();
    expect(dms.map((d) => d.user)).toEqual([b, a]);
    expect(issue).toMatchObject({ status: 'done', results: { sent: 2 } });
  });
});

describe('the queue', () => {
  it('lets servers take turns', async () => {
    const [a, b] = [addGuild(A), addGuild(B)];
    for (const n of [1, 2, 3]) addSubscriber(a, n);
    for (const n of [4, 5, 6]) addSubscriber(b, n);
    await send(a);
    await send(b);
    await run();
    const towns = dms.map((d) => (Number(d.user.slice(-2)) <= 3 ? 'A' : 'B')).join('');
    expect(['ABABAB', 'BABABA']).toContain(towns);
  });

  it('keeps to the speed a server chose without slowing the others', async () => {
    const [a, b] = [addGuild(A), addGuild(B)];
    db.cfgs[A].nightNews.speed = { mode: 'fixed', perMinute: 1 };
    for (const n of [1, 2]) addSubscriber(a, n);
    for (const n of [3, 4, 5]) addSubscriber(b, n);
    await send(a);
    await send(b);
    const start = now;
    await run();
    expect(dms.at(-1)!.user).toBe(uid(2));
    expect(now - start).toBeGreaterThanOrEqual(60_000);
  });

  it('pauses, goes on, and can be cancelled', async () => {
    const guild = addGuild(A);
    for (const n of [1, 2, 3]) addSubscriber(guild, n);
    const issue = await send(guild);
    await queue.step();
    expect(await news.pauseIssue(issue)).toBe(true);
    await run();
    expect(dms).toHaveLength(1);
    expect(await news.resumeIssue(client, issue)).toBe(true);
    now += 5_000;
    await queue.step();
    expect(await news.cancelIssue(issue)).toBe(true);
    await run();
    expect(dms).toHaveLength(2);
    expect(issue).toMatchObject({ status: 'cancelled', results: { sent: 2, cancelled: 1 } });
    expect(await news.resumeIssue(client, issue)).toBe(false);
  });

  it('stops when the plugin is turned off', async () => {
    const guild = addGuild(A);
    addSubscriber(guild, 1);
    const issue = await send(guild);
    db.cfgs[A].enabledPlugins.nightnews = false;
    await run();
    expect(issue).toMatchObject({ status: 'paused', pausedReason: 'plugin_off' });
    expect(dms).toEqual([]);
  });

  it('does not send twice after a restart in the middle of a DM', async () => {
    const guild = addGuild(A);
    const [a, b] = [addSubscriber(guild, 1), addSubscriber(guild, 2)];
    await send(guild);
    db.rows.find((r) => r.userId === a).state = 'claimed';
    await news.recoverNightNews(client);
    await run();
    expect(dms.map((d) => d.user)).toEqual([b]);
    expect(states()).toEqual({ [a]: 'unknown', [b]: 'sent' });
  });
});

describe('planned Issues', () => {
  const at = (ms: number) => new Date(now + ms).toISOString();
  const launched = async () => {
    await news.startDueIssues(client, new Date(now));
    await run();
  };

  it('is sent at the chosen time', async () => {
    const guild = addGuild(A);
    addSubscriber(guild, 1);
    const issue = await send(guild, { schedule: { mode: 'at', at: at(HOUR), every: 1, unit: 'days' } });
    await launched();
    expect(issue.status).toBe('scheduled');
    now += HOUR;
    await launched();
    expect(issue.status).toBe('done');
    expect(dms).toHaveLength(1);
  });

  it('does not accept a time that is over', async () => {
    addGuild(A);
    const draft = await news.createDraft(
      A,
      input({ schedule: { mode: 'at', at: at(-HOUR), every: 1, unit: 'days' } }),
      by
    );
    expect(await news.sendIssue(draft, 1, by.name, new Date(now))).toEqual({ error: 'past' });
  });

  it('repeats as a new Issue each time, and once after a long break', async () => {
    const guild = addGuild(A);
    addSubscriber(guild, 1);
    const issue = await send(guild, { schedule: { mode: 'repeat', at: null, every: 1, unit: 'days' } });
    await launched();
    expect(dms).toHaveLength(1);
    expect(issue.status).toBe('scheduled');
    now += 5.5 * 24 * HOUR;
    await launched();
    expect(dms).toHaveLength(2);
    expect(issue.sendAt.getTime()).toBeGreaterThan(now);
    expect(db.issues.slice(1)).toMatchObject([
      { parentId: issue._id, status: 'done', number: 2 },
      { parentId: issue._id, status: 'done', number: 3 },
    ]);
  });

  it('keeps to the 31st where a month has one', () => {
    const first = new Date('2026-01-31T09:00:00Z');
    const after = (iso: string) => news.nextRepeat(first, 1, 'months', new Date(iso)).toISOString().slice(0, 10);
    expect(after('2026-01-31T09:00:00Z')).toBe('2026-02-28');
    expect(after('2026-02-28T09:00:00Z')).toBe('2026-03-31');
  });

  it('can go back to being a draft', async () => {
    const guild = addGuild(A);
    const issue = await send(guild, { schedule: { mode: 'repeat', at: at(HOUR), every: 1, unit: 'days' } });
    expect(await news.unscheduleIssue(issue)).toBe(true);
    now += 2 * HOUR;
    await launched();
    expect(issue.status).toBe('draft');
    expect(db.issues).toHaveLength(1);
  });

  it('goes on with an Issue that was still being prepared when the bot stopped', async () => {
    const guild = addGuild(A);
    addSubscriber(guild, 1);
    const draft = await news.createDraft(A, input(), by);
    await news.sendIssue(draft, 1, by.name, new Date(now));
    await launched();
    expect(dms).toHaveLength(1);
  });
});

describe('deleting', () => {
  it('is only possible while nothing is being sent', async () => {
    const guild = addGuild(A);
    addSubscriber(guild, 1);
    const issue = await send(guild);
    expect(await news.removeIssue(issue)).toBe(false);
    await run();
    expect(await news.removeIssue(issue)).toBe(true);
    expect(db.rows).toEqual([]);
    expect(db.issues).toEqual([]);
  });
});
