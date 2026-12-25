/* eslint-disable @typescript-eslint/no-explicit-any -- a small in-memory Discord server and database */
import { PermissionsBitField } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryModel } from './memoryModel.js';

const db = vi.hoisted(() => ({ subs: [] as any[], rows: [] as any[], cfg: null as any, quarantined: false }));
vi.mock('../db/models/NightNews.js', () => ({
  SubscriberModel: memoryModel(db.subs, () => ({ dmChannelId: null }), ['guildId', 'userId']),
  DeliveryModel: memoryModel(db.rows, () => ({ state: 'waiting' }), ['issueId', 'userId']),
}));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => db.cfg }));
vi.mock('../services/quarantineService.js', () => ({ isQuarantined: async () => db.quarantined }));

const { fitsAudience, isSubscribed, noteRolePicked, noteRoleDropped, subscribe, unsubscribe } =
  await import('../services/nightNewsSubscribers.js');

const G = '100000000000000000';
const NEWS = '300000000000000001';
const EVENTS = '300000000000000002';
const STAFF = '300000000000000003';

function setup(subscriberRoles = [NEWS]) {
  db.cfg = {
    core: { language: 'en' },
    enabledPlugins: { nightnews: true },
    nightNews: { subscriberRoles, confirmText: '' },
  };
  const role = (id: string, position = 1, bits = 0n) => [
    id,
    { id, name: `role-${id.slice(-1)}`, position, managed: false, permissions: new PermissionsBitField(bits) },
  ];
  const guild: any = {
    id: G,
    name: 'Night Town',
    roles: {
      cache: new Map([role(NEWS), role(EVENTS), role(STAFF, 2, PermissionsBitField.Flags.Administrator)] as any),
    },
    members: { me: { roles: { highest: { position: 10 } } }, fetch: async () => member },
  };
  const member: any = { id: '200000000000000001', guild, user: { bot: false }, roles: { cache: new Map() } };
  member.roles.add = vi.fn(async (ids: string | string[]) =>
    [ids].flat().forEach((r) => member.roles.cache.set(r, {}))
  );
  member.roles.remove = vi.fn(async (ids: string | string[]) =>
    [ids].flat().forEach((r) => member.roles.cache.delete(r))
  );
  return { guild, member };
}

beforeEach(() => {
  db.subs.length = 0;
  db.rows.length = 0;
  db.quarantined = false;
});

describe('subscribing to NightNews', () => {
  it('gives the Subscriber Role and remembers the choice', async () => {
    const { member } = setup();
    expect(await subscribe(member, db.cfg, 'button')).toBe('done');
    expect(member.roles.cache.has(NEWS)).toBe(true);
    expect(db.subs).toMatchObject([{ guildId: G, userId: member.id, via: 'button' }]);
    expect(await subscribe(member, db.cfg, 'button')).toBe('already');
    expect(db.subs).toHaveLength(1);
  });

  it('lets someone who already has the role confirm', async () => {
    const { member } = setup();
    member.roles.cache.set(NEWS, {});
    expect(await isSubscribed(member, db.cfg)).toBe(false);
    expect(await subscribe(member, db.cfg, 'command')).toBe('done');
    expect(member.roles.add).not.toHaveBeenCalled();
    expect(await isSubscribed(member, db.cfg)).toBe(true);
  });

  it('gives exactly the chosen roles, and only Subscriber Roles', async () => {
    const { member } = setup([NEWS, EVENTS]);
    await subscribe(member, db.cfg, 'button', [NEWS]);
    await subscribe(member, db.cfg, 'button', [EVENTS, STAFF]);
    expect([...member.roles.cache.keys()]).toEqual([EVENTS]);
  });

  it('refuses when the role cannot be given', async () => {
    const { member } = setup([STAFF]);
    expect(await subscribe(member, db.cfg, 'button')).toBe('cannot_give');
    const second = setup();
    db.quarantined = true;
    expect(await subscribe(second.member, db.cfg, 'button')).toBe('cannot_give');
    db.quarantined = false;
    second.member.roles.add = async () => Promise.reject(new Error('Missing Permissions'));
    expect(await subscribe(second.member, db.cfg, 'button')).toBe('cannot_give');
    db.cfg.enabledPlugins.nightnews = false;
    expect(await subscribe(second.member, db.cfg, 'button')).toBe('off');
    expect(db.subs).toEqual([]);
  });

  it('works without any Subscriber Role', async () => {
    const { member } = setup([]);
    expect(await subscribe(member, db.cfg, 'button')).toBe('done');
    expect(await isSubscribed(member, db.cfg)).toBe(true);
  });

  it('stops at once, also for an Issue that is being sent', async () => {
    const { guild, member } = setup();
    await subscribe(member, db.cfg, 'button');
    db.rows.push(
      { guildId: G, userId: member.id, issueId: 'a', state: 'waiting' },
      { guildId: G, userId: member.id, issueId: 'b', state: 'sent' },
      { guildId: '9', userId: member.id, issueId: 'c', state: 'waiting' }
    );
    expect(await unsubscribe(guild, member.id, db.cfg)).toBe(true);
    expect(member.roles.cache.size).toBe(0);
    expect(db.subs).toEqual([]);
    expect(db.rows.map((r) => r.state)).toEqual(['skipped', 'sent', 'waiting']);
    expect(await unsubscribe(guild, member.id, db.cfg)).toBe(false);
  });
});

describe('Subscriber Roles from Reaction Roles', () => {
  it('counts only when the panel said that the role means DMs', async () => {
    const { member } = setup();
    expect(await noteRolePicked(member, NEWS, [], db.cfg)).toBe('ask');
    expect(db.subs).toEqual([]);
    expect(await noteRolePicked(member, NEWS, [NEWS], db.cfg)).toBe('subscribed');
    expect(db.subs).toMatchObject([{ via: 'reaction_roles' }]);
  });

  it('has nothing to do with other roles, or while the plugin is off', async () => {
    const { member } = setup();
    expect(await noteRolePicked(member, EVENTS, [EVENTS], db.cfg)).toBe('other');
    db.cfg.enabledPlugins.nightnews = false;
    expect(await noteRolePicked(member, NEWS, [NEWS], db.cfg)).toBe('other');
    expect(db.subs).toEqual([]);
  });

  it('ends the subscription with the last Subscriber Role', async () => {
    const { member } = setup([NEWS, EVENTS]);
    await subscribe(member, db.cfg, 'button', [NEWS, EVENTS]);
    member.roles.cache.delete(NEWS);
    await noteRoleDropped(member, NEWS, db.cfg);
    expect(db.subs).toHaveLength(1);
    await noteRoleDropped(member, EVENTS, db.cfg);
    expect(db.subs).toEqual([]);
  });
});

describe('who an Issue is for', () => {
  const holds = (member: any, ...roles: string[]) => roles.forEach((r) => member.roles.cache.set(r, {}));
  const all = { kind: 'all' as const, requiredRoles: [], excludedRoles: [] };

  it('needs a Subscriber Role that staff have not taken away', () => {
    const { member } = setup();
    expect(fitsAudience(member, all, db.cfg)).toBe(false);
    holds(member, NEWS);
    expect(fitsAudience(member, all, db.cfg)).toBe(true);
  });

  it('follows the roles of the Issue', () => {
    const { member } = setup();
    holds(member, NEWS);
    const only = { kind: 'roles' as const, requiredRoles: [EVENTS], excludedRoles: [] };
    expect(fitsAudience(member, only, db.cfg)).toBe(false);
    holds(member, EVENTS);
    expect(fitsAudience(member, only, db.cfg)).toBe(true);
    expect(fitsAudience(member, { ...all, excludedRoles: [EVENTS] }, db.cfg)).toBe(false);
    // The list is kept when staff switch back to everyone, but it does not count then.
    expect(fitsAudience(member, { ...all, requiredRoles: [STAFF] }, db.cfg)).toBe(true);
  });
});
