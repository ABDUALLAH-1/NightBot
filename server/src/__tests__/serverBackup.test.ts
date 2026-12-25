/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord objects */
import { ChannelType } from 'discord.js';
import { describe, expect, it } from 'vitest';
import {
  packSnapshot,
  placeRoles,
  planRestore,
  unpackSnapshot,
  type CurrentServer,
  type SavedChannel,
  type SavedRole,
  type ServerSnapshot,
} from '../services/serverSnapshot.js';

const G = 'g';
const role = (id: string, position: number, over: Partial<SavedRole> = {}): SavedRole => ({
  id,
  name: id,
  position,
  color: 0,
  hoist: false,
  mentionable: false,
  permissions: '0',
  managed: false,
  ...over,
});
const channel = (id: string, over: Partial<SavedChannel> = {}): SavedChannel => ({
  id,
  name: id,
  type: ChannelType.GuildText,
  parentId: null,
  position: 0,
  overwrites: [],
  options: {},
  ...over,
});
const allow = (id: string, type = 0) => ({ id, type, allow: '1024', deny: '0' });
const snapshot = (roles: SavedRole[], channels: SavedChannel[]): ServerSnapshot => ({
  version: 1,
  server: { name: 'Town' } as any,
  roles: [role(G, 0, { name: '@everyone' }), ...roles],
  channels,
});
/** The server as it is right after the snapshot. */
const today = (s: ServerSnapshot): CurrentServer => ({
  guildId: G,
  roles: s.roles.map(({ id, name, managed }) => ({ id, name, managed })),
  channels: s.channels.map(({ id, name, type, parentId, overwrites }) => ({
    id,
    name,
    type,
    parentId,
    overwriteIds: overwrites.map((o) => o.id),
  })),
});
const without = (s: CurrentServer, ...ids: string[]): CurrentServer => ({
  ...s,
  roles: s.roles.filter((r) => !ids.includes(r.id)),
  channels: s.channels
    .filter((c) => !ids.includes(c.id))
    .map((c) => ({ ...c, overwriteIds: c.overwriteIds.filter((id) => !ids.includes(id)) })),
});

const town = snapshot(
  [role('mod', 2), role('member', 1), role('bot', 3, { managed: true })],
  [
    channel('rules', { parentId: 'info', position: 1, overwrites: [allow('mod'), allow(G)] }),
    channel('info', { type: ChannelType.GuildCategory }),
    channel('chat', { position: 2, overwrites: [allow('member'), allow('u1', 1)] }),
  ]
);

describe('planning a restore', () => {
  it('finds nothing to do when nothing is missing', () => {
    const plan = planRestore(town, today(town));
    expect([plan.roles, plan.channels, plan.overwrites]).toEqual([[], [], []]);
  });

  it('lists what is missing, lowest role and categories first, and leaves bot roles to Discord', () => {
    const plan = planRestore(town, without(today(town), 'mod', 'member', 'bot', 'rules', 'info'));
    expect(plan.roles.map((r) => r.id)).toEqual(['member', 'mod']);
    expect(plan.channels.map((c) => c.id)).toEqual(['info', 'rules']);
  });

  it('puts the permissions of a lost role back on channels that still exist', () => {
    const plan = planRestore(town, without(today(town), 'member'));
    expect(plan.overwrites).toEqual([{ channelId: 'chat', channelName: 'chat', overwrite: allow('member') }]);
  });

  it('restoring twice creates nothing twice, although everything has a new id', () => {
    const after: CurrentServer = {
      guildId: G,
      roles: [
        { id: G, name: '@everyone', managed: false },
        { id: 'new-mod', name: 'mod', managed: false },
        { id: 'new-member', name: 'member', managed: false },
      ],
      channels: [
        { id: 'new-info', name: 'info', type: ChannelType.GuildCategory, parentId: null, overwriteIds: [] },
        { id: 'new-rules', name: 'rules', type: 0, parentId: 'new-info', overwriteIds: ['new-mod', G] },
        { id: 'new-chat', name: 'chat', type: 0, parentId: null, overwriteIds: ['new-member', 'u1'] },
      ],
    };
    const plan = planRestore(town, after);
    expect([plan.roles, plan.channels, plan.overwrites]).toEqual([[], [], []]);
    expect(plan.roleIds.get('mod')).toBe('new-mod');
  });

  it('two channels with one name are two channels, and the same name elsewhere is another channel', () => {
    const twins = snapshot(
      [],
      [
        channel('a', { type: ChannelType.GuildCategory }),
        channel('b', { type: ChannelType.GuildCategory }),
        channel('1', { name: 'chat', parentId: 'a' }),
        channel('2', { name: 'chat', parentId: 'a' }),
        channel('3', { name: 'chat', parentId: 'b' }),
      ]
    );
    expect(planRestore(twins, without(today(twins), '1', '3')).channels.map((c) => c.id)).toEqual(['1', '3']);
  });
});

describe('role order', () => {
  it('puts a role back above the one that was below it', () => {
    const saved = [role('low', 1), role('mid', 2), role('high', 3)];
    const ids = new Map([
      ['low', 'low'],
      ['mid', 'new-mid'],
      ['high', 'high'],
    ]);
    expect(placeRoles(saved, ['new-mid', 'low', 'added-later', 'high'], ids, ['new-mid'])).toEqual([
      'low',
      'new-mid',
      'added-later',
      'high',
    ]);
  });

  it('rebuilds the whole order when every role is gone', () => {
    const saved = [role('c', 3), role('a', 1), role('b', 2)];
    const ids = new Map(['a', 'b', 'c'].map((id) => [id, `new-${id}`]));
    const made = ['new-a', 'new-b', 'new-c'];
    expect(placeRoles(saved, ['new-c', 'new-b', 'new-a'], ids, made)).toEqual(made);
  });
});

it('a packed copy is much smaller and comes back unchanged', () => {
  const big = snapshot(
    Array.from({ length: 100 }, (_, i) => role(`r${i}`, i + 1)),
    Array.from({ length: 300 }, (_, i) => channel(`c${i}`, { overwrites: [allow('r1'), allow('r2'), allow(G)] }))
  );
  const packed = packSnapshot(big);
  expect(packed.length).toBeLessThan(JSON.stringify(big).length / 8);
  expect(unpackSnapshot(packed)).toEqual(big);
  expect(unpackSnapshot({ buffer: new Uint8Array(packed) })).toEqual(big);
});
