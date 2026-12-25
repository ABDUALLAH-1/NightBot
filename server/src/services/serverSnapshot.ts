import { gunzipSync, gzipSync } from 'node:zlib';
import { ChannelType, type Guild, type GuildBasedChannel } from 'discord.js';

export interface SavedOverwrite {
  id: string;
  /** Discord's own numbers: 0 is a role, 1 is a member. */
  type: number;
  allow: string;
  deny: string;
}

export interface SavedRole {
  id: string;
  name: string;
  color: number;
  hoist: boolean;
  mentionable: boolean;
  permissions: string;
  position: number;
  /** Belongs to a bot or to boosting; Discord makes those itself. */
  managed: boolean;
}

export interface SavedChannel {
  id: string;
  name: string;
  type: ChannelType;
  parentId: string | null;
  position: number;
  overwrites: SavedOverwrite[];
  /** Topic, slowmode and so on, as `guild.channels.create` takes them. */
  options: Record<string, unknown>;
}

export interface SavedServer {
  name: string;
  verificationLevel: number;
  defaultMessageNotifications: number;
  explicitContentFilter: number;
  afkTimeout: number;
  afkChannelId: string | null;
  systemChannelId: string | null;
}

/** What a Server Backup holds. No messages, no members, and no list of who had which role. */
export interface ServerSnapshot {
  version: 1;
  server: SavedServer;
  roles: SavedRole[];
  channels: SavedChannel[];
}

const CHANNEL_OPTIONS = [
  'topic',
  'nsfw',
  'rateLimitPerUser',
  'bitrate',
  'userLimit',
  'defaultAutoArchiveDuration',
  'defaultThreadRateLimitPerUser',
  'defaultSortOrder',
  'defaultForumLayout',
  'defaultReactionEmoji',
] as const;

function saveChannel(channel: GuildBasedChannel): SavedChannel | null {
  if (channel.isThread()) return null;
  const source = channel as unknown as Record<string, unknown>;
  const options: Record<string, unknown> = {};
  for (const key of CHANNEL_OPTIONS) {
    if (source[key] !== undefined && source[key] !== null) options[key] = source[key];
  }
  if (Array.isArray(source.availableTags)) {
    options.availableTags = (source.availableTags as Array<{ name: string; moderated: boolean; emoji: unknown }>).map(
      ({ name, moderated, emoji }) => ({ name, moderated, emoji })
    );
  }
  return {
    id: channel.id,
    name: channel.name,
    type: channel.type,
    parentId: channel.parentId,
    position: 'rawPosition' in channel ? channel.rawPosition : 0,
    overwrites: [...channel.permissionOverwrites.cache.values()].map((o) => ({
      id: o.id,
      type: o.type,
      allow: String(o.allow.bitfield),
      deny: String(o.deny.bitfield),
    })),
    options,
  };
}

/** `skip` holds channels that only exist for a while, such as open Tickets. */
export async function takeSnapshot(guild: Guild, skip: ReadonlySet<string> = new Set()): Promise<ServerSnapshot> {
  const [channels, roles] = await Promise.all([guild.channels.fetch(), guild.roles.fetch()]);
  return {
    version: 1,
    server: {
      name: guild.name,
      verificationLevel: guild.verificationLevel,
      defaultMessageNotifications: guild.defaultMessageNotifications,
      explicitContentFilter: guild.explicitContentFilter,
      afkTimeout: guild.afkTimeout,
      afkChannelId: guild.afkChannelId,
      systemChannelId: guild.systemChannelId,
    },
    roles: [...roles.values()].map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      hoist: r.hoist,
      mentionable: r.mentionable,
      permissions: String(r.permissions.bitfield),
      position: r.position,
      managed: r.managed,
    })),
    channels: [...channels.values()].flatMap((c) => (c && !skip.has(c.id) ? (saveChannel(c) ?? []) : [])),
  };
}

export const packSnapshot = (snapshot: ServerSnapshot): Buffer => gzipSync(JSON.stringify(snapshot));

export function unpackSnapshot(data: Buffer | { buffer: Uint8Array }): ServerSnapshot {
  // A lean query returns MongoDB's own Binary type instead of a Buffer.
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data.buffer);
  return JSON.parse(gunzipSync(bytes).toString()) as ServerSnapshot;
}

export interface CurrentServer {
  guildId: string;
  roles: Array<Pick<SavedRole, 'id' | 'name' | 'managed'>>;
  channels: Array<Pick<SavedChannel, 'id' | 'name' | 'type' | 'parentId'> & { overwriteIds: string[] }>;
}

export interface RestorePlan {
  roles: SavedRole[];
  /** Categories first, so channels can be put into them. */
  channels: SavedChannel[];
  /** Permissions that disappeared from channels that still exist. */
  overwrites: Array<{ channelId: string; channelName: string; overwrite: SavedOverwrite }>;
  /** Saved id -> id today, for everything that still exists. */
  roleIds: Map<string, string>;
  channelIds: Map<string, string>;
}

/** Announcement channels can be switched to text and back, so they count as the same kind. */
const kindOf = (type: ChannelType) => (type === ChannelType.GuildAnnouncement ? ChannelType.GuildText : type);

/**
 * Works out what is missing today. Things are recognized by id, and otherwise by name, because a role or
 * channel that an earlier restore made again has a new id: restoring twice must not create it twice.
 */
export function planRestore(saved: ServerSnapshot, now: CurrentServer): RestorePlan {
  const roleIds = new Map([[now.guildId, now.guildId]]);
  const freeRoles = new Map(now.roles.filter((r) => r.id !== now.guildId).map((r) => [r.id, r]));
  const wantedRoles = saved.roles.filter((r) => r.id !== now.guildId);
  for (const role of wantedRoles) {
    if (freeRoles.delete(role.id)) roleIds.set(role.id, role.id);
  }
  for (const role of wantedRoles) {
    if (roleIds.has(role.id)) continue;
    const twin = [...freeRoles.values()].find((r) => r.name === role.name && r.managed === role.managed);
    if (!twin) continue;
    freeRoles.delete(twin.id);
    roleIds.set(role.id, twin.id);
  }
  const roles = wantedRoles.filter((r) => !roleIds.has(r.id) && !r.managed).sort((a, b) => a.position - b.position);

  const channelIds = new Map<string, string>();
  const freeChannels = new Map(now.channels.map((c) => [c.id, c]));
  const ordered = [...saved.channels].sort(
    (a, b) =>
      Number(b.type === ChannelType.GuildCategory) - Number(a.type === ChannelType.GuildCategory) ||
      a.position - b.position
  );
  for (const channel of ordered) {
    if (freeChannels.delete(channel.id)) channelIds.set(channel.id, channel.id);
  }
  for (const channel of ordered) {
    if (channelIds.has(channel.id)) continue;
    const parentId = channel.parentId === null ? null : channelIds.get(channel.parentId);
    // Its category is missing too, so it cannot be here under another id.
    if (parentId === undefined) continue;
    const twin = [...freeChannels.values()].find(
      (c) => c.name === channel.name && kindOf(c.type) === kindOf(channel.type) && c.parentId === parentId
    );
    if (!twin) continue;
    freeChannels.delete(twin.id);
    channelIds.set(channel.id, twin.id);
  }

  const existing = new Map(now.channels.map((c) => [c.id, c]));
  const overwrites = ordered.flatMap((channel) => {
    const today = existing.get(channelIds.get(channel.id) ?? '');
    if (!today) return [];
    return channel.overwrites
      .filter((o) => !today.overwriteIds.includes(o.type === 0 ? (roleIds.get(o.id) ?? o.id) : o.id))
      .filter((o) => o.type !== 0 || roleIds.has(o.id) || roles.some((r) => r.id === o.id))
      .map((overwrite) => ({ channelId: today.id, channelName: today.name, overwrite }));
  });

  return { roles, channels: ordered.filter((c) => !channelIds.has(c.id)), overwrites, roleIds, channelIds };
}

/**
 * Where roles that were made again belong: right above the closest role that was below them.
 * `today` lists the roles NightBot can move, from the bottom up.
 */
export function placeRoles(
  saved: SavedRole[],
  today: string[],
  roleIds: Map<string, string>,
  made: string[]
): string[] {
  const order = today.filter((id) => !made.includes(id));
  let below = -1;
  for (const role of [...saved].sort((a, b) => a.position - b.position)) {
    const id = roleIds.get(role.id);
    if (!id) continue;
    if (made.includes(id)) {
      order.splice(below + 1, 0, id);
      below++;
    } else if (order.includes(id)) {
      below = Math.max(below, order.indexOf(id));
    }
  }
  return order;
}
