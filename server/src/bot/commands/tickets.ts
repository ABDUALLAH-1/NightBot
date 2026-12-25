import type { TextChannel } from 'discord.js';
import { tr } from '../../i18n/index.js';
import {
  canCloseTicket,
  closeTicket,
  findTicketIn,
  isTicketStaff,
  setTicketAccess,
} from '../../services/ticketService.js';
import { claimAndShow, describeCloseProblem } from '../plugins/tickets.js';
import { parseSnowflake, type UnifiedCommandContext } from './helpers.js';

const USAGE = '`ticket close [reason]`, `ticket claim`, `ticket add <user>`, `ticket remove <user>`';

export async function executeTicketCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  if (ctx.commandName !== 'ticket') return false;
  const { guild, member, config, args } = ctx;
  const say = (content: string) => ctx.reply(content);
  const refuse = (content: string) => ctx.reply({ content, ephemeral: true });

  const action = args[0]?.toLowerCase();
  if (!action || !['close', 'claim', 'add', 'remove'].includes(action)) {
    await refuse(tr(config, 'Usage: {usage}', { usage: USAGE }));
    return true;
  }
  const ticket = await findTicketIn(guild.id, ctx.channelId);
  const channel = guild.channels.cache.get(ctx.channelId) as TextChannel | undefined;
  if (!ticket || !channel) {
    await refuse(tr(config, 'Use this command inside a ticket.'));
    return true;
  }

  if (action === 'close') {
    if (!canCloseTicket(member, config, ticket)) {
      await refuse(tr(config, 'Only staff can close this ticket.'));
      return true;
    }
    const reason = args.slice(1).join(' ');
    const problem = describeCloseProblem(
      config,
      await closeTicket({ cfg: config, ticket, channel, closer: member, reason })
    );
    if (problem) await say(problem);
    return true;
  }

  if (!isTicketStaff(member, config, ticket.typeId)) {
    await refuse(tr(config, 'Only the staff of this ticket can do that.'));
    return true;
  }
  if (action === 'claim') {
    const { ok, text } = await claimAndShow(channel, config, ticket, member);
    await (ok ? say(text) : refuse(text));
    return true;
  }

  const userId = parseSnowflake(args[1]);
  const target = userId ? await guild.members.fetch(userId).catch(() => null) : null;
  // Someone who left can still be taken out, but not let in.
  if (!userId || (action === 'add' && !target)) {
    await refuse(tr(config, 'Usage: {usage}', { usage: USAGE }));
    return true;
  }
  if (action === 'remove' && userId === ticket.openerId) {
    await refuse(tr(config, 'This is their ticket. Close it instead.'));
    return true;
  }
  if (action === 'remove' && target && isTicketStaff(target, config, ticket.typeId)) {
    await refuse(tr(config, 'They are staff here, so they can see this ticket anyway.'));
    return true;
  }
  if (!(await setTicketAccess(channel, userId, action === 'add'))) {
    await say(tr(config, 'Discord refused. Check that NightBot may manage roles and channels.'));
    return true;
  }
  await say(
    action === 'add'
      ? tr(config, '<@{user}> can now see this ticket.', { user: userId })
      : tr(config, '<@{user}> can no longer see this ticket.', { user: userId })
  );
  return true;
}
