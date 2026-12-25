import {
  NIGHT_NEWS_LIMITS,
  NightNewsAudienceSchema,
  NightNewsIssueInputSchema,
  type NightNewsIssueInput,
} from '@nightbot/shared';
import { DiscordAPIError, type Client, type Guild } from 'discord.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { inviteMessage } from '../../bot/plugins/nightNews.js';
import { reactionRoleBlockReason } from '../../bot/plugins/reactionRoles.js';
import {
  DeliveryModel,
  IssueModel,
  SubscriberModel,
  type DeliveryDoc,
  type DeliveryState,
  type IssueDoc,
  type IssueStatus,
} from '../../db/models/NightNews.js';
import {
  cancelIssue,
  countRecipients,
  createDraft,
  launchIssue,
  pauseIssue,
  removeIssue,
  resumeIssue,
  retryFailed,
  sendIssue,
  unscheduleIssue,
  updateDraft,
} from '../../services/nightNews.js';
import { buildDm } from '../../services/nightNewsMessage.js';
import { countDeliveries, nightNewsQueue } from '../../services/nightNewsQueue.js';
import { subscriberRoles } from '../../services/nightNewsSubscribers.js';
import { recordUsageLog } from '../../services/usageLogService.js';
import { requireGuildRbac } from '../middleware/auth.js';
import { createRateLimiter } from '../rateLimit.js';
import { isSnowflake } from '../validation.js';

const PAGE_SIZE = 20;
const RESULTS_PAGE_SIZE = 50;
const CANNOT_MESSAGE_USER = 50007;

const LISTS: Record<string, IssueStatus[]> = {
  drafts: ['draft'],
  active: ['scheduled', 'preparing', 'sending', 'paused'],
  history: ['done', 'cancelled'],
};
const STATES: DeliveryState[] = [
  'waiting',
  'claimed',
  'sent',
  'closed',
  'left',
  'skipped',
  'failed',
  'unknown',
  'cancelled',
];

function badRequest(reply: FastifyReply, error: string, message: string) {
  return reply.code(400).send({ error, message });
}

function log(req: FastifyRequest, summary: string, dangerous = false) {
  return recordUsageLog({
    guildId: req.guildActor!.guild.id,
    kind: 'dashboard',
    actorId: req.authUser!.userId,
    actorTag: req.authUser!.username,
    summary,
    dangerous,
  });
}

const pageOf = (req: FastifyRequest) =>
  Math.min(1000, Math.max(0, Number.parseInt((req.query as { page?: string }).page ?? '', 10) || 0));

const isOver = (issue: IssueDoc) => issue.status === 'done' || issue.status === 'cancelled';

async function present(guild: Guild, issue: IssueDoc) {
  const running = issue.status === 'sending' || issue.status === 'paused';
  const { channelId } = issue.channelPost;
  return {
    number: issue.number,
    version: issue.version,
    name: issue.name,
    message: issue.message,
    audience: issue.audience,
    channelPost: issue.channelPost,
    schedule: issue.schedule,
    status: issue.status,
    pausedReason: issue.pausedReason,
    repeated: issue.parentId !== null,
    createdByName: issue.createdByName,
    sentByName: issue.sentByName ?? null,
    sendAt: issue.sendAt,
    startedAt: issue.startedAt,
    finishedAt: issue.finishedAt,
    total: issue.total,
    results: isOver(issue) ? issue.results : running ? await countDeliveries(String(issue._id)) : null,
    post: issue.channelPost.enabled ? issue.post : null,
    postUrl: issue.postMessageId
      ? `https://discord.com/channels/${guild.id}/${channelId}/${issue.postMessageId}`
      : null,
  };
}

export async function registerNightNewsRoutes(app: FastifyInstance, discordClient: Client) {
  const guard = (action: Parameters<typeof requireGuildRbac>[2]) =>
    requireGuildRbac(discordClient, 'nightnews', action);
  const base = '/api/v1/guilds/:guildId/nightnews';
  const testLimiter = createRateLimiter('nightnews-test', 10, 60_000);
  const countLimiter = createRateLimiter('nightnews-count', 60, 60_000);

  const find = (guildId: string, number: number) => IssueModel.findOne({ guildId, number }).lean<IssueDoc | null>();

  async function load(req: FastifyRequest, reply: FastifyReply): Promise<IssueDoc | null> {
    const number = Number((req.params as { number: string }).number);
    const found = Number.isInteger(number) ? await find(req.guildActor!.guild.id, number) : null;
    if (!found) void reply.code(404).send({ error: 'NOT_FOUND', message: 'This Issue does not exist any more.' });
    return found;
  }

  /** The Issue from the request, or null after an answer was sent. */
  async function readInput(req: FastifyRequest, reply: FastifyReply): Promise<NightNewsIssueInput | null> {
    const parsed = NightNewsIssueInputSchema.safeParse(req.body);
    if (!parsed.success) {
      void reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return null;
    }
    const { enabled, channelId } = parsed.data.channelPost;
    if (enabled && !req.guildActor!.guild.channels.cache.get(channelId!)?.isTextBased()) {
      void badRequest(reply, 'INVALID_CHANNEL', 'Pick a channel from this server.');
      return null;
    }
    return parsed.data;
  }

  const isOff = (req: FastifyRequest) => !req.guildConfig!.enabledPlugins?.nightnews;
  const pluginOff = (reply: FastifyReply) => badRequest(reply, 'PLUGIN_OFF', 'Turn this plugin on first.');

  app.get(base, { preHandler: [guard('view')] }, async (req) => {
    const { guild } = req.guildActor!;
    return {
      subscribers: await SubscriberModel.countDocuments({ guildId: guild.id }),
      restingUntil: nightNewsQueue.restingUntil(),
      /** Subscriber Roles NightBot can't or won't give, so nobody can subscribe with them. */
      blockedRoles: subscriberRoles(guild, req.guildConfig!).filter((id) =>
        reactionRoleBlockReason(guild, guild.roles.cache.get(id)!)
      ),
    };
  });

  app.get(`${base}/issues`, { preHandler: [guard('view')] }, async (req) => {
    const { guild } = req.guildActor!;
    const { state } = req.query as { state?: string };
    const found = await IssueModel.find({
      guildId: guild.id,
      status: { $in: LISTS[state ?? ''] ?? LISTS.drafts! },
    })
      .sort({ number: -1 })
      .skip(pageOf(req) * PAGE_SIZE)
      // One more than a page, only to know whether there is another page.
      .limit(PAGE_SIZE + 1)
      .lean<IssueDoc[]>();
    return {
      hasMore: found.length > PAGE_SIZE,
      issues: await Promise.all(found.slice(0, PAGE_SIZE).map((i) => present(guild, i))),
    };
  });

  app.post(`${base}/issues`, { preHandler: [guard('create')] }, async (req, reply) => {
    const input = await readInput(req, reply);
    if (!input) return reply;
    const { guild } = req.guildActor!;
    const open = await IssueModel.countDocuments({
      guildId: guild.id,
      status: { $in: [...LISTS.drafts!, ...LISTS.active!] },
    });
    if (open >= NIGHT_NEWS_LIMITS.OPEN_ISSUES) {
      return badRequest(reply, 'TOO_MANY', 'There are already 50 open Issues. Delete some drafts first.');
    }
    const issue = await createDraft(guild.id, input, { id: req.authUser!.userId, name: req.authUser!.username });
    await log(req, `Created NightNews #${issue.number}`);
    return { issue: await present(guild, issue) };
  });

  app.put(`${base}/issues/:number`, { preHandler: [guard('edit')] }, async (req, reply) => {
    const issue = await load(req, reply);
    if (!issue) return reply;
    const input = await readInput(req, reply);
    if (!input) return reply;
    const { guild } = req.guildActor!;
    const updated = await updateDraft(guild.id, issue.number, input);
    if (!updated) return badRequest(reply, 'NOT_A_DRAFT', 'Only drafts can be changed.');
    await log(req, `Edited NightNews #${issue.number}`);
    return { issue: await present(guild, updated) };
  });

  app.delete(`${base}/issues/:number`, { preHandler: [guard('delete')] }, async (req, reply) => {
    const issue = await load(req, reply);
    if (!issue) return reply;
    if (!(await removeIssue(issue))) {
      return badRequest(reply, 'STILL_SENDING', 'This Issue is still being sent. Cancel it first.');
    }
    await log(req, `Deleted NightNews #${issue.number}`);
    return { ok: true };
  });

  app.get(`${base}/issues/:number/results`, { preHandler: [guard('view')] }, async (req, reply) => {
    const issue = await load(req, reply);
    if (!issue) return reply;
    const { state } = req.query as { state?: string };
    const only = STATES.find((s) => s === state);
    const found = await DeliveryModel.find({ issueId: String(issue._id), ...(only && { state: only }) })
      .sort({ _id: 1 })
      .skip(pageOf(req) * RESULTS_PAGE_SIZE)
      .limit(RESULTS_PAGE_SIZE + 1)
      .lean<DeliveryDoc[]>();
    const members = req.guildActor!.guild.members.cache;
    return {
      hasMore: found.length > RESULTS_PAGE_SIZE,
      results: found.slice(0, RESULTS_PAGE_SIZE).map(({ userId, state: got, at }) => ({
        userId,
        name: members.get(userId)?.displayName ?? userId,
        state: got,
        at,
      })),
    };
  });

  app.post(`${base}/recipients`, { preHandler: [countLimiter, guard('view')] }, async (req, reply) => {
    const parsed = NightNewsAudienceSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
    return { count: await countRecipients(req.guildActor!.guild, parsed.data, req.guildConfig!) };
  });

  app.post(`${base}/test`, { preHandler: [testLimiter, guard('create')] }, async (req, reply) => {
    const parsed = NightNewsIssueInputSchema.pick({ message: true }).safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
    const { member } = req.guildActor!;
    if (!member) return badRequest(reply, 'NOT_A_MEMBER', 'Join this server to get a test DM.');
    try {
      await member.send(await buildDm(parsed.data.message, member, req.guildConfig!));
    } catch (err) {
      return err instanceof DiscordAPIError && err.code === CANNOT_MESSAGE_USER
        ? badRequest(reply, 'DMS_CLOSED', 'Your DMs are closed. Allow DMs from this server, then try again.')
        : badRequest(reply, 'REFUSED', 'Discord did not accept this message. Check the links and pictures in it.');
    }
    return { ok: true };
  });

  app.post(`${base}/invite`, { preHandler: [testLimiter, guard('edit')] }, async (req, reply) => {
    if (isOff(req)) return pluginOff(reply);
    const { guild } = req.guildActor!;
    const channelId = (req.body as { channelId?: unknown } | null)?.channelId;
    const channel = isSnowflake(channelId) ? guild.channels.cache.get(channelId) : undefined;
    if (!channel?.isTextBased()) return badRequest(reply, 'INVALID_CHANNEL', 'Pick a channel from this server.');
    try {
      await channel.send(await inviteMessage(guild, req.guildConfig!));
    } catch {
      return badRequest(reply, 'CANNOT_POST', "NightBot can't post in that channel. Check its permissions there.");
    }
    await log(req, `Posted the NightNews button in #${channel.name}`);
    return { ok: true };
  });

  const actions: Record<
    string,
    { note: (req: FastifyRequest, number: number) => Promise<void>; run: (issue: IssueDoc) => Promise<boolean> }
  > = {
    unschedule: { note: (req, n) => log(req, `Stopped the plan of NightNews #${n}`, true), run: unscheduleIssue },
    pause: { note: (req, n) => log(req, `Paused NightNews #${n}`, true), run: pauseIssue },
    resume: {
      note: (req, n) => log(req, `Resumed NightNews #${n}`, true),
      run: (issue) => resumeIssue(discordClient, issue),
    },
    cancel: { note: (req, n) => log(req, `Cancelled NightNews #${n}`, true), run: cancelIssue },
  };

  app.post(`${base}/issues/:number/send`, { preHandler: [guard('send')] }, async (req, reply) => {
    if (isOff(req)) return pluginOff(reply);
    const issue = await load(req, reply);
    if (!issue) return reply;
    const version = Number((req.body as { version?: unknown } | null)?.version);
    const result = await sendIssue(issue, version, req.authUser!.username);
    if ('error' in result) {
      return result.error === 'past'
        ? badRequest(reply, 'TIME_IS_OVER', 'The chosen time is already over. Pick a later one.')
        : badRequest(reply, 'CHANGED', 'Someone changed this Issue. Look at it again before you send it.');
    }
    const { number, status, _id } = result.issue;
    if (status === 'preparing') {
      // Not waited for: a long list of members takes a while. The scheduler goes on with it after an error.
      void launchIssue(discordClient, _id).catch((err) =>
        console.error(`[NightBot] NightNews could not start an Issue of ${issue.guildId}:`, err)
      );
    }
    await log(req, status === 'preparing' ? `Sent NightNews #${number}` : `Planned NightNews #${number}`, true);
    return { issue: await present(req.guildActor!.guild, result.issue) };
  });

  app.post(`${base}/issues/:number/:action`, { preHandler: [guard('send')] }, async (req, reply) => {
    const { action } = req.params as { action: string };
    const known = Object.hasOwn(actions, action) ? actions[action] : undefined;
    if (!known && action !== 'retry') return reply.code(404).send({ error: 'NOT_FOUND' });
    if ((action === 'resume' || action === 'retry') && isOff(req)) return pluginOff(reply);
    const issue = await load(req, reply);
    if (!issue) return reply;
    if (known) {
      if (!(await known.run(issue)))
        return badRequest(reply, 'NOT_POSSIBLE', 'This is not possible any more. Reload the page.');
      await known.note(req, issue.number);
    } else {
      if (!(await retryFailed(issue))) return badRequest(reply, 'NOTHING_FAILED', 'There is nothing to send again.');
      await log(req, `Sent the failed DMs of NightNews #${issue.number} again`, true);
    }
    const { guild } = req.guildActor!;
    return { issue: await present(guild, (await find(guild.id, issue.number)) ?? issue) };
  });
}
