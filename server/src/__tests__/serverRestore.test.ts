/* eslint-disable @typescript-eslint/no-explicit-any -- a small in-memory Discord server */
import { ChannelType, PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  docs: [] as any[],
  enabled: [] as string[],
  id: 0,
  moved: new Map<string, string>(),
}));
vi.mock('../services/idRemap.js', () => ({
  remapStoredIds: async (_guild: string, ids: Map<string, string>) => void (db.moved = ids),
}));
const tickets = vi.hoisted(() => ({ open: new Set<string>(), voice: [] as string[] }));
vi.mock('../services/ticketService.js', () => ({ openTicketChannelIds: async () => tickets.open }));
vi.mock('../services/tempVoice.js', () => ({ tempVoiceIds: async () => tickets.voice }));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => ({ core: { language: 'en' } }) }));
vi.mock('../db/models/GuildConfig.js', () => ({
  GuildConfigModel: { find: () => ({ select: () => ({ lean: async () => db.enabled.map((_id) => ({ _id })) }) }) },
}));
vi.mock('../db/models/Security.js', () => ({
  ServerBackupModel: {
    create: async (d: any) => {
      const doc = { ...d, _id: ++db.id, createdAt: new Date(Date.now() + db.id) };
      db.docs.push(doc);
      return { toObject: () => doc };
    },
    find: (q: any) => {
      let list = db.docs.filter((d) => d.guildId === q.guildId && (!q.kind || d.kind === q.kind));
      const chain: any = {
        sort: () => ((list = [...list].sort((a, b) => b.createdAt - a.createdAt)), chain),
        skip: (n: number) => ((list = list.slice(n)), chain),
        select: () => chain,
        lean: async () => list,
      };
      return chain;
    },
    deleteMany: async (q: any) => void (db.docs = db.docs.filter((d) => !q._id.$in.includes(d._id))),
    distinct: async () => [...new Set(db.docs.filter((d) => d.kind === 'daily').map((d) => d.guildId))],
  },
}));

const { createBackup, getRestoreJob, previewRestore, runDailyBackups, startRestore } =
  await import('../services/serverBackup.js');
const { takeSnapshot } = await import('../services/serverSnapshot.js');

const G = '100000000000000000';
let nextGuild = 0;

/** A Discord server that lives in memory and refuses what Discord refuses. */
function fakeServer(botPermissions = P.Administrator) {
  let nextId = 1;
  const id = `${G}${nextGuild++}`;
  const roles = new Map<string, any>();
  const channels = new Map<string, any>();
  const calls: string[] = [];
  const refuse = new Set<string>();
  const addRole = (o: any) => {
    const role = {
      color: 0,
      hoist: false,
      mentionable: false,
      managed: false,
      id: o.id ?? `r${nextId++}`,
      ...o,
      position: o.position ?? 1,
      permissions: new PermissionsBitField(o.permissions ?? 0n),
    };
    roles.set(role.id, role);
    return role;
  };
  const addChannel = (o: any) => {
    const channel = {
      id: `c${nextId++}`,
      ...o,
      type: o.type ?? ChannelType.GuildText,
      parentId: o.parent ?? null,
      rawPosition: o.position ?? 0,
      isThread: () => false,
      permissionOverwrites: {
        cache: new Map(
          (o.permissionOverwrites ?? []).map((w: any) => [
            w.id,
            { id: w.id, type: w.type ?? 0, allow: { bitfield: BigInt(w.allow) }, deny: { bitfield: BigInt(w.deny) } },
          ])
        ),
      },
    };
    channels.set(channel.id, channel);
    return channel;
  };
  addRole({ id, name: '@everyone', position: 0 });
  const bot = addRole({ id: 'bot', name: 'NightBot', position: 50, managed: true });
  const guild: any = {
    id,
    name: 'Town',
    available: true,
    verificationLevel: 1,
    maximumBitrate: 96_000,
    systemChannelId: null,
    afkChannelId: null,
    members: {
      me: { permissions: new PermissionsBitField(botPermissions), roles: { highest: bot } },
      fetch: async (u: string) => (u === 'here' ? {} : Promise.reject(new Error('Unknown Member'))),
    },
    roles: {
      cache: roles,
      fetch: async () => roles,
      create: async (o: any) => {
        calls.push(`role ${o.name}`);
        return addRole({ ...o, position: 1 });
      },
      setPositions: async (list: any[]) => list.forEach(({ role, position }) => (roles.get(role).position = position)),
    },
    channels: {
      cache: channels,
      fetch: async () => channels,
      create: async (o: any) => {
        if (refuse.has(o.name)) throw new Error('Missing Permissions');
        if (o.type === ChannelType.GuildForum) throw new Error('No forums here');
        calls.push(`channel ${o.name}`);
        return addChannel(o);
      },
    },
    edit: async (o: any) => void calls.push(`edit ${Object.keys(o).sort().join()}`),
    client: { rest: { put: async (route: string, o: any) => void calls.push(`put ${route} ${o.body.allow}`) } },
  };
  return { guild, roles, channels, calls, refuse, addRole, addChannel };
}

const finish = async (guild: any) => {
  await vi.waitFor(() => expect(getRestoreJob(guild.id)?.state).toBe('done'));
  return getRestoreJob(guild.id)!;
};

function town(botPermissions?: bigint) {
  const s = fakeServer(botPermissions);
  const member = s.addRole({ name: 'Member', position: 1, permissions: P.SendMessages });
  const mod = s.addRole({ name: 'Mod', position: 2, permissions: P.BanMembers | P.KickMembers, color: 5 });
  const info = s.addChannel({ name: 'Info', type: ChannelType.GuildCategory });
  const rules = s.addChannel({
    name: 'rules',
    parent: info.id,
    topic: 'Read me',
    permissionOverwrites: [
      { id: mod.id, allow: P.ManageMessages, deny: 0 },
      { id: 'here', type: 1, allow: P.ViewChannel, deny: 0 },
      { id: 'gone', type: 1, allow: P.ViewChannel, deny: 0 },
    ],
  });
  const chat = s.addChannel({ name: 'chat', permissionOverwrites: [{ id: member.id, allow: P.ViewChannel, deny: 0 }] });
  const forum = s.addChannel({ name: 'ideas', type: ChannelType.GuildForum });
  s.guild.systemChannelId = rules.id;
  return { ...s, member, mod, info, rules, chat, forum };
}

beforeEach(() => {
  db.docs = [];
  db.enabled = [];
});

describe('restoring a server', () => {
  it('rebuilds roles, order, channels, permissions, and the system channel after a nuke', async () => {
    const s = town();
    const copy = await takeSnapshot(s.guild);
    for (const r of [s.member, s.mod]) s.roles.delete(r.id);
    for (const c of [s.info, s.rules, s.forum]) s.channels.delete(c.id);
    s.chat.permissionOverwrites.cache.clear();
    s.guild.systemChannelId = null;

    expect(await previewRestore(s.guild, copy)).toMatchObject({ roles: ['Member', 'Mod'], permissions: 1 });
    await startRestore(s.guild, copy, false);
    const job = await finish(s.guild);
    expect(job.failed).toEqual([]);
    expect(job.done).toBe(job.total);

    const byName = (map: Map<string, any>, name: string) => [...map.values()].find((x) => x.name === name);
    const mod = byName(s.roles, 'Mod');
    expect([byName(s.roles, 'Member').position, mod.position]).toEqual([1, 2]);
    expect(mod.color).toBe(5);
    const rules = byName(s.channels, 'rules');
    expect(rules).toMatchObject({ topic: 'Read me', parentId: byName(s.channels, 'Info').id });
    // The member who left is skipped, and the role has its new id.
    expect([...rules.permissionOverwrites.cache.keys()]).toEqual([mod.id, 'here']);
    expect(byName(s.channels, 'ideas').type).toBe(ChannelType.GuildText);
    expect(s.calls.some((c) => c.startsWith(`put /channels/${s.chat.id}/permissions/`))).toBe(true);
    expect(s.calls.at(-1)).toBe('edit reason,systemChannel');
    // NightBot's own settings follow to the new ids.
    expect(db.moved.get(s.mod.id)).toBe(mod.id);
    expect(db.moved.get(s.rules.id)).toBe(rules.id);
  });

  it('changes nothing in a healthy server, and creates nothing the second time', async () => {
    const s = town();
    const copy = await takeSnapshot(s.guild);
    await startRestore(s.guild, copy, false);
    await finish(s.guild);
    expect(s.calls).toEqual([]);

    s.channels.delete(s.rules.id);
    s.roles.delete(s.mod.id);
    s.guild.systemChannelId = 'other';
    await startRestore(s.guild, copy, false);
    await finish(s.guild);
    s.calls.length = 0;
    await startRestore(s.guild, copy, false);
    await finish(s.guild);
    expect(s.calls).toEqual([]);
  });

  it('puts the name and safety settings back only when asked', async () => {
    const s = town();
    const copy = await takeSnapshot(s.guild);
    s.guild.name = 'HACKED';
    await startRestore(s.guild, copy, true);
    await finish(s.guild);
    expect(s.calls).toEqual([
      'edit afkTimeout,defaultMessageNotifications,explicitContentFilter,name,reason,verificationLevel',
    ]);
  });

  it('never asks for permissions NightBot does not have, and goes on when something fails', async () => {
    const s = town(P.ManageRoles | P.ManageChannels | P.KickMembers | P.ManageMessages);
    const copy = await takeSnapshot(s.guild);
    s.roles.delete(s.mod.id);
    s.channels.delete(s.rules.id);
    s.channels.delete(s.info.id);
    s.refuse.add('Info');
    await startRestore(s.guild, copy, false);
    const job = await finish(s.guild);
    expect(job.failed).toEqual(['#Info']);
    const mod = [...s.roles.values()].find((r) => r.name === 'Mod');
    expect(mod.permissions.bitfield).toBe(P.KickMembers);
    expect([...s.channels.values()].map((c) => c.name)).toContain('rules');
  });
});

describe('copies', () => {
  it('keeps the last 7 daily ones, and copies made by hand never push those out', async () => {
    const { guild } = town();
    for (let i = 0; i < 9; i++) await createBackup(guild, 'daily', null);
    for (let i = 0; i < 9; i++) await createBackup(guild, 'manual', 'admin');
    const kinds = db.docs.map((d) => d.kind);
    expect(kinds.filter((k) => k === 'daily')).toHaveLength(7);
    expect(kinds.filter((k) => k === 'manual')).toHaveLength(1);
    expect(db.docs[0]).toMatchObject({ roleCount: 3, channelCount: 4 });
  });

  it('leave out open tickets and temporary voice channels, so a restore does not bring them back', async () => {
    const s = town();
    tickets.open = new Set([s.rules.id]);
    await createBackup(s.guild, 'daily', null);
    tickets.open = new Set();
    expect(db.docs.at(-1)).toMatchObject({ channelCount: 3 });
    tickets.voice = [s.rules.id];
    await createBackup(s.guild, 'daily', null);
    tickets.voice = [];
    expect(db.docs.at(-1)).toMatchObject({ channelCount: 3 });
  });

  it('are made once a day for servers that want them, a few at a time', async () => {
    const guilds = Array.from({ length: 5 }, () => town().guild);
    const client: any = { guilds: { cache: new Map(guilds.map((g) => [g.id, g])) } };
    db.enabled = guilds.map((g) => g.id);
    const start = Date.now() + 1e9;
    await runDailyBackups(client, start);
    expect(db.docs).toHaveLength(3);
    await runDailyBackups(client, start + 15_000);
    expect(db.docs).toHaveLength(5);
    await runDailyBackups(client, start + 30_000);
    await runDailyBackups(client, start + 700_000);
    expect(db.docs).toHaveLength(5);
  });
});
