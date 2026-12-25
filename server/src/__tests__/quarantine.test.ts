/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  quarantines: [] as any[],
  cases: [] as any[],
  tasks: [] as any[],
  order: [] as string[],
}));
vi.mock('../db/models/Security.js', () => {
  const match = (q: any) => (d: any) => Object.entries(q).every(([k, v]) => d[k] === v);
  return {
    QuarantineModel: {
      findOne: (q: any) => ({ lean: async () => db.quarantines.find(match(q)) ?? null }),
      findOneAndUpdate: (q: any, u: any) => ({
        lean: async () => {
          db.order.push('saved');
          let doc = db.quarantines.find(match(q));
          const before = doc ? { ...doc } : null;
          if (!doc) db.quarantines.push((doc = { ...q, ...u.$setOnInsert, roleIds: [], createdAt: new Date() }));
          doc.roleIds = [...new Set([...doc.roleIds, ...u.$addToSet.roleIds.$each])];
          return before;
        },
      }),
      updateOne: async (q: any, u: any) => void Object.assign(db.quarantines.find(match(q)) ?? {}, u.$set),
      deleteOne: async (q: any) => void (db.quarantines = db.quarantines.filter((d) => !match(q)(d))),
    },
  };
});
vi.mock('../db/models/System.js', () => ({
  ScheduledTaskModel: {
    create: async (t: any) => void db.tasks.push(t),
    updateMany: async () => void (db.tasks.length = 0),
  },
}));
vi.mock('../services/caseService.js', () => ({
  createModCase: async (c: any) => {
    db.cases.push(c);
    return { ...c, caseNumber: db.cases.length };
  },
}));

const { quarantineMember, releaseMember, holdIfQuarantined, renewQuarantine } =
  await import('../services/quarantineService.js');

const OWNER = '900000000000000000';
const MEMBER = '222222222222222222';
const role = (id: string, position: number, over: any = {}) => ({
  id,
  name: id,
  position,
  managed: false,
  permissions: new PermissionsBitField(over.admin ? PermissionFlagsBits.Administrator : 0n),
  ...over,
});

function setup(memberRoles: any[], over: any = {}) {
  const all = new Map<string, any>([...memberRoles, role('extra', 2)].map((r) => [r.id, r]));
  const guild: any = {
    id: '100000000000000000',
    ownerId: OWNER,
    client: { user: { id: '888888888888888888' } },
    roles: { cache: all },
    members: { me: { roles: { highest: { position: 10 } } }, fetch: async () => member },
  };
  const member: any = {
    id: MEMBER,
    guild,
    user: { bot: false, username: 'sam' },
    roles: {
      cache: new Map(memberRoles.map((r) => [r.id, r])),
      set: vi.fn(async (ids: string[]) => {
        db.order.push('roles');
        member.roles.cache = new Map(ids.map((id) => [id, all.get(id)]));
      }),
      add: vi.fn(async (ids: string[]) => ids.forEach((id) => member.roles.cache.set(id, all.get(id)))),
    },
    timeout: vi.fn(async (ms: number | null) => {
      const stillAdmin = [...member.roles.cache.values()].some((r: any) =>
        r.permissions.has(PermissionFlagsBits.Administrator)
      );
      if (ms && stillAdmin) throw new Error('Missing Permissions');
      db.order.push(ms ? 'timeout' : 'untimeout');
    }),
    ...over,
  };
  return { guild, member };
}

const cfg: any = { core: { language: 'en' } };
const hold = (s: any, over: any = {}) =>
  quarantineMember({
    guild: s.guild,
    cfg,
    member: s.member,
    moderatorId: '3',
    reason: 'hacked',
    source: 'staff',
    ...over,
  });
const staff = { id: '3', isOwner: false, isAdmin: false, highestPosition: 8 };
const admin = { ...staff, isAdmin: true };
const owner = { id: OWNER, isOwner: true, isAdmin: true, highestPosition: 99 };

beforeEach(() => {
  db.quarantines = [];
  db.cases = [];
  db.tasks = [];
  db.order = [];
});

describe('Quarantine', () => {
  it('saves the roles first, then takes them away, then times out', async () => {
    const s = setup([role('mod', 5), role('admin', 7, { admin: true })]);
    expect(await hold(s)).toMatchObject({ ok: true, caseNumber: 1 });
    expect(db.order).toEqual(['saved', 'roles', 'timeout']);
    expect(db.quarantines[0]).toMatchObject({ userId: MEMBER, roleIds: ['mod', 'admin'], active: true });
    expect(db.cases[0]).toMatchObject({ action: 'quarantine', automatic: false });
    expect(db.tasks[0]).toMatchObject({ kind: 'quarantine_renew', targetId: MEMBER });
  });

  it('keeps roles it cannot take away and says when that makes it useless', async () => {
    const s = setup([role('mod', 5), role('boss', 12, { admin: true }), role('booster', 3, { managed: true })]);
    const result = await hold(s);
    expect(s.member.roles.set).toHaveBeenCalledWith(['boss', 'booster'], expect.anything());
    expect(result).toMatchObject({ ok: true, held: false, stuckRoles: ['boss'] });
  });

  it('changes nothing for the owner, bots, or when Discord refuses everything', async () => {
    const s = setup([role('mod', 5)]);
    expect(await hold({ ...s, member: { ...s.member, id: OWNER } })).toEqual({ ok: false, error: 'owner' });
    expect(await hold({ ...s, member: { ...s.member, user: { bot: true } } })).toEqual({ ok: false, error: 'bot' });
    s.member.roles.set = vi.fn(async () => Promise.reject(new Error('no')));
    s.member.timeout = vi.fn(async () => Promise.reject(new Error('no')));
    expect(await hold(s)).toEqual({ ok: false, error: 'refused' });
    expect(db.quarantines).toEqual([]);
    expect(db.cases).toEqual([]);
  });

  it('a second quarantine adds new roles to the same record and makes no second Case', async () => {
    const s = setup([role('mod', 5)]);
    await hold(s);
    s.member.roles.cache.set('extra', s.guild.roles.cache.get('extra'));
    expect(await hold(s)).toEqual({ ok: false, error: 'already' });
    expect(db.quarantines).toHaveLength(1);
    expect(db.quarantines[0].roleIds).toEqual(['mod', 'extra']);
    expect(s.member.roles.cache.size).toBe(0);
    expect(db.cases).toHaveLength(1);
  });

  it('gives the roles back on release, leaving out ones that are gone', async () => {
    const s = setup([role('mod', 5), role('old', 4)]);
    await hold(s);
    s.guild.roles.cache.delete('old');
    expect(await releaseMember({ guild: s.guild, cfg, userId: MEMBER, actor: staff })).toMatchObject({ ok: true });
    expect(s.member.roles.add).toHaveBeenCalledWith(['mod'], expect.anything());
    expect(db.quarantines[0]).toMatchObject({ active: false, releasedBy: '3' });
    expect(db.cases.at(-1)).toMatchObject({ action: 'unquarantine' });
  });

  it('nobody hands out roles above themselves by releasing someone', async () => {
    const s = setup([role('admin', 7, { admin: true })]);
    await hold(s);
    const release = (actor: any) => releaseMember({ guild: s.guild, cfg, userId: MEMBER, actor });
    expect(await release(staff)).toEqual({ ok: false, error: 'role', roleName: 'admin' });
    expect(await release({ ...admin, highestPosition: 7 })).toEqual({ ok: false, error: 'role', roleName: 'admin' });
    expect(await release(admin)).toMatchObject({ ok: true });
    expect(await release(admin)).toEqual({ ok: false, error: 'not_quarantined' });
  });

  it('only the owner releases someone anti-nuke stopped, and nobody releases themselves', async () => {
    const s = setup([role('mod', 5)]);
    await hold(s, { source: 'antinuke' });
    const release = (actor: any) => releaseMember({ guild: s.guild, cfg, userId: MEMBER, actor });
    expect(await release(admin)).toEqual({ ok: false, error: 'owner_only' });
    expect(await release({ ...admin, id: MEMBER })).toEqual({ ok: false, error: 'self' });
    expect(await release(owner)).toMatchObject({ ok: true });
  });

  it('stays after leaving and rejoining, and is renewed before the timeout runs out', async () => {
    const s = setup([role('mod', 5)]);
    expect(await holdIfQuarantined(s.member, cfg)).toBe(false);
    await hold(s);
    s.member.timeout.mockClear();
    expect(await holdIfQuarantined(s.member, cfg)).toBe(true);
    expect(s.member.timeout).toHaveBeenCalledTimes(1);
    db.tasks = [];
    await renewQuarantine(s.guild, MEMBER, cfg);
    expect(s.member.timeout).toHaveBeenCalledTimes(2);
    expect(db.tasks).toHaveLength(1);
  });
});
