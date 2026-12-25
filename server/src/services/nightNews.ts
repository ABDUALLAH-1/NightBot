import type { NightNewsAudience, NightNewsIssueInput } from '@nightbot/shared';
import type { Client, Guild, GuildMember } from 'discord.js';
import { allocateIssueNumber, type GuildConfigDoc } from '../db/models/GuildConfig.js';
import {
  DeliveryModel,
  IssueModel,
  SubscriberModel,
  type IssueDoc,
  type SubscriberDoc,
} from '../db/models/NightNews.js';
import { getGuildConfig } from './guildConfigCache.js';
import { buildChannelPost } from './nightNewsMessage.js';
import { closeIssue, nightNewsQueue, type NightNewsQueue } from './nightNewsQueue.js';
import { fitsAudience } from './nightNewsSubscribers.js';

/** Discord returns at most 100 members per request. */
const MEMBERS_PER_REQUEST = 100;
const ROWS_PER_INSERT = 1_000;
const ISSUES_PER_TICK = 20;

let queue = nightNewsQueue;
/** For tests. */
export const useQueue = (other: NightNewsQueue) => void (queue = other);

/** Subscribers this audience reaches right now. */
async function recipients(guild: Guild, audience: NightNewsAudience, cfg: GuildConfigDoc): Promise<string[]> {
  const subscribers = await SubscriberModel.find({ guildId: guild.id })
    .select('userId')
    .lean<Array<Pick<SubscriberDoc, 'userId'>>>();
  const fits = (m: GuildMember) => fitsAudience(m, audience, cfg);
  const found: string[] = [];
  const unknown: string[] = [];
  for (const { userId } of subscribers) {
    const member = guild.members.cache.get(userId);
    if (!member) unknown.push(userId);
    else if (fits(member)) found.push(userId);
  }
  for (let i = 0; i < unknown.length; i += MEMBERS_PER_REQUEST) {
    const members = await guild.members.fetch({ user: unknown.slice(i, i + MEMBERS_PER_REQUEST) });
    for (const member of members.values()) if (fits(member)) found.push(member.id);
  }
  return found;
}

export const countRecipients = async (guild: Guild, audience: NightNewsAudience, cfg: GuildConfigDoc) =>
  (await recipients(guild, audience, cfg)).length;

export async function createDraft(
  guildId: string,
  input: NightNewsIssueInput,
  by: { id: string; name: string }
): Promise<IssueDoc> {
  const doc = await IssueModel.create({
    ...input,
    guildId,
    number: await allocateIssueNumber(guildId),
    createdById: by.id,
    createdByName: by.name,
    createdAt: new Date(),
  });
  return doc.toObject() as IssueDoc;
}

/** Only drafts can change. Null when it is not a draft any more. */
export const updateDraft = (guildId: string, number: number, input: NightNewsIssueInput): Promise<IssueDoc | null> =>
  IssueModel.findOneAndUpdate(
    { guildId, number, status: 'draft' },
    { $set: input, $inc: { version: 1 } },
    { returnDocument: 'after' }
  ).lean<IssueDoc | null>();

async function move(
  issue: IssueDoc,
  from: IssueDoc['status'][],
  set: Partial<IssueDoc> & Pick<IssueDoc, 'status'>
): Promise<boolean> {
  const result = await IssueModel.updateOne({ _id: issue._id, status: { $in: from } }, { $set: set });
  return result.modifiedCount > 0;
}

/**
 * Sends or plans a draft. `version` is the one the person saw in the preview, so an edit by someone else
 * in between is never sent unseen. An Issue in 'preparing' still has to be launched.
 */
export async function sendIssue(
  issue: IssueDoc,
  version: number,
  sentByName: string,
  now = new Date()
): Promise<{ issue: IssueDoc } | { error: 'changed' | 'past' }> {
  const { mode, at } = issue.schedule;
  const planned = mode !== 'now' && at ? new Date(at) : null;
  if (planned && planned <= now) return { error: 'past' };
  const first = planned ?? now;
  const set: Partial<IssueDoc> =
    mode === 'now'
      ? { status: 'preparing', sentByName }
      : // For a repeating Issue `startedAt` is the date all others are counted from.
        { status: 'scheduled', sentByName, sendAt: first, startedAt: mode === 'repeat' ? first : null };
  const sent = await IssueModel.findOneAndUpdate(
    { _id: issue._id, status: 'draft', version },
    { $set: set },
    { returnDocument: 'after' }
  ).lean<IssueDoc | null>();
  return sent ? { issue: sent } : { error: 'changed' };
}

export const unscheduleIssue = (issue: IssueDoc) =>
  move(issue, ['scheduled'], { status: 'draft', sendAt: null, startedAt: null, sentByName: null });

const launching = new Map<string, Promise<void>>();

/** Writes down who gets it, posts in the channel and hands over to the queue. Safe to call again. */
export function launchIssue(client: Client, id: unknown): Promise<void> {
  const key = String(id);
  const known = launching.get(key);
  if (known) return known;
  const launch = prepare(client, id).finally(() => launching.delete(key));
  launching.set(key, launch);
  return launch;
}

async function prepare(client: Client, id: unknown): Promise<void> {
  const issue = await IssueModel.findOne({ _id: id, status: 'preparing' }).lean<IssueDoc | null>();
  const guild = issue && client.guilds.cache.get(issue.guildId);
  if (!issue || !guild?.available) return;
  const cfg = await getGuildConfig(guild.id);
  if (!cfg.enabledPlugins?.nightnews) {
    await move(issue, ['preparing'], { status: 'paused', pausedReason: 'plugin_off' });
    return;
  }

  const issueId = String(issue._id);
  const users = await recipients(guild, issue.audience, cfg);
  for (let i = 0; i < users.length; i += ROWS_PER_INSERT) {
    const rows = users.slice(i, i + ROWS_PER_INSERT).map((userId) => ({ issueId, guildId: guild.id, userId }));
    await DeliveryModel.insertMany(rows, { ordered: false }).catch((err: { code?: number }) => {
      // Already there from before a restart.
      if (err.code !== 11000) throw err;
    });
  }
  await postInChannel(guild, issue, cfg);
  const total = await DeliveryModel.countDocuments({ issueId });
  await move(issue, ['preparing'], { status: 'sending', startedAt: new Date(), total });
  queue.wake();
}

/** Claimed first: after a crash it is better to miss the post than to ping everyone twice. */
async function postInChannel(guild: Guild, issue: IssueDoc, cfg: GuildConfigDoc): Promise<void> {
  const { channelPost } = issue;
  if (!channelPost.enabled || !channelPost.channelId) return;
  const claim = await IssueModel.updateOne(
    { _id: issue._id, status: 'preparing', post: 'waiting' },
    { $set: { post: 'claimed' } }
  );
  if (claim.modifiedCount === 0) return;
  let set: Pick<IssueDoc, 'post' | 'postMessageId'> = { post: 'failed', postMessageId: null };
  try {
    const channel = await guild.channels.fetch(channelPost.channelId);
    if (channel?.isTextBased()) {
      const message = await channel.send(await buildChannelPost(issue.message, channelPost, guild, cfg));
      set = { post: 'done', postMessageId: message.id };
    }
  } catch (err) {
    console.warn(`[NightBot] NightNews could not post in a channel of ${guild.id}:`, (err as Error).message);
  }
  await IssueModel.updateOne({ _id: issue._id }, { $set: set });
}

export const pauseIssue = (issue: IssueDoc) => move(issue, ['sending'], { status: 'paused', pausedReason: 'staff' });

export async function resumeIssue(client: Client, issue: IssueDoc): Promise<boolean> {
  const current = await IssueModel.findOne({ _id: issue._id }).lean<IssueDoc | null>();
  // It may have been paused before anyone was written down.
  const status = current?.startedAt ? 'sending' : 'preparing';
  if (!(await move(issue, ['paused'], { status, pausedReason: null }))) return false;
  if (status === 'preparing') await launchIssue(client, issue._id);
  queue.wake();
  return true;
}

export async function cancelIssue(issue: IssueDoc): Promise<boolean> {
  if (!(await move(issue, ['preparing', 'sending', 'paused'], { status: 'cancelled' }))) return false;
  // Whatever is on its way right now still counts.
  await launching.get(String(issue._id))?.catch(() => null);
  await queue.settled();
  await DeliveryModel.updateMany(
    { issueId: String(issue._id), state: 'waiting' },
    { $set: { state: 'cancelled', at: new Date() } }
  );
  await closeIssue(issue._id, 'cancelled', 'cancelled', new Date());
  return true;
}

/** Sends the failed ones of a finished Issue again. Closed DMs and unclear ones stay as they are. */
export async function retryFailed(issue: IssueDoc): Promise<boolean> {
  const issueId = String(issue._id);
  const current = await IssueModel.findOne({ _id: issue._id, status: 'done' }).lean<IssueDoc | null>();
  if (!current) return false;
  const { modifiedCount } = await DeliveryModel.updateMany(
    { issueId, state: 'failed' },
    { $set: { state: 'waiting', at: null } }
  );
  if (modifiedCount === 0) return false;
  await DeliveryModel.updateMany({ issueId }, { $set: { deleteAt: null } });
  await move(issue, ['done'], { status: 'sending', finishedAt: null, results: null });
  queue.wake();
  return true;
}

/** False while it is being sent. */
export async function removeIssue(issue: IssueDoc): Promise<boolean> {
  const removed = await IssueModel.findOneAndDelete({
    _id: issue._id,
    status: { $in: ['draft', 'scheduled', 'done', 'cancelled'] },
  }).lean<IssueDoc | null>();
  if (removed) await DeliveryModel.deleteMany({ issueId: String(issue._id) });
  return Boolean(removed);
}

const UNIT_MS = { hours: 3_600_000, days: 86_400_000, weeks: 7 * 86_400_000 };

/** The first repeat after `now`, counted from the first date, so the 31st does not drift through short months. */
export function nextRepeat(first: Date, every: number, unit: NightNewsIssueInput['schedule']['unit'], now: Date): Date {
  if (unit !== 'months') {
    const step = every * UNIT_MS[unit];
    const done = Math.max(0, Math.floor((now.getTime() - first.getTime()) / step));
    return new Date(first.getTime() + (done + 1) * step);
  }
  for (let n = every; ; n += every) {
    const next = new Date(first);
    next.setUTCDate(1);
    next.setUTCMonth(first.getUTCMonth() + n);
    const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(first.getUTCDate(), lastDay));
    if (next > now) return next;
  }
}

async function repeat(issue: IssueDoc, now: Date): Promise<void> {
  const { every, unit } = issue.schedule;
  const sendAt = nextRepeat(issue.startedAt ?? issue.sendAt!, every, unit, now);
  // The next date first: after a crash one repeat may be missing, but none is sent twice.
  const claim = await IssueModel.updateOne(
    { _id: issue._id, status: 'scheduled', sendAt: issue.sendAt },
    { $set: { sendAt } }
  );
  if (claim.modifiedCount === 0) return;
  if (!(await getGuildConfig(issue.guildId)).enabledPlugins?.nightnews) return;
  const parentId = String(issue._id);
  const unfinished = { parentId, status: { $in: ['preparing', 'sending', 'paused'] as IssueDoc['status'][] } };
  if ((await IssueModel.countDocuments(unfinished)) > 0) return;
  await IssueModel.create({
    guildId: issue.guildId,
    number: await allocateIssueNumber(issue.guildId),
    name: issue.name,
    message: issue.message,
    audience: issue.audience,
    channelPost: issue.channelPost,
    schedule: { ...issue.schedule, mode: 'now', at: null },
    status: 'preparing',
    parentId,
    createdById: issue.createdById,
    createdByName: issue.createdByName,
    sentByName: issue.sentByName,
    createdAt: now,
  });
}

/** Runs with the scheduler: starts planned Issues, and goes on with those a restart interrupted. */
export async function startDueIssues(client: Client, now = new Date()): Promise<void> {
  const here = { guildId: { $in: [...client.guilds.cache.keys()] } };
  const due = await IssueModel.find({ ...here, status: 'scheduled', sendAt: { $lte: now } })
    .limit(ISSUES_PER_TICK)
    .lean<IssueDoc[]>();
  for (const issue of due) {
    if (issue.schedule.mode === 'repeat') await repeat(issue, now);
    else await move(issue, ['scheduled'], { status: 'preparing' });
  }
  const preparing = await IssueModel.find({ ...here, status: 'preparing' })
    .limit(ISSUES_PER_TICK)
    .lean<IssueDoc[]>();
  for (const issue of preparing) {
    await launchIssue(client, issue._id).catch((err) =>
      console.error(`[NightBot] NightNews could not start an Issue of ${issue.guildId}:`, err)
    );
  }
  queue.wake();
}

/** After a restart: a DM that was on its way may have arrived, so it is never sent again. */
export async function recoverNightNews(client: Client): Promise<void> {
  await DeliveryModel.updateMany(
    { guildId: { $in: [...client.guilds.cache.keys()] }, state: 'claimed' },
    { $set: { state: 'unknown' } }
  );
}
