import { beforeEach, describe, expect, it, vi } from 'vitest';

const DAY = 86_400_000;
const db = vi.hoisted(() => ({ links: new Map<string, Record<string, unknown>>(), excluded: false }));
vi.mock('../db/models/Community.js', () => ({
  RobloxLinkModel: {
    findOneAndUpdate: (q: { discordUserId: string }, d: Record<string, unknown>) => {
      db.links.set(q.discordUserId, d);
      return { lean: async () => d };
    },
    findOne: (q: { discordUserId: string }) => ({ lean: async () => db.links.get(q.discordUserId) ?? null }),
  },
  RobloxExclusionModel: { findOne: () => ({ lean: async () => (db.excluded ? {} : null) }) },
}));

const { confirmVerification, getPendingVerification, startVerification } =
  await import('../services/robloxVerification.js');
const { applyRobloxLink, robloxResultText } = await import('../services/robloxSync.js');

const USER = '222222222222222222';
let bio = '';
let createdDaysAgo = 1000;

beforeEach(() => {
  db.links.clear();
  db.excluded = false;
  bio = '';
  createdDaysAgo = 1000;
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('/usernames/users')) return { ok: true, json: async () => ({ data: [{ id: 42 }] }) };
    const profile = {
      id: 42,
      name: 'Builder',
      description: bio,
      created: new Date(Date.now() - createdDaysAgo * DAY).toISOString(),
    };
    return { ok: true, json: async () => profile };
  });
});

describe('proving a Roblox account', () => {
  it('links the account once the code is in the profile', async () => {
    const started = await startVerification(USER, 'Builder');
    if (!started.ok) throw new Error('expected a code');
    expect(await confirmVerification(USER)).toMatchObject({ ok: false, error: 'CODE_NOT_FOUND', code: started.code });
    bio = `hello ${started.code}`;
    expect(await confirmVerification(USER)).toMatchObject({ ok: true, link: { robloxUsername: 'Builder' } });
    expect(getPendingVerification(USER)).toBeUndefined();
  });

  it('a code stops working after 15 minutes', async () => {
    const started = await startVerification(USER, 'Builder');
    if (!started.ok) throw new Error('expected a code');
    bio = started.code;
    vi.useFakeTimers({ now: Date.now() + 16 * 60_000 });
    expect(await confirmVerification(USER)).toEqual({ ok: false, error: 'NOTHING_PENDING' });
    vi.useRealTimers();
  });
});

describe('what happens in the server after linking', () => {
  let posts: string[];

  async function apply(over: { minAccountAgeDays?: number; logs?: object; days?: number } = {}) {
    posts = [];
    db.links.set(USER, {
      robloxUserId: 42,
      robloxUsername: 'Builder',
      robloxCreatedAtMs: Date.now() - (over.days ?? 1000) * DAY,
    });
    const text = (content: string) => ({ mode: 'text', content });
    const cfg = {
      minAccountAgeDays: over.minAccountAgeDays ?? 0,
      verificationLogChannelId: 'log',
      dontChangeNicknames: true,
      binds: [],
      logSettings: {
        logVerified: true,
        logTooNew: true,
        logExcluded: true,
        excludedAction: 'alert',
        verifiedMessage: text('{user} is {roblox.username}'),
        tooNewMessage: text('{roblox.username} is {roblox.daysOld} days old'),
        excludedMessage: text('{roblox.username} is excluded'),
        ...over.logs,
      },
    };
    const guild = {
      id: '111111111111111111',
      name: 'T',
      memberCount: 1,
      roles: { cache: new Map() },
      channels: {
        fetch: async () => ({
          isTextBased: () => true,
          isDMBased: () => false,
          send: async (p: { content: string }) => void posts.push(p.content),
        }),
      },
    };
    const member = { id: USER, user: { username: 'sam' }, roles: { cache: new Map() }, manageable: false };
    const result = await applyRobloxLink(guild as never, member as never, cfg as never);
    return { status: result.status, reply: robloxResultText(result, { roblox: cfg } as never) };
  }

  it('a verified member is logged and told', async () => {
    const { status, reply } = await apply();
    expect(status).toBe('synced');
    expect(posts).toEqual([`<@${USER}> is Builder`]);
    expect(reply).toMatch(/verified as \*\*Builder\*\*/);
  });

  it('an account that is too new is logged and not told it succeeded', async () => {
    const { status, reply } = await apply({ minAccountAgeDays: 30, days: 3 });
    expect(status).toBe('too_new');
    expect(posts).toEqual(['Builder is 3 days old']);
    expect(reply).toMatch(/30 days/);
    expect(reply).not.toMatch(/success/i);
  });

  it('an excluded account is logged and refused', async () => {
    db.excluded = true;
    const { status, reply } = await apply();
    expect(status).toBe('excluded');
    expect(posts).toEqual(['Builder is excluded']);
    expect(reply).toMatch(/can't be used/);
  });

  it('switched-off logs are not posted', async () => {
    await apply({ logs: { logVerified: false } });
    expect(posts).toEqual([]);
  });
});
