/* eslint-disable @typescript-eslint/no-explicit-any -- a small in-memory Discord server and database */
import { PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ people: [] as any[], cfg: null as any }));
const matches = (doc: any, filter: any): boolean =>
  Object.entries(filter).every(([key, want]: [string, any]) => {
    if (key === '$or') return want.some((f: any) => matches(doc, f));
    if (key === '$nor') return !want.some((f: any) => matches(doc, f));
    const value = doc[key];
    if (want && typeof want === 'object' && !(want instanceof Date)) {
      if ('$gt' in want) return value > want.$gt;
      if ('$gte' in want) return value >= want.$gte;
      if ('$lte' in want) return value !== null && value <= want.$lte;
      if ('$in' in want) return want.$in.includes(value);
    }
    return value === want;
  });
vi.mock('../db/models/Events.js', () => {
  const find = (f: any) => {
    let list = db.people.filter((p) => matches(p, f));
    const chain: any = {
      sort: () => ((list = [...list].sort((a, b) => a.month - b.month || a.day - b.day)), chain),
      limit: (n: number) => ((list = list.slice(0, n)), chain),
      lean: async () => structuredClone(list),
    };
    return chain;
  };
  return {
    BirthdayModel: {
      find,
      findOne: (f: any) => ({ lean: async () => db.people.find((p) => matches(p, f)) ?? null }),
      findOneAndDelete: (f: any) => ({
        lean: async () => {
          const doc = db.people.find((p) => matches(p, f)) ?? null;
          db.people = db.people.filter((p) => p !== doc);
          return doc;
        },
      }),
      updateOne: async (f: any, u: any, o: any) => {
        let doc = db.people.find((p) => matches(p, f));
        if (!doc && o?.upsert) db.people.push((doc = { ...f, celebratedAt: null, roleId: null, roleUntil: null }));
        if (doc) Object.assign(doc, u.$set);
      },
    },
    GiveawayModel: {},
    GiveawayEntryModel: {},
    InviteJoinModel: {},
  };
});
vi.mock('../services/guildConfigCache.js', () => ({
  getGuildConfig: async () => db.cfg,
  updateGuildConfig: async (_id: string, u: any) => Object.assign(db.cfg, u.$set),
}));

const G = '100000000000000000';
const ROLE = '300000000000000001';
const BOSS = '300000000000000002';
const id = (n: number) => `2000000000000000${String(n).padStart(2, '0')}`;
let service: typeof import('../services/birthdayService.js');

function setup(birthdays: any = {}) {
  db.cfg = {
    core: { language: 'en' },
    enabledPlugins: { birthdays: true },
    birthdays: {
      channelId: 'c',
      roleId: ROLE,
      hour: 9,
      timeZone: 'Asia/Riyadh',
      message: { mode: 'text', content: 'Happy birthday, {user}!' },
      ...birthdays,
    },
  };
  const members = new Map<string, any>();
  const sent: any[] = [];
  const role = (rid: string, bits = 0n) => ({
    id: rid,
    name: rid,
    position: 1,
    permissions: new PermissionsBitField(bits),
  });
  const guild: any = {
    id: G,
    name: 'Town',
    available: true,
    roles: {
      cache: new Map([
        [ROLE, role(ROLE)],
        [BOSS, role(BOSS, P.Administrator)],
      ]),
    },
    channels: { fetch: async () => ({ isTextBased: () => true, send: async (b: any) => void sent.push(b) }) },
    members: {
      me: { roles: { highest: { position: 9 } } },
      fetch: async (u: string) => members.get(u) ?? Promise.reject(new Error('Unknown Member')),
    },
  };
  const join = (n: number, day: number, month: number) => {
    const roles = new Set<string>();
    const m: any = {
      id: id(n),
      guild,
      displayAvatarURL: () => null,
      user: { username: `user${n}` },
      has: roles,
      roles: {
        add: vi.fn(async (r: string) => void roles.add(r)),
        remove: vi.fn(async (r: string) => void roles.delete(r)),
      },
    };
    members.set(m.id, m);
    db.people.push({ guildId: G, userId: m.id, day, month, celebratedAt: null, roleId: null, roleUntil: null });
    return m;
  };
  const client: any = { guilds: { cache: new Map([[G, guild]]) } };
  return { guild, client, sent, join, members };
}
/** 9:00 in Riyadh is 6:00 UTC. */
const at = (iso: string) => new Date(iso);

beforeEach(async () => {
  db.people = [];
  vi.resetModules();
  service = await import('../services/birthdayService.js');
});

describe('a birthday', () => {
  it('is celebrated at the chosen hour in the time zone of the server, once', async () => {
    const s = setup();
    const sara = s.join(1, 25, 12);
    s.join(2, 24, 12);
    await service.runBirthdays(s.client, at('2026-12-25T05:59:00Z'));
    expect(s.sent).toEqual([]);
    await service.runBirthdays(s.client, at('2026-12-25T06:00:00Z'));
    await service.runBirthdays(s.client, at('2026-12-25T06:01:00Z'));
    await service.runBirthdays(s.client, at('2026-12-25T18:00:00Z'));
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]).toMatchObject({ content: `Happy birthday, <@${id(1)}>!`, allowedMentions: { users: [id(1)] } });
    expect(sara.has.has(ROLE)).toBe(true);
  });

  it('is caught up later the same day when NightBot was offline', async () => {
    const s = setup();
    s.join(1, 25, 12);
    await service.runBirthdays(s.client, at('2026-12-25T19:30:00Z'));
    expect(s.sent).toHaveLength(1);
  });

  it('on 29 February is celebrated every year', async () => {
    const s = setup();
    s.join(1, 29, 2);
    await service.runBirthdays(s.client, at('2027-02-28T08:00:00Z'));
    expect(s.sent).toHaveLength(1);
    await service.runBirthdays(s.client, at('2028-02-28T08:00:00Z'));
    expect(s.sent).toHaveLength(1);
    await service.runBirthdays(s.client, at('2028-02-29T08:00:00Z'));
    expect(s.sent).toHaveLength(2);
  });

  it('moved to another day gets no second message in the same year', async () => {
    const s = setup();
    s.join(1, 25, 12);
    await service.runBirthdays(s.client, at('2026-12-25T08:00:00Z'));
    await service.setBirthday(G, id(1), { day: 26, month: 12 });
    await service.runBirthdays(s.client, at('2026-12-26T08:00:00Z'));
    expect(s.sent).toHaveLength(1);
    await service.runBirthdays(s.client, at('2027-12-26T08:00:00Z'));
    expect(s.sent).toHaveLength(2);
  });

  it('shared on the day itself, after the others were congratulated, is celebrated right away, once', async () => {
    const s = setup();
    s.join(1, 25, 12);
    const omar = s.join(2, 1, 1);
    const noon = at('2026-12-25T09:00:00Z');
    await service.celebrateIfToday(s.guild, db.cfg, id(2), noon);
    expect(s.sent).toEqual([]);
    await service.runBirthdays(s.client, noon);
    await service.setBirthday(G, id(2), { day: 25, month: 12 });
    await service.celebrateIfToday(s.guild, db.cfg, id(2), noon);
    await service.celebrateIfToday(s.guild, db.cfg, id(2), noon);
    expect(s.sent.map((m) => m.content)).toEqual([`Happy birthday, <@${id(1)}>!`, `Happy birthday, <@${id(2)}>!`]);
    expect(omar.has.has(ROLE)).toBe(true);
  });

  it('of someone who is not here any more is skipped', async () => {
    const s = setup();
    s.join(1, 25, 12);
    s.members.clear();
    await service.runBirthdays(s.client, at('2026-12-25T08:00:00Z'));
    expect(s.sent).toEqual([]);
  });
});

describe('the birthday role', () => {
  it('goes away after a day, also when the plugin is off by then', async () => {
    const s = setup();
    const sara = s.join(1, 25, 12);
    await service.runBirthdays(s.client, at('2026-12-25T06:00:00Z'));
    db.cfg.enabledPlugins.birthdays = false;
    await service.endBirthdayRoles(s.client, at('2026-12-26T05:59:00Z'));
    expect(sara.has.has(ROLE)).toBe(true);
    await service.endBirthdayRoles(s.client, at('2026-12-26T06:00:00Z'));
    expect(sara.has.has(ROLE)).toBe(false);
    expect(db.people[0]).toMatchObject({ roleId: null, roleUntil: null });
  });

  it('goes away at once when the member deletes the birthday', async () => {
    const s = setup();
    const sara = s.join(1, 25, 12);
    await service.runBirthdays(s.client, at('2026-12-25T06:00:00Z'));
    expect(await service.removeBirthday(s.guild, id(1), db.cfg)).toBe(true);
    expect(sara.has.has(ROLE)).toBe(false);
    expect(db.people).toEqual([]);
    expect(await service.removeBirthday(s.guild, id(1), db.cfg)).toBe(false);
  });

  it('is never a powerful one', async () => {
    const s = setup({ roleId: BOSS });
    const sara = s.join(1, 25, 12);
    await service.runBirthdays(s.client, at('2026-12-25T06:00:00Z'));
    expect(sara.roles.add).not.toHaveBeenCalled();
    expect(s.sent).toHaveLength(1);
  });
});

describe('the next birthdays', () => {
  it('start today and go over the end of the year', async () => {
    const s = setup();
    vi.useFakeTimers({ now: at('2026-12-25T12:00:00Z') });
    s.join(1, 1, 1);
    s.join(2, 24, 12);
    s.join(3, 25, 12);
    s.join(4, 31, 12);
    const next = await service.nextBirthdays(G, 'Asia/Riyadh', 3);
    vi.useRealTimers();
    expect(next.map((b) => b.userId)).toEqual([id(3), id(4), id(1)]);
  });
});
