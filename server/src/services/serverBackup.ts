import {
  ChannelType,
  OverwriteType,
  PermissionFlagsBits,
  PermissionsBitField,
  Routes,
  type Client,
  type Guild,
  type GuildChannelCreateOptions,
} from 'discord.js';
import { GuildConfigModel, type GuildConfigDoc } from '../db/models/GuildConfig.js';
import { ServerBackupModel, type ServerBackupDoc } from '../db/models/Security.js';
import { tr } from '../i18n/index.js';
import { getGuildConfig } from './guildConfigCache.js';
import { remapStoredIds } from './idRemap.js';
import {
  packSnapshot,
  placeRoles,
  planRestore,
  takeSnapshot,
  unpackSnapshot,
  type RestorePlan,
  type SavedChannel,
  type SavedOverwrite,
  type ServerSnapshot,
} from './serverSnapshot.js';
import { tempVoiceIds } from './tempVoice.js';
import { openTicketChannelIds } from './ticketService.js';

const DAY_MS = 86_400_000;
export const KEEP_DAILY = 7;
const LOOK_EVERY_MS = 10 * 60_000;
/** Copies per round, so many servers do not all start at the same moment. */
const COPIES_PER_ROUND = 3;

export type BackupInfo = Omit<ServerBackupDoc, 'data'>;

export async function createBackup(
  guild: Guild,
  kind: ServerBackupDoc['kind'],
  createdBy: string | null
): Promise<BackupInfo> {
  const [tickets, voice] = await Promise.all([openTicketChannelIds(guild.id), tempVoiceIds(guild.id)]);
  const snapshot = await takeSnapshot(guild, new Set([...tickets, ...voice]));
  const doc = await ServerBackupModel.create({
    guildId: guild.id,
    kind,
    createdBy,
    roleCount: snapshot.roles.length - 1,
    channelCount: snapshot.channels.length,
    data: packSnapshot(snapshot),
  });
  // Copies made by hand never push out daily ones: a hacked admin could otherwise press the button
  // until every copy from before the damage is gone.
  const old = await ServerBackupModel.find({ guildId: guild.id, kind })
    .sort({ createdAt: -1 })
    .skip(kind === 'daily' ? KEEP_DAILY : 1)
    .select('_id')
    .lean<Array<Pick<ServerBackupDoc, '_id'>>>();
  if (old.length > 0) await ServerBackupModel.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  const { data: _data, ...info } = doc.toObject();
  return info;
}

export const listBackups = (guildId: string) =>
  ServerBackupModel.find({ guildId }).sort({ createdAt: -1 }).select('-data').lean<BackupInfo[]>();

export async function readBackup(guildId: string, backupId: string): Promise<ServerSnapshot | null> {
  const doc = await ServerBackupModel.findOne({ _id: backupId, guildId }).lean<ServerBackupDoc | null>();
  return doc ? unpackSnapshot(doc.data) : null;
}

let lastLook = 0;

/** Copies every server whose last daily copy is a day old. */
export async function runDailyBackups(client: Client, now = Date.now()): Promise<void> {
  if (now - lastLook < LOOK_EVERY_MS) return;
  lastLook = now;
  const enabled = await GuildConfigModel.find({
    _id: { $in: [...client.guilds.cache.keys()] },
    'enabledPlugins.server-backup': true,
  })
    .select('_id')
    .lean<Array<{ _id: string }>>();
  const recent = await ServerBackupModel.distinct('guildId', {
    guildId: { $in: enabled.map((e) => e._id) },
    kind: 'daily',
    createdAt: { $gt: new Date(now - DAY_MS) },
  });
  const due = enabled.filter((e) => !recent.includes(e._id)).slice(0, COPIES_PER_ROUND);
  // More are waiting, so do not pause until the next look.
  if (due.length === COPIES_PER_ROUND) lastLook = 0;
  for (const { _id } of due) {
    const guild = client.guilds.cache.get(_id);
    if (!guild?.available) continue;
    await createBackup(guild, 'daily', null).catch((err) =>
      console.error(`[NightBot] Could not back up server ${_id}:`, err)
    );
  }
}

async function planFor(guild: Guild, snapshot: ServerSnapshot): Promise<RestorePlan> {
  const now = await takeSnapshot(guild);
  return planRestore(snapshot, {
    guildId: guild.id,
    roles: now.roles,
    channels: now.channels.map((c) => ({ ...c, overwriteIds: c.overwrites.map((o) => o.id) })),
  });
}

/** What a restore would do, by name, for the owner to look at first. */
export async function previewRestore(guild: Guild, snapshot: ServerSnapshot) {
  const plan = await planFor(guild, snapshot);
  return {
    roles: plan.roles.map((r) => r.name),
    channels: plan.channels.map((c) => ({ name: c.name, isCategory: c.type === ChannelType.GuildCategory })),
    permissions: new Set(plan.overwrites.map((o) => o.channelId)).size,
    serverName: snapshot.server.name === guild.name ? null : snapshot.server.name,
  };
}

export interface RestoreJob {
  state: 'running' | 'done';
  done: number;
  total: number;
  /** Names of things Discord refused. */
  failed: string[];
  startedAt: number;
}

const jobs = new Map<string, RestoreJob>();
export const getRestoreJob = (guildId: string): RestoreJob | null => jobs.get(guildId) ?? null;

/** What to try when a server may not have this kind of channel. */
const FALLBACK: Partial<Record<ChannelType, ChannelType>> = {
  [ChannelType.GuildAnnouncement]: ChannelType.GuildText,
  [ChannelType.GuildForum]: ChannelType.GuildText,
  [ChannelType.GuildMedia]: ChannelType.GuildText,
  [ChannelType.GuildStageVoice]: ChannelType.GuildVoice,
};

/** Discord lets nobody hand out a permission they do not have themselves. */
function allowedBits(guild: Guild, bits: string, inChannel = false): bigint {
  const mine = guild.members.me?.permissions ?? new PermissionsBitField(0n);
  if (mine.has(PermissionFlagsBits.Administrator)) return BigInt(bits);
  const blocked = inChannel ? PermissionFlagsBits.ManageRoles : 0n;
  return BigInt(bits) & mine.bitfield & ~blocked;
}

async function restore(
  guild: Guild,
  cfg: GuildConfigDoc,
  snapshot: ServerSnapshot,
  plan: RestorePlan,
  job: RestoreJob,
  withSettings: boolean
): Promise<void> {
  const reason = tr(cfg, 'Server Backup restore');
  const { roleIds, channelIds } = plan;
  const step = async (name: string, work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (err) {
      console.warn(`[NightBot] Restore in ${guild.id}: "${name}" failed:`, err instanceof Error ? err.message : err);
      if (job.failed.length < 50) job.failed.push(name);
    }
    job.done++;
  };

  const made: string[] = [];
  for (const saved of plan.roles) {
    await step(`@${saved.name}`, async () => {
      const role = await guild.roles.create({
        name: saved.name,
        color: saved.color,
        hoist: saved.hoist,
        mentionable: saved.mentionable,
        permissions: allowedBits(guild, saved.permissions),
        reason,
      });
      roleIds.set(saved.id, role.id);
      made.push(role.id);
    });
  }
  if (made.length > 0) {
    await step(tr(cfg, 'Role order'), async () => {
      const botTop = guild.members.me?.roles.highest.position ?? 0;
      const movable = [...guild.roles.cache.values()]
        .filter((r) => r.id !== guild.id && r.position < botTop)
        .sort((a, b) => a.position - b.position)
        .map((r) => r.id);
      const order = placeRoles(snapshot.roles, movable, roleIds, made);
      await guild.roles.setPositions(order.map((role, i) => ({ role, position: i + 1 })));
    });
  }

  // Members who left cannot be given channel permissions.
  const memberIds = new Set(
    [...plan.channels.flatMap((c) => c.overwrites), ...plan.overwrites.map((o) => o.overwrite)]
      .filter((o) => o.type === OverwriteType.Member)
      .map((o) => o.id)
  );
  const present = new Set<string>();
  for (const id of memberIds) if (await guild.members.fetch(id).catch(() => null)) present.add(id);
  const translate = (o: SavedOverwrite) => {
    const id = o.type === OverwriteType.Role ? roleIds.get(o.id) : present.has(o.id) ? o.id : undefined;
    if (!id) return null;
    return { id, type: o.type, allow: allowedBits(guild, o.allow, true), deny: allowedBits(guild, o.deny, true) };
  };

  for (const saved of plan.channels) {
    await step(`#${saved.name}`, async () => {
      const id = await createChannel(guild, saved, {
        parent: saved.parentId ? (channelIds.get(saved.parentId) ?? null) : null,
        permissionOverwrites: saved.overwrites.flatMap((o) => translate(o) ?? []),
        reason,
      });
      channelIds.set(saved.id, id);
    });
  }

  for (const { channelId, channelName, overwrite } of plan.overwrites) {
    await step(`#${channelName}`, async () => {
      const target = translate(overwrite);
      if (!target) return;
      // Sets this one entry and leaves the others alone.
      await guild.client.rest.put(Routes.channelPermission(channelId, target.id), {
        body: { type: target.type, allow: String(target.allow), deny: String(target.deny) },
        reason,
      });
    });
  }

  await step(tr(cfg, 'NightBot settings'), () => remapStoredIds(guild.id, new Map([...roleIds, ...channelIds])));

  await step(tr(cfg, 'Server settings'), async () => {
    const { server } = snapshot;
    const systemChannel = guild.systemChannelId ? undefined : channelIds.get(server.systemChannelId ?? '');
    const afkChannel = guild.afkChannelId ? undefined : channelIds.get(server.afkChannelId ?? '');
    const settings = withSettings
      ? {
          name: server.name,
          verificationLevel: server.verificationLevel,
          defaultMessageNotifications: server.defaultMessageNotifications,
          explicitContentFilter: server.explicitContentFilter,
          afkTimeout: server.afkTimeout as 60,
        }
      : {};
    const edit = { ...settings, ...(systemChannel && { systemChannel }), ...(afkChannel && { afkChannel }) };
    if (Object.keys(edit).length > 0) await guild.edit({ ...edit, reason });
  });
}

async function createChannel(
  guild: Guild,
  saved: SavedChannel,
  shared: Pick<GuildChannelCreateOptions, 'parent' | 'permissionOverwrites' | 'reason'>
): Promise<string> {
  const options = { ...saved.options };
  if (typeof options.bitrate === 'number') options.bitrate = Math.min(options.bitrate, guild.maximumBitrate);
  const create = (type: ChannelType, extra: Record<string, unknown>) =>
    guild.channels.create({
      ...extra,
      ...shared,
      name: saved.name,
      type,
      position: saved.position,
    } as GuildChannelCreateOptions);
  try {
    return (await create(saved.type, options)).id;
  } catch (err) {
    const other = FALLBACK[saved.type];
    if (other === undefined) throw err;
    return (await create(other, { topic: options.topic, nsfw: options.nsfw })).id;
  }
}

/** Starts rebuilding what is missing. It runs on its own, because a big server takes minutes. */
export async function startRestore(
  guild: Guild,
  snapshot: ServerSnapshot,
  withSettings: boolean
): Promise<RestoreJob | null> {
  if (jobs.get(guild.id)?.state === 'running') return null;
  const job: RestoreJob = { state: 'running', done: 0, total: 0, failed: [], startedAt: Date.now() };
  jobs.set(guild.id, job);
  try {
    const [plan, cfg] = await Promise.all([planFor(guild, snapshot), getGuildConfig(guild.id)]);
    job.total = plan.roles.length + (plan.roles.length > 0 ? 1 : 0) + plan.channels.length + plan.overwrites.length + 2;
    void restore(guild, cfg, snapshot, plan, job, withSettings)
      .catch((err) => console.error(`[NightBot] Restore failed in ${guild.id}:`, err))
      .finally(() => {
        job.state = 'done';
      });
    return job;
  } catch (err) {
    jobs.delete(guild.id);
    throw err;
  }
}
