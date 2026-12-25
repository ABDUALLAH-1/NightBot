/* eslint-disable @typescript-eslint/no-explicit-any -- a small in-memory Discord server and database */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findUsedInvites, type KnownInvite } from '../services/inviteDiff.js';

const db = vi.hoisted(() => ({ joins: new Map<string, any>(), cfg: null as any, alerts: [] as any[] }));
vi.mock('../db/models/Events.js', () => ({
  InviteJoinModel: {
    updateOne: async (f: any, u: any, o: any) => {
      const doc = db.joins.get(f.userId);
      if (doc) Object.assign(doc, u.$set);
      else if (o?.upsert) db.joins.set(f.userId, { ...f, ...u.$set });
    },
    findOne: (f: any) => ({
      lean: async () => {
        const doc = db.joins.get(f.userId);
        return doc && (!f.status || doc.status === f.status) ? structuredClone(doc) : null;
      },
    }),
    countDocuments: async (f: any) =>
      [...db.joins.values()].filter((j) => j.inviterId === f.inviterId && j.status === f.status).length,
    aggregate: async ([{ $match }]: any[]) => {
      const counts = new Map<string, number>();
      for (const j of db.joins.values()) {
        if (j.inviterId === $match.inviterId) counts.set(j.status, (counts.get(j.status) ?? 0) + 1);
      }
      return [...counts].map(([_id, count]) => ({ _id, count }));
    },
  },
}));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => db.cfg }));
vi.mock('../services/securityAlerts.js', () => ({
  ALERT_COLORS: {},
  postAlert: async (_g: any, _c: any, alert: any) => void db.alerts.push(alert.description),
}));

const DAY = 86_400_000;
const SARA = '200000000000000001';
const OMAR = '200000000000000002';
let tracker: typeof import('../services/inviteTracker.js');

function setup() {
  db.cfg = {
    core: { language: 'en' },
    enabledPlugins: { 'invite-tracker': true },
    inviteTracker: { logChannelId: 'log', minAccountDays: 7 },
  };
  const invites = new Map<string, any>();
  const invite = (code: string, inviterId: string, uses = 0, maxUses = 0) => {
    const i = { code, uses, maxUses, inviterId, guild: { id: 'g' } };
    invites.set(code, i);
    return i;
  };
  const guild: any = {
    id: 'g',
    available: true,
    vanityURLCode: null,
    invites: {
      fetch: vi.fn(async () => {
        await new Promise((r) => setTimeout(r, 1));
        return new Map([...invites].map(([code, i]) => [code, { ...i }]));
      }),
    },
    client: { users: { fetch: async (u: string) => ({ username: u === SARA ? 'sara' : 'omar' }) } },
  };
  const client: any = { guilds: { cache: new Map([['g', guild]]) } };
  let n = 0;
  const member = (over: any = {}) => {
    const uid = over.id ?? `new${++n}`;
    const user = { bot: false, username: uid, createdTimestamp: Date.now() - 100 * DAY, ...over };
    return { id: uid, guild, user } as any;
  };
  const join = async (code: string | null, over: any = {}) => {
    if (code) invites.get(code)!.uses++;
    const m = member(over);
    await tracker.noteInvite(m, db.cfg);
    return m;
  };
  return { guild, client, invites, invite, member, join };
}
const inviterOf = (m: any) => db.joins.get(m.id)?.inviterId;

beforeEach(async () => {
  db.joins.clear();
  db.alerts = [];
  vi.resetModules();
  tracker = await import('../services/inviteTracker.js');
});

describe('comparing the counts', () => {
  const known = (uses: number, over: Partial<KnownInvite> = {}): KnownInvite => ({
    uses,
    maxUses: 0,
    inviterId: 'x',
    ...over,
  });

  it('finds the invite that was used, however often', () => {
    const before = new Map([
      ['a', known(1)],
      ['b', known(5)],
    ]);
    const after = new Map([
      ['a', known(3)],
      ['b', known(5)],
      ['c', known(1)],
    ]);
    expect(findUsedInvites(before, after).map((u) => u.code)).toEqual(['a', 'a', 'c']);
  });

  it('finds an invite that disappeared with its last use, but not one that staff deleted', () => {
    const after = new Map<string, KnownInvite>();
    expect(findUsedInvites(new Map([['once', known(0, { maxUses: 1 })]]), after)).toHaveLength(1);
    expect(findUsedInvites(new Map([['five', known(2, { maxUses: 5 })]]), after)).toEqual([]);
    expect(findUsedInvites(new Map([['old', known(0, { maxUses: 1, deletedAt: 1000 })]]), after, 60_000)).toEqual([]);
  });
});

describe('the Invite Tracker', () => {
  it('knows who invited whom, also when several people join at once', async () => {
    const s = setup();
    s.invite('a', SARA);
    s.invite('b', OMAR);
    await tracker.prepareInvites(s.client);
    expect(inviterOf(await s.join('a'))).toBe(SARA);
    s.invites.get('a').uses += 2;
    s.invites.get('b').uses += 1;
    const three = [s.member(), s.member(), s.member()];
    await Promise.all(three.map((m) => tracker.noteInvite(m, db.cfg)));
    expect(three.map(inviterOf).sort()).toEqual([SARA, SARA, OMAR].sort());
  });

  it('gives credit only once the member is let in, and takes it away when they leave', async () => {
    const s = setup();
    s.invite('a', SARA);
    await tracker.prepareInvites(s.client);
    const m = await s.join('a');
    expect(await tracker.inviteStats('g', SARA)).toEqual({ counted: 0, left: 0, fake: 0 });
    expect(await tracker.creditInvite(m, db.cfg)).toEqual({
      code: 'a',
      inviterId: SARA,
      inviterName: 'sara',
      credits: 1,
    });
    expect(await tracker.creditInvite(m, db.cfg)).toBeNull();
    await tracker.endInvite('g', m.id);
    expect(await tracker.inviteStats('g', SARA)).toEqual({ counted: 0, left: 1, fake: 0 });
    const again = await s.join('a', { id: m.id });
    await tracker.creditInvite(again, db.cfg);
    expect(await tracker.inviteStats('g', SARA)).toEqual({ counted: 1, left: 0, fake: 0 });
  });

  it('does not count new accounts, bots, or people who invite themselves', async () => {
    const s = setup();
    s.invite('a', SARA);
    await tracker.prepareInvites(s.client);
    await tracker.creditInvite(await s.join('a', { createdTimestamp: Date.now() - 6 * DAY }), db.cfg);
    await tracker.creditInvite(await s.join('a', { id: SARA }), db.cfg);
    expect(await tracker.inviteStats('g', SARA)).toEqual({ counted: 0, left: 0, fake: 2 });
    expect(db.alerts[0]).toContain('only 6 days old');
    expect(db.alerts[1]).toContain('invited themselves');
    await s.join(null, { id: 'bot', bot: true });
    expect(db.joins.has('bot')).toBe(false);
  });

  it('does not guess after a raid, a lost connection, or being switched off', async () => {
    const s = setup();
    s.invite('a', SARA);
    await tracker.prepareInvites(s.client);
    for (const interrupt of [
      async () => tracker.forgetInviteCounts('g'),
      async () => tracker.forgetInviteCounts(),
      async () => {
        db.cfg.enabledPlugins['invite-tracker'] = false;
        await tracker.prepareInvites(s.client);
        db.cfg.enabledPlugins['invite-tracker'] = true;
      },
    ]) {
      await interrupt();
      s.invites.get('a').uses += 20;
      expect(inviterOf(await s.join('a'))).toBeNull();
      expect(inviterOf(await s.join('a'))).toBe(SARA);
    }
  });

  it('sees invites made and used right after each other, and an invite used for the last time', async () => {
    const s = setup();
    await tracker.prepareInvites(s.client);
    const once = s.invite('once', OMAR, 0, 1);
    tracker.onInviteCreated(once as any);
    s.invites.delete('once');
    tracker.onInviteDeleted(once as any);
    expect(inviterOf(await s.join(null))).toBe(OMAR);
    s.invite('fresh', SARA);
    expect(inviterOf(await s.join('fresh'))).toBe(SARA);
  });

  it('knows the server address, and says when it does not know', async () => {
    const s = setup();
    await tracker.prepareInvites(s.client);
    const m = await s.join(null);
    expect(await tracker.creditInvite(m, db.cfg)).toMatchObject({ code: null, inviterId: null });
    expect(db.alerts[0]).toContain('could not tell');
    s.guild.vanityURLCode = 'town';
    const v = await s.join(null);
    expect(await tracker.creditInvite(v, db.cfg)).toMatchObject({ code: 'town', inviterId: null });
  });

  it('keeps working, without guessing, when NightBot may not see invites, and does not ask all the time', async () => {
    const s = setup();
    s.guild.invites.fetch.mockRejectedValue(new Error('Missing Permissions'));
    const now = Date.now();
    await tracker.prepareInvites(s.client, now);
    await tracker.prepareInvites(s.client, now + 60_000);
    expect(s.guild.invites.fetch).toHaveBeenCalledTimes(1);
    expect(inviterOf(await s.join(null))).toBeNull();
  });
});
