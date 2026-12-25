/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import { Collection } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ wallets: [] as any[], purchases: [] as any[] }));
const model = vi.hoisted(() => (rows: () => any[]) => {
  const test = (value: any, want: any) => {
    if (want === null) return value == null;
    if (typeof want !== 'object') return value === want;
    if ('$ne' in want && value == null) return false;
    if ('$gte' in want) return value >= want.$gte;
    if ('$lt' in want) return (value ?? 0) < want.$lt;
    if ('$lte' in want) return value != null && value <= want.$lte;
    return value > want.$gt;
  };
  const match = (d: any, f: any): boolean =>
    Object.entries(f).every(([k, v]: [string, any]) => {
      if (k === '$or') return v.some((one: any) => match(d, one));
      return test(d[k], v);
    });
  const apply = (f: any, u: any, upsert?: boolean) => {
    let doc = rows().find((d) => match(d, f));
    if (!doc) {
      if (!upsert) return { modifiedCount: 0 };
      rows().push((doc = { guildId: f.guildId, userId: f.userId, roleId: f.roleId, coins: 0, ...u.$setOnInsert }));
    }
    for (const [k, v] of Object.entries(u.$inc ?? {})) doc[k] = (doc[k] ?? 0) + (v as number);
    Object.assign(doc, u.$set);
    return { modifiedCount: 1 };
  };
  const query = (list: any[]) => {
    const q: any = { sort: () => q, limit: () => q, lean: async () => list };
    return q;
  };
  return {
    find: (f: any) => query(rows().filter((d) => match(d, f))),
    findOne: (f: any) => ({ lean: async () => rows().find((d) => match(d, f)) ?? null }),
    updateOne: async (f: any, u: any, o?: any) => apply(f, u, o?.upsert),
    bulkWrite: async (ops: any[]) => ops.forEach(({ updateOne: o }) => void apply(o.filter, o.update, o.upsert)),
    deleteOne: async (f: any) =>
      void rows().splice(
        rows().findIndex((d) => match(d, f)),
        1
      ),
  };
});
vi.mock('../db/models/Economy.js', () => ({
  WalletModel: model(() => db.wallets),
  PurchaseModel: model(() => db.purchases),
}));

const HOUR = 3_600_000;
const T0 = Date.parse('2026-12-25T12:00:00Z');
let wallet: typeof import('../services/wallet.js');
let shop: typeof import('../services/shop.js');

beforeEach(async () => {
  db.wallets = [];
  db.purchases = [];
  vi.resetModules();
  wallet = await import('../services/wallet.js');
  shop = await import('../services/shop.js');
});

describe('Coins', () => {
  it('come from messages once a minute and are saved before anything reads them', async () => {
    expect(wallet.earnMessageCoins('g', 'a', 3, 60_000, T0)).toBe(3);
    expect(wallet.earnMessageCoins('g', 'a', 3, 60_000, T0 + 1000)).toBe(0);
    wallet.earnMessageCoins('g', 'a', 2, 60_000, T0 + 61_000);
    expect(await wallet.balanceOf('g', 'a')).toBe(5);
  });

  it('cannot be spent twice', async () => {
    await wallet.addCoins('g', 'a', 100);
    const tries = await Promise.all([wallet.spendCoins('g', 'a', 80), wallet.spendCoins('g', 'a', 80)]);
    expect(tries.filter(Boolean)).toHaveLength(1);
    expect(await wallet.balanceOf('g', 'a')).toBe(20);
  });

  it('pay the daily reward once a day and each level once', async () => {
    expect(await wallet.claimDaily('g', 'a', 100, T0)).toBeNull();
    expect(await wallet.claimDaily('g', 'a', 100, T0 + HOUR)).toEqual(new Date(T0 + 24 * HOUR));
    expect(await wallet.claimDaily('g', 'a', 100, T0 + 24 * HOUR)).toBeNull();
    await wallet.payLevel('g', 'a', 3, 50);
    await wallet.payLevel('g', 'a', 3, 50);
    await wallet.payLevel('g', 'a', 2, 50);
    expect(await wallet.balanceOf('g', 'a')).toBe(250);
  });

  it('never go below zero when taken back', async () => {
    await wallet.addCoins('g', 'a', 2);
    await wallet.takeBackCoins('g', 'a', 3);
    expect(await wallet.balanceOf('g', 'a')).toBe(0);
  });
});

describe('the shop', () => {
  const setup = (add: () => Promise<unknown> = async () => null) => {
    const role = { id: 'r', managed: false, position: 1, permissions: { has: () => false, any: () => false } };
    const roles = { cache: new Collection<string, any>(), add: vi.fn(add), remove: vi.fn(async () => null) };
    const guild: any = {
      id: 'g',
      available: true,
      roles: { cache: new Collection([['r', role]]), everyone: { id: 'g' } },
      members: { me: { roles: { highest: { position: 9 } } }, fetch: async () => member },
    };
    const member: any = { id: 'a', guild, roles };
    return { guild, member, roles };
  };
  const item = { id: 's', roleId: 'r', price: 50, hours: 2 };

  it('gives the Coins back when the role cannot be given', async () => {
    const s = setup(async () => Promise.reject(new Error('no')));
    await wallet.addCoins('g', 'a', 60);
    expect(await shop.buyRole(s.member, item, 'x', T0)).toBe('failed');
    expect(await wallet.balanceOf('g', 'a')).toBe(60);
    expect(db.purchases).toEqual([]);
  });

  it('sells for a time, takes the role away afterwards, and gives it back after a rejoin until then', async () => {
    const s = setup();
    expect(await shop.buyRole(s.member, item, 'x', T0)).toBe('poor');
    await wallet.addCoins('g', 'a', 60);
    expect(await shop.buyRole(s.member, item, 'x', T0)).toBe('bought');
    await shop.restorePurchases(s.member, 'x', T0 + HOUR);
    expect(s.roles.add).toHaveBeenLastCalledWith(['r'], 'x');
    const client: any = { guilds: { cache: new Map([['g', s.guild]]) } };
    await shop.endExpiredPurchases(client, T0 + HOUR);
    expect(s.roles.remove).not.toHaveBeenCalled();
    await shop.endExpiredPurchases(client, T0 + 3 * HOUR);
    expect(s.roles.remove).toHaveBeenCalledWith('r');
    expect(db.purchases).toEqual([]);
  });
});
