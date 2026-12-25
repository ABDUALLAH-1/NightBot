import { birthdaysOn, clockIn, isTimeZone, type CalendarDay } from '@nightbot/shared';
import type { Client, Guild, GuildMember } from 'discord.js';
import { reactionRoleBlockReason } from '../bot/plugins/reactionRoles.js';
import { BirthdayModel, type BirthdayDoc } from '../db/models/Events.js';
import type { GuildConfigDoc } from '../db/models/GuildConfig.js';
import { tr } from '../i18n/index.js';
import { getGuildConfig, updateGuildConfig } from './guildConfigCache.js';
import { renderMessagePayload } from './messageRenderer.js';

const DAY_MS = 86_400_000;
const LOOK_EVERY_MS = 60_000;
/** Someone who moves their birthday around is still only celebrated once. */
const ONCE_IN_MS = 300 * DAY_MS;
/** More messages than this on one day would only be noise. */
const MAX_MESSAGES = 25;

/** The birthday role is one people get by themselves, so the same roles are off limits. */
const birthdayRole = (guild: Guild, cfg: GuildConfigDoc) => {
  const role = guild.roles.cache.get(cfg.birthdays.roleId ?? '');
  return role && !reactionRoleBlockReason(guild, role) ? role : null;
};

export async function setBirthday(guildId: string, userId: string, { day, month }: CalendarDay): Promise<void> {
  await BirthdayModel.updateOne({ guildId, userId }, { $set: { day, month } }, { upsert: true });
}

async function takeRole(guild: Guild, doc: Pick<BirthdayDoc, 'userId' | 'roleId'>, cfg: GuildConfigDoc): Promise<void> {
  if (!doc.roleId || !guild.roles.cache.has(doc.roleId)) return;
  const member = await guild.members.fetch(doc.userId).catch(() => null);
  await member?.roles.remove(doc.roleId, tr(cfg, 'The birthday is over')).catch(() => null);
}

/** Forgets a birthday, and takes the role away if it is today. Returns false when there was none. */
export async function removeBirthday(guild: Guild, userId: string, cfg: GuildConfigDoc): Promise<boolean> {
  const doc = await BirthdayModel.findOneAndDelete({ guildId: guild.id, userId }).lean<BirthdayDoc | null>();
  if (doc) await takeRole(guild, doc, cfg);
  return Boolean(doc);
}

export const birthdayOf = (guildId: string, userId: string) =>
  BirthdayModel.findOne({ guildId, userId }).lean<BirthdayDoc | null>();

/** The next birthdays from today on, over the end of the year. */
export async function nextBirthdays(guildId: string, timeZone: string, limit: number): Promise<BirthdayDoc[]> {
  const today = clockIn(isTimeZone(timeZone) ? timeZone : 'UTC', new Date());
  const later = {
    $or: [{ month: { $gt: today.month } }, { month: today.month, day: { $gte: today.day } }],
  };
  const order = { month: 1, day: 1, userId: 1 } as const;
  const thisYear = await BirthdayModel.find({ guildId, ...later })
    .sort(order)
    .limit(limit)
    .lean<BirthdayDoc[]>();
  if (thisYear.length >= limit) return thisYear;
  const nextYear = await BirthdayModel.find({ guildId, $nor: [later] })
    .sort(order)
    .limit(limit - thisYear.length)
    .lean<BirthdayDoc[]>();
  return [...thisYear, ...nextYear];
}

async function congratulate(member: GuildMember, cfg: GuildConfigDoc): Promise<void> {
  const { channelId, message } = cfg.birthdays;
  const { guild } = member;
  const channel = channelId ? await guild.channels.fetch(channelId).catch(() => null) : null;
  if (!channel?.isTextBased()) return;
  const rendered = await renderMessagePayload(message, {
    scope: 'birthdays',
    guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
    user: {
      id: member.id,
      username: member.user.username,
      globalName: member.user.globalName,
      nickname: member.nickname,
      avatarURL: member.displayAvatarURL(),
    },
  });
  await channel
    .send({
      ...rendered,
      allowedMentions: message.allowMentions === false ? { parse: [] } : { users: [member.id] },
    })
    .catch(() => null);
}

async function celebrate(
  guild: Guild,
  cfg: GuildConfigDoc,
  days: CalendarDay[],
  now: Date,
  only: { userId?: string } = {}
): Promise<void> {
  const people = await BirthdayModel.find({ guildId: guild.id, ...only, $or: days }).lean<BirthdayDoc[]>();
  const role = birthdayRole(guild, cfg);
  let messages = 0;
  for (const doc of people) {
    if (doc.celebratedAt && now.getTime() - doc.celebratedAt.getTime() < ONCE_IN_MS) continue;
    const member = await guild.members.fetch(doc.userId).catch(() => null);
    if (!member) continue;
    const given = role
      ? await member.roles
          .add(role.id, tr(cfg, 'Birthday'))
          .then(() => true)
          .catch(() => false)
      : false;
    await BirthdayModel.updateOne(
      { guildId: guild.id, userId: doc.userId },
      {
        $set: {
          celebratedAt: now,
          ...(given ? { roleId: role!.id, roleUntil: new Date(now.getTime() + DAY_MS) } : {}),
        },
      }
    );
    if (messages++ < MAX_MESSAGES) await congratulate(member, cfg);
  }
}

const todayIn = (cfg: GuildConfigDoc, now: Date) =>
  clockIn(isTimeZone(cfg.birthdays.timeZone) ? cfg.birthdays.timeZone : 'UTC', now);

/** Someone who shares their birthday on the day itself, after the others were congratulated, gets it right away. */
export async function celebrateIfToday(
  guild: Guild,
  cfg: GuildConfigDoc,
  userId: string,
  now = new Date()
): Promise<void> {
  const today = todayIn(cfg, now);
  if (cfg.birthdaysDoneOn === today.date) await celebrate(guild, cfg, birthdaysOn(today), now, { userId });
}

let lastLook = 0;

/** Celebrates in every server where the chosen hour has come. After being offline, it catches up the same day. */
export async function runBirthdays(client: Client, now = new Date()): Promise<void> {
  if (now.getTime() - lastLook < LOOK_EVERY_MS) return;
  lastLook = now.getTime();
  for (const guild of client.guilds.cache.values()) {
    const cfg = await getGuildConfig(guild.id);
    const { hour, channelId, roleId } = cfg.birthdays;
    if (!cfg.enabledPlugins?.birthdays || !guild.available || (!channelId && !roleId)) continue;
    const today = todayIn(cfg, now);
    if (today.hour < hour || cfg.birthdaysDoneOn === today.date) continue;
    // Noted first: after a crash in between, a missing message is better than everyone getting two.
    await updateGuildConfig(guild.id, { $set: { birthdaysDoneOn: today.date } });
    await celebrate(guild, cfg, birthdaysOn(today), now);
  }
}

/** Takes the birthday role away after a day, also when the plugin was turned off meanwhile. */
export async function endBirthdayRoles(client: Client, now = new Date()): Promise<void> {
  const over = await BirthdayModel.find({
    roleUntil: { $lte: now },
    guildId: { $in: [...client.guilds.cache.keys()] },
  })
    .limit(50)
    .lean<BirthdayDoc[]>();
  for (const doc of over) {
    const guild = client.guilds.cache.get(doc.guildId);
    if (!guild?.available) continue;
    await takeRole(guild, doc, await getGuildConfig(guild.id));
    await BirthdayModel.updateOne(
      { guildId: doc.guildId, userId: doc.userId },
      { $set: { roleId: null, roleUntil: null } }
    );
  }
}
