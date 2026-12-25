import { DiscordAPIError, type Client, type DMChannel, type Guild, type GuildMember } from 'discord.js';
import type { GuildConfigDoc } from '../db/models/GuildConfig.js';
import {
  DeliveryModel,
  IssueModel,
  SubscriberModel,
  type DeliveryDoc,
  type DeliveryState,
  type IssueDoc,
  type SubscriberDoc,
} from '../db/models/NightNews.js';
import { getGuildConfig } from './guildConfigCache.js';
import { buildDm } from './nightNewsMessage.js';
import { NightNewsPace } from './nightNewsPace.js';
import { fitsAudience, forgetSubscriber } from './nightNewsSubscribers.js';

const KEEP_RESULTS_MS = 30 * 86_400_000;
/** When Discord cannot be reached at all. */
const UNREACHABLE_MS = 30_000;
/** The same message refused this often in a row will not work for anyone else either. */
const REJECTIONS = 3;
/** Looks again at least this often, so a new Issue of another server does not wait for a slow one. */
const LONGEST_SLEEP_MS = 5_000;

const code = (err: unknown) => (err instanceof DiscordAPIError ? Number(err.code) : null);
const OPENING_TOO_FAST = 40003;
const BOT_FLAGGED = 20026;
const DMS_CLOSED = 50007;
const INVALID_MESSAGE = 50035;
/** Unknown member, unknown user, and no server in common. */
const GONE = [10007, 10013, 50278];

/** Counts who got what. Works as long as the rows are kept. */
export async function countDeliveries(issueId: string): Promise<Partial<Record<DeliveryState, number>>> {
  const groups = await DeliveryModel.aggregate<{ _id: DeliveryState; count: number }>([
    { $match: { issueId } },
    { $group: { _id: '$state', count: { $sum: 1 } } },
  ]);
  return Object.fromEntries(groups.map((g) => [g._id, g.count]));
}

/** Writes the totals of a finished Issue and lets the results of each person expire. */
export async function closeIssue(id: unknown, from: IssueDoc['status'], to: IssueDoc['status'], now: Date) {
  const issueId = String(id);
  await DeliveryModel.updateMany({ issueId, state: 'claimed' }, { $set: { state: 'unknown' } });
  const results = await countDeliveries(issueId);
  const { modifiedCount } = await IssueModel.updateOne(
    { _id: id, status: from },
    { $set: { status: to, results, finishedAt: now, pausedReason: null } }
  );
  if (modifiedCount === 0) return;
  await DeliveryModel.updateMany({ issueId }, { $set: { deleteAt: new Date(now.getTime() + KEEP_RESULTS_MS) } });
}

/** Sends the DMs of all servers one after another. Servers take turns. */
export class NightNewsQueue {
  private readonly pace = new NightNewsPace();
  private client: Client | null = null;
  private running = false;
  private looping = false;
  private inFlight: Promise<unknown> = Promise.resolve();
  private turn = 0;
  private readonly lastTurn = new Map<string, number>();
  /** For servers that chose their own speed. */
  private readonly readyAt = new Map<string, number>();
  private readonly rejections = new Map<string, number>();

  constructor(private readonly clock: () => number = Date.now) {}

  use(client: Client): void {
    this.client = client;
    client.rest.on('rateLimited', ({ global, method, route, retryAfter }) => {
      if (global || (method === 'POST' && route === '/users/@me/channels')) {
        this.pace.limited(this.clock(), retryAfter);
      }
    });
  }

  start(client: Client): void {
    this.use(client);
    this.running = true;
    this.wake();
  }

  /** Waits for the DM that is being sent, so it is not marked as unknown after a restart. */
  async stop(): Promise<void> {
    this.running = false;
    await this.settled();
  }

  settled(): Promise<unknown> {
    return this.inFlight;
  }

  restingUntil(): number | null {
    return this.pace.restingUntil(this.clock());
  }

  wake(): void {
    if (this.running && !this.looping) void this.loop();
  }

  private async loop(): Promise<void> {
    this.looping = true;
    try {
      while (this.running) {
        const wait = await this.step();
        if (wait === null) return;
        if (wait > 0) await new Promise((done) => setTimeout(done, Math.min(wait, LONGEST_SLEEP_MS)));
      }
    } catch (err) {
      // The scheduler wakes the queue again.
      console.error('[NightBot] NightNews could not go on:', err);
    } finally {
      this.looping = false;
    }
  }

  /** Sends at most one DM. Returns how long to wait before the next step, or null when nothing is left. */
  step(): Promise<number | null> {
    const step = this.sendNext();
    this.inFlight = step.catch(() => null);
    return step;
  }

  private async sendNext(): Promise<number | null> {
    const { client } = this;
    if (!client) return null;
    const sending = await IssueModel.find({ status: 'sending', guildId: { $in: [...client.guilds.cache.keys()] } })
      .sort({ number: 1 })
      .select('guildId number')
      .lean<Array<Pick<IssueDoc, '_id' | 'guildId'>>>();
    // A server's Issues are sent one after another, the oldest first.
    const next = new Map<string, unknown>();
    for (const issue of sending) if (!next.has(issue.guildId)) next.set(issue.guildId, issue._id);
    if (next.size === 0) return null;

    const now = this.clock();
    const wait = this.pace.waitFor(now);
    if (wait > 0) return wait;

    const turnOf = (guildId: string) => this.lastTurn.get(guildId) ?? 0;
    let soonest = Infinity;
    for (const [guildId, id] of [...next].sort(([a], [b]) => turnOf(a) - turnOf(b))) {
      const guild = client.guilds.cache.get(guildId);
      if (!guild?.available) continue;
      const readyAt = this.readyAt.get(guildId) ?? 0;
      if (readyAt > now) {
        soonest = Math.min(soonest, readyAt - now);
        continue;
      }
      this.lastTurn.set(guildId, ++this.turn);
      await this.sendOne(client, guild, id);
      return this.pace.waitFor(this.clock());
    }
    return soonest === Infinity ? null : soonest;
  }

  private async sendOne(client: Client, guild: Guild, issueId: unknown): Promise<void> {
    const cfg = await getGuildConfig(guild.id);
    if (!cfg.enabledPlugins?.nightnews) return this.pause({ _id: issueId }, 'plugin_off');
    const issue = await IssueModel.findOne({ _id: issueId, status: 'sending' }).lean<IssueDoc | null>();
    if (!issue) return;
    const row = await DeliveryModel.findOneAndUpdate(
      { issueId: String(issue._id), state: 'waiting' },
      { $set: { state: 'claimed', at: new Date(this.clock()) } }
    ).lean<DeliveryDoc | null>();
    if (!row) return closeIssue(issue._id, 'sending', 'done', new Date(this.clock()));

    const state = await this.deliver(client, guild, issue, row, cfg);
    await DeliveryModel.updateOne(
      { _id: row._id, state: 'claimed' },
      { $set: { state, at: state === 'waiting' ? null : new Date(this.clock()) } }
    );
    if (state === 'sent') this.rejections.delete(row.issueId);
  }

  private async deliver(
    client: Client,
    guild: Guild,
    issue: IssueDoc,
    row: DeliveryDoc,
    cfg: GuildConfigDoc
  ): Promise<DeliveryState> {
    // They may have unsubscribed, left or lost a role since the Issue began.
    const subscriber = await SubscriberModel.findOne({
      guildId: guild.id,
      userId: row.userId,
    }).lean<SubscriberDoc | null>();
    if (!subscriber) return 'skipped';

    let member: GuildMember;
    try {
      member = guild.members.cache.get(row.userId) ?? (await guild.members.fetch(row.userId));
    } catch (err) {
      return this.explain(err, 'open', guild.id, row);
    }
    if (!fitsAudience(member, issue.audience, cfg)) return 'skipped';

    let body;
    try {
      body = await buildDm(issue.message, member, cfg);
    } catch {
      return this.rejected(row.issueId);
    }

    let channel: DMChannel;
    try {
      channel = await this.openDm(client, subscriber);
    } catch (err) {
      return this.explain(err, 'open', guild.id, row);
    }
    // The bot's own speed and the server's both count from here, whatever Discord answers.
    if (cfg.nightNews.speed.mode === 'fixed') {
      this.readyAt.set(guild.id, this.clock() + 60_000 / cfg.nightNews.speed.perMinute);
    } else {
      this.readyAt.delete(guild.id);
    }
    try {
      await channel.send({ ...body, nonce: String(row._id), enforceNonce: true });
      this.pace.sent(this.clock());
      return 'sent';
    } catch (err) {
      return this.explain(err, 'send', guild.id, row);
    } finally {
      // Thousands of DM channels would fill the memory.
      client.channels.cache.delete(channel.id);
    }
  }

  private async openDm(client: Client, subscriber: SubscriberDoc): Promise<DMChannel> {
    if (subscriber.dmChannelId) {
      const known = await client.channels.fetch(subscriber.dmChannelId).catch((err: unknown) => {
        if (code(err) === null) throw err;
        return null;
      });
      if (known?.isDMBased() && known.isSendable()) return known as DMChannel;
    }
    const channel = await client.users.createDM(subscriber.userId);
    await SubscriberModel.updateOne(
      { guildId: subscriber.guildId, userId: subscriber.userId },
      { $set: { dmChannelId: channel.id } }
    );
    return channel;
  }

  /** What an error means for this member, and for everyone after them. */
  private async explain(
    err: unknown,
    stage: 'open' | 'send',
    guildId: string,
    row: DeliveryDoc
  ): Promise<DeliveryState> {
    const now = this.clock();
    const answer = code(err);
    if (answer === null) {
      this.pace.limited(now, UNREACHABLE_MS);
      return stage === 'open' ? 'waiting' : 'unknown';
    }
    if (answer === OPENING_TOO_FAST) {
      this.pace.refused(now);
      return 'waiting';
    }
    if (answer === BOT_FLAGGED) {
      this.pace.refused(now);
      await this.pause({ guildId: { $in: [...this.client!.guilds.cache.keys()] } }, 'flagged');
      return 'waiting';
    }
    // Refused requests count for Discord too.
    this.pace.sent(now);
    if (answer === DMS_CLOSED) return 'closed';
    if (GONE.includes(answer)) {
      await forgetSubscriber(guildId, row.userId);
      return 'left';
    }
    return answer === INVALID_MESSAGE ? this.rejected(row.issueId) : 'failed';
  }

  private async rejected(issueId: string): Promise<DeliveryState> {
    const count = (this.rejections.get(issueId) ?? 0) + 1;
    this.rejections.set(issueId, count);
    if (count >= REJECTIONS) {
      this.rejections.delete(issueId);
      await this.pause({ _id: issueId }, 'rejected');
    }
    return 'failed';
  }

  private async pause(which: Record<string, unknown>, pausedReason: IssueDoc['pausedReason']): Promise<void> {
    await IssueModel.updateMany({ ...which, status: 'sending' }, { $set: { status: 'paused', pausedReason } });
  }
}

/** One bot account, so one queue. */
export const nightNewsQueue = new NightNewsQueue();
