import {
  COMMAND_DURATION_BOUNDS,
  formatCalendarDay,
  GIVEAWAY_LIMITS,
  isCalendarDay,
  parseDuration,
  type CalendarDay,
} from '@nightbot/shared';
import type { PollData } from 'discord.js';
import { GiveawayModel, type GiveawayDoc } from '../../db/models/Events.js';
import { languageOf, tr } from '../../i18n/index.js';
import {
  birthdayOf,
  celebrateIfToday,
  nextBirthdays,
  removeBirthday,
  setBirthday,
} from '../../services/birthdayService.js';
import {
  canManageGiveaways,
  endGiveaway,
  findGiveaway,
  rerollGiveaway,
  startGiveaway,
} from '../../services/giveawayService.js';
import { inviteStats, topInviters } from '../../services/inviteTracker.js';
import { buildNightEmbed, parseSnowflake, resolveGuildMember, type UnifiedCommandContext } from './helpers.js';

const GIVEAWAY_USAGE =
  '`giveaway start <duration> <winners> [#channel] [@role] <prize>`, `giveaway end <number>`, `giveaway reroll <number> [@winner]`, `giveaway list`';
const HOUR_MS = 3_600_000;

const refuse = (ctx: UnifiedCommandContext, content: string) => ctx.reply({ content, ephemeral: true });

const AFTER_DURATION = /^(\d{1,2})\s+(?:<#(\d{17,21})>\s*)?(?:<@&(\d{17,21})>\s*)?([\s\S]+)$/;

/**
 * Reads "1d 2 #news @Members Discord Nitro". The shortest time that makes sense is taken: in
 * "1d 1 month of Nitro" there is one winner, and the prize is a month of Nitro. A slash command has its
 * own box for the time (`givenDuration`).
 */
export function parseGiveawayStart(text: string, currentChannelId: string, givenDuration?: string | null) {
  const words = text.trim().split(/\s+/);
  const splits = givenDuration
    ? [[givenDuration, text.trim()] as const]
    : [1, 2, 3, 4].map((i) => [words.slice(0, i).join(' '), words.slice(i).join(' ')] as const);
  for (const [time, rest] of splits) {
    const duration = parseDuration(time, COMMAND_DURATION_BOUNDS.giveaway);
    const match = AFTER_DURATION.exec(rest);
    if (!duration || duration.error || duration.remainder || !match) continue;
    const [, winners, channelId = currentChannelId, pingRoleId = null, prize = ''] = match;
    const winnerCount = Number(winners);
    if (winnerCount < 1 || winnerCount > GIVEAWAY_LIMITS.WINNERS) return null;
    return { durationMs: duration.durationMs, winnerCount, channelId, pingRoleId, prize: prize.trim() };
  }
  return null;
}

async function giveawayStart(ctx: UnifiedCommandContext): Promise<void> {
  const { guild, config, member } = ctx;
  const parsed = parseGiveawayStart(ctx.args.slice(1).join(' '), ctx.channelId, ctx.explicitDuration);
  if (!parsed?.prize || parsed.prize.length > GIVEAWAY_LIMITS.PRIZE) {
    return refuse(ctx, tr(config, 'Usage: {usage}', { usage: GIVEAWAY_USAGE }));
  }
  const channel = guild.channels.cache.get(parsed.channelId);
  if (!channel?.isTextBased() || !channel.permissionsFor(member)?.has(['ViewChannel', 'SendMessages'])) {
    return refuse(ctx, tr(config, 'You cannot post in that channel.'));
  }
  const result = await startGiveaway(guild, config, ctx.authorId, {
    ...parsed,
    description: '',
    requirements: { roleIds: [], minLevel: 0, minAccountDays: 0 },
    bonusEntries: [],
  });
  if ('error' in result) {
    return refuse(
      ctx,
      result.error === 'too_many'
        ? tr(config, 'There are already {count} giveaways running.', { count: GIVEAWAY_LIMITS.RUNNING })
        : tr(config, "NightBot can't post in that channel. Check its permissions there.")
    );
  }
  await ctx.reply({
    content: tr(config, 'Giveaway #{number} started in <#{channel}>.', {
      number: result.giveaway.number,
      channel: parsed.channelId,
    }),
    ephemeral: true,
  });
}

async function giveawayList(ctx: UnifiedCommandContext): Promise<void> {
  const { guild, config } = ctx;
  const running = await GiveawayModel.find({ guildId: guild.id, status: 'running' })
    .sort({ endsAt: 1 })
    .limit(GIVEAWAY_LIMITS.RUNNING)
    .lean<GiveawayDoc[]>();
  const lines = running.map((g) =>
    tr(config, '**#{number}** {prize} · ends <t:{time}:R> · <#{channel}>', {
      number: g.number,
      prize: g.prize.slice(0, 80),
      time: Math.floor(g.endsAt.getTime() / 1000),
      channel: g.channelId,
    })
  );
  await ctx.reply({
    embed: buildNightEmbed(tr(config, 'Running giveaways'), lines.join('\n') || tr(config, 'No giveaway is running.')),
  });
}

async function giveawayCommand(ctx: UnifiedCommandContext): Promise<void> {
  const { guild, config, args } = ctx;
  if (!config.enabledPlugins?.giveaways) return refuse(ctx, tr(config, 'Giveaways are off in this server.'));
  if (!canManageGiveaways(ctx.member, config)) return refuse(ctx, tr(config, 'Only staff can run giveaways.'));
  const action = args[0]?.toLowerCase();
  if (action === 'start') return giveawayStart(ctx);
  if (action === 'list') return giveawayList(ctx);
  const number = Number(args[1]?.replace('#', ''));
  if ((action !== 'end' && action !== 'reroll') || !Number.isInteger(number)) {
    return refuse(ctx, tr(config, 'Usage: {usage}', { usage: GIVEAWAY_USAGE }));
  }
  const giveaway = await findGiveaway(guild.id, number);
  if (!giveaway) return refuse(ctx, tr(config, 'There is no giveaway with this number.'));

  if (action === 'end') {
    const ended = await endGiveaway(guild, giveaway._id);
    return refuse(ctx, ended ? tr(config, 'The giveaway has ended.') : tr(config, 'This giveaway is already over.'));
  }
  const result = await rerollGiveaway(guild, config, giveaway, parseSnowflake(args[2]));
  await refuse(
    ctx,
    result.ok
      ? tr(config, 'New winners: {winners}', { winners: result.winners.map((id) => `<@${id}>`).join(', ') })
      : {
          not_ended: tr(config, 'This giveaway has not ended yet.'),
          not_a_winner: tr(config, 'That member is not a winner of this giveaway.'),
          nobody: tr(config, 'There is nobody left to draw.'),
        }[result.error]
  );
}

const LEADING_EMOJI =
  /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*|<a?:\w+:\d+>)\s*/u;

/**
 * Reads "3d Pizza or burger? | 🍕 Pizza | 🍔 Burger". Discord allows 1 hour to 32 days, in whole hours.
 * A slash command has its own box for the time (`givenDuration`), so there it is never read from the question.
 */
export function parsePoll(text: string, allowMultiselect = false, givenDuration?: string | null): PollData | null {
  const fromText = givenDuration === undefined;
  const duration = parseDuration(fromText ? text : (givenDuration ?? ''), COMMAND_DURATION_BOUNDS.poll);
  if (duration?.error) return null;
  const [question = '', ...rest] = (fromText && duration ? duration.remainder : text)
    .split('|')
    .map((part) => part.trim());
  const answers = rest.filter(Boolean).map((raw) => {
    const emoji = LEADING_EMOJI.exec(raw)?.[1];
    const label = raw.replace(LEADING_EMOJI, '');
    return emoji && label ? { text: label, emoji } : { text: raw };
  });
  if (!question || question.length > 300 || answers.length < 2 || answers.length > 10) return null;
  if (answers.some((a) => a.text.length > 55)) return null;
  return {
    question: { text: question },
    answers,
    duration: duration ? Math.ceil(duration.durationMs / HOUR_MS) : 24,
    allowMultiselect,
  };
}

async function pollCommand(ctx: UnifiedCommandContext): Promise<void> {
  const { config } = ctx;
  const several = ctx.interaction?.options.getBoolean('several') ?? false;
  const poll = parsePoll(ctx.args.join(' '), several, ctx.explicitDuration);
  if (!poll) {
    return refuse(
      ctx,
      tr(
        config,
        'Usage: {usage}\nA poll needs 2 to 10 answers with up to 55 characters each, and runs for 1 hour to 32 days.',
        { usage: '`poll [duration] <question> | <answer> | <answer>`' }
      )
    );
  }
  await ctx.reply({ poll });
}

const BIRTHDAY_USAGE = '`birthday set <day> <month>`, `birthday remove`, `birthday show [user]`, `birthday next`';

async function birthdayCommand(ctx: UnifiedCommandContext): Promise<void> {
  const { guild, config, args, authorId } = ctx;
  if (!config.enabledPlugins?.birthdays) return refuse(ctx, tr(config, 'Birthdays are off in this server.'));
  const write = (day: CalendarDay) => formatCalendarDay(day, languageOf(config));
  const action = args[0]?.toLowerCase() ?? 'next';

  if (action === 'set') {
    const [day, month] = [Number(args[1]), Number(args[2])];
    if (!isCalendarDay(day, month)) {
      return refuse(ctx, tr(config, 'Write the day and then the month, for example `25 12` for 25 December.'));
    }
    await setBirthday(guild.id, authorId, { day, month });
    await celebrateIfToday(guild, config, authorId);
    return refuse(
      ctx,
      tr(config, 'Saved: **{date}**. Everyone in this server can see it. NightBot never asks for the year.', {
        date: write({ day, month }),
      })
    );
  }
  if (action === 'remove') {
    const removed = await removeBirthday(guild, authorId, config);
    return refuse(
      ctx,
      removed ? tr(config, 'Your birthday was deleted.') : tr(config, 'You have not shared a birthday.')
    );
  }
  if (action === 'show') {
    const target = args[1] ? await resolveGuildMember(guild, args.slice(1).join(' ')) : ctx.member;
    const birthday = target ? await birthdayOf(guild.id, target.id) : null;
    if (!target || !birthday) return refuse(ctx, tr(config, 'This member has not shared a birthday.'));
    await ctx.reply(tr(config, '🎂 <@{user}>: **{date}**', { user: target.id, date: write(birthday) }));
    return;
  }
  if (action !== 'next') return refuse(ctx, tr(config, 'Usage: {usage}', { usage: BIRTHDAY_USAGE }));
  const next = await nextBirthdays(guild.id, config.birthdays.timeZone, 10);
  await ctx.reply({
    embed: buildNightEmbed(
      tr(config, 'Next birthdays'),
      next.map((b) => `**${write(b)}** · <@${b.userId}>`).join('\n') ||
        tr(config, 'Nobody has shared a birthday yet. Be the first with `/birthday set`.')
    ),
  });
}

async function invitesCommand(ctx: UnifiedCommandContext): Promise<void> {
  const { guild, config, args } = ctx;
  if (!config.enabledPlugins?.['invite-tracker']) {
    return refuse(ctx, tr(config, 'The Invite Tracker is off in this server.'));
  }
  if (args[0]?.toLowerCase() === 'top') {
    const top = await topInviters(guild.id, 10);
    const lines = top.map(({ inviterId, count }, i) =>
      tr(config, '**{place}.** <@{user}> · {count}', { place: i + 1, user: inviterId, count })
    );
    await ctx.reply({
      embed: buildNightEmbed(
        tr(config, 'Most invites'),
        lines.join('\n') || tr(config, 'Nobody has invited anyone yet.')
      ),
    });
    return;
  }
  const query = (args[0]?.toLowerCase() === 'show' ? args.slice(1) : args).join(' ');
  const target = query ? await resolveGuildMember(guild, query) : ctx.member;
  if (!target) return refuse(ctx, tr(config, 'That member is not in this server.'));
  const { counted, left, fake } = await inviteStats(guild.id, target.id);
  await ctx.reply({
    embed: buildNightEmbed(
      tr(config, 'Invites of {name}', { name: target.displayName }),
      [
        tr(config, '**Invites:** {count}', { count: counted }),
        tr(config, '**Left again:** {count}', { count: left }),
        tr(config, '**Fake:** {count}', { count: fake }),
      ].join('\n')
    ),
  });
}

export async function executeEventCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  switch (ctx.commandName) {
    case 'giveaway':
      await giveawayCommand(ctx);
      return true;
    case 'poll':
      await pollCommand(ctx);
      return true;
    case 'birthday':
      await birthdayCommand(ctx);
      return true;
    case 'invites':
      await invitesCommand(ctx);
      return true;
    default:
      return false;
  }
}
