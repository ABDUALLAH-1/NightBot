/* eslint-disable @typescript-eslint/no-explicit-any -- a small in-memory database */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ docs: new Map<string, any>(), fail: false, writes: 0, slow: 0, finds: 0 }));
vi.mock('../db/models/Levels.js', () => {
  const list = (f: any) =>
    [...db.docs.values()].filter(
      (d) => d.guildId === f.guildId && d.inServer === f.inServer && (!f.xp || d.xp > f.xp.$gt)
    );
  return {
    MemberLevelModel: {
      findOne: ({ guildId, userId }: any) => ({
        lean: async () => {
          db.finds++;
          await new Promise((r) => setTimeout(r, 1));
          return structuredClone(db.docs.get(`${guildId}:${userId}`) ?? null);
        },
      }),
      bulkWrite: async (ops: any[]) => {
        db.writes++;
        const copy = structuredClone(ops);
        if (db.slow) await new Promise((r) => setTimeout(r, db.slow));
        if (db.fail) throw new Error('database is away');
        for (const { updateOne: u } of copy) {
          const key = `${u.filter.guildId}:${u.filter.userId}`;
          db.docs.set(key, { ...u.filter, ...db.docs.get(key), ...u.update.$set });
        }
      },
      updateOne: async (f: any, u: any) => {
        const doc = db.docs.get(`${f.guildId}:${f.userId}`);
        if (doc) Object.assign(doc, u.$set);
      },
      countDocuments: async (f: any) => list(f).length,
      find: (f: any) => {
        let found = list(f).sort((a, b) => b.xp - a.xp);
        const chain: any = {
          sort: () => chain,
          skip: (n: number) => ((found = found.slice(n)), chain),
          limit: (n: number) => ((found = found.slice(0, n)), chain),
          lean: async () => found,
        };
        return chain;
      },
    },
  };
});

let store: typeof import('../services/levelStore.js');
const G = 'g';
const who = (userId = 'sara') => ({ guildId: G, userId, name: userId, avatarUrl: 'a.png' });
const saved = (userId = 'sara') => db.docs.get(`${G}:${userId}`);

beforeEach(async () => {
  Object.assign(db, { docs: new Map(), fail: false, writes: 0, slow: 0, finds: 0 });
  vi.resetModules();
  store = await import('../services/levelStore.js');
});

describe('earning XP', () => {
  it('counts one message per cooldown, also when several arrive at once', async () => {
    const now = 1_000_000;
    const results = await Promise.all([1, 2, 3].map(() => store.earnTextXp(who(), 20, 60_000, now)));
    expect(results.map((r) => r.earned)).toEqual([20, 0, 0]);
    expect(db.finds).toBe(1);
    expect((await store.earnTextXp(who(), 20, 60_000, now + 59_999)).earned).toBe(0);
    expect((await store.earnTextXp(who(), 20, 60_000, now + 60_000)).earned).toBe(20);
    expect(await store.xpOf(G, 'sara')).toBe(40);
  });

  it('says once when a level is reached, also after losing and regaining the XP', async () => {
    expect(await store.earnXp(who(), 99)).toBeNull();
    expect(await store.earnXp(who(), 1)).toBe(1);
    await store.takeBackXp(G, 'sara', 50);
    expect(await store.earnXp(who(), 60)).toBeNull();
    expect(await store.earnXp(who(), 1000)).toBe(4);
  });

  it('never goes below zero', async () => {
    await store.earnXp(who(), 10);
    await store.takeBackXp(G, 'sara', 50);
    expect(await store.xpOf(G, 'sara')).toBe(0);
  });
});

describe('saving', () => {
  it('writes only what changed, in one go', async () => {
    await store.earnXp(who(), 10);
    await store.earnXp(who('omar'), 5);
    await store.flushXp();
    await store.flushXp();
    expect(db.writes).toBe(1);
    expect(saved()).toMatchObject({ xp: 10, name: 'sara', avatarUrl: 'a.png', inServer: true });
  });

  it('loses nothing when the database is away for a moment', async () => {
    await store.earnXp(who(), 10);
    db.fail = true;
    await expect(store.flushXp()).rejects.toThrow('away');
    await store.earnXp(who(), 10);
    db.fail = false;
    await store.flushXp();
    expect(saved().xp).toBe(20);
  });

  it('keeps XP earned while a save is running, and a reset wins over an older save', async () => {
    db.slow = 20;
    await store.earnXp(who(), 500);
    const first = store.flushXp();
    await store.earnXp(who(), 5);
    const reset = store.editXp(G, 'sara', () => 0, null);
    await Promise.all([first, reset]);
    expect(saved().xp).toBe(0);
    await store.earnXp(who(), 7);
    await store.flushXp();
    expect(saved().xp).toBe(7);
  });

  it('continues from the saved XP after a restart', async () => {
    db.docs.set(`${G}:sara`, { ...who(), xp: 95, inServer: true });
    expect(await store.earnXp(who(), 5)).toBe(1);
  });

  it('happens every 30 seconds and lets go of quiet members', async () => {
    const start = Date.now() + 100_000;
    await store.earnXp(who(), 10);
    await store.saveXpRegularly(start);
    await store.earnXp(who(), 10);
    await store.saveXpRegularly(start + 10_000);
    expect(db.writes).toBe(1);
    await store.saveXpRegularly(start + 30_000);
    expect(db.writes).toBe(2);
    await store.saveXpRegularly(start + 20 * 60_000);
    db.finds = 0;
    expect(await store.xpOf(G, 'sara')).toBe(20);
    expect(db.finds).toBe(1);
  });

  it('does not bring back a server that was deleted', async () => {
    await store.earnXp(who(), 10);
    store.forgetServerXp(G);
    await store.flushXp();
    expect(db.docs.size).toBe(0);
  });
});

describe('leaderboards', () => {
  it('are up to date and leave out members who left, even when their messages are deleted later', async () => {
    await store.earnXp(who('a'), 300);
    await store.earnXp(who('b'), 200);
    await store.earnXp(who('c'), 100);
    expect((await store.topMembers(G, 0, 10)).members.map((m) => m.userId)).toEqual(['a', 'b', 'c']);
    await store.setInServer(G, 'a', false);
    await store.takeBackXp(G, 'a', 20);
    const { members, total } = await store.topMembers(G, 1, 1);
    expect(members.map((m) => m.userId)).toEqual(['c']);
    expect(total).toBe(2);
    expect(await store.rankOf(G, 100)).toBe(2);
    expect(saved('a')).toMatchObject({ xp: 280, inServer: false });
    await store.setInServer(G, 'a', true);
    expect(await store.rankOf(G, 100)).toBe(3);
  });
});
