import { MAX_XP } from '@nightbot/shared';
import { tr } from '../../i18n/index.js';
import { editXp } from '../../services/levelStore.js';
import { buildLeaderboard, buildRankReply, memberInfo, syncLevelRoles } from '../plugins/levels.js';
import { isMemberAdmin, parseSnowflake, resolveGuildMember, type UnifiedCommandContext } from './helpers.js';

const XP_USAGE = '`xp give <user> <amount>`, `xp take <user> <amount>`, `xp set <user> <amount>`, `xp reset <user>`';

const EDITS: Record<string, (xp: number, amount: number) => number> = {
  give: (xp, amount) => xp + amount,
  take: (xp, amount) => xp - amount,
  set: (_xp, amount) => amount,
  reset: () => 0,
};

async function changeXp(ctx: UnifiedCommandContext): Promise<void> {
  const { guild, config, member: actor, args } = ctx;
  const refuse = (content: string) => ctx.reply({ content, ephemeral: true });
  const action = args[0]?.toLowerCase() ?? '';
  const edit = Object.hasOwn(EDITS, action) ? EDITS[action] : undefined;
  const target = await resolveGuildMember(guild, args[1]);
  // Someone who left still has their XP, so staff can change it by ID.
  const userId = target?.id ?? parseSnowflake(args[1]);
  const amount = action === 'reset' ? 0 : Number(args[2]?.replaceAll(',', ''));
  if (!edit || !userId || !Number.isInteger(amount) || amount < 0 || amount > MAX_XP) {
    return refuse(tr(config, 'Usage: {usage}', { usage: XP_USAGE }));
  }
  if (target?.user.bot) return refuse(tr(config, 'Bots do not have levels.'));
  // XP unlocks roles, so moderators cannot hand it to themselves.
  if (userId === actor.id && !isMemberAdmin(actor)) {
    return refuse(tr(config, 'Only administrators can change their own XP.'));
  }

  const { xp, level } = await editXp(guild.id, userId, (now) => edit(now, amount), target ? memberInfo(target) : null);
  if (target) await syncLevelRoles(target, config, level);
  await ctx.reply(
    tr(config, '<@{user}> now has **{xp} XP** and is level **{level}**.', {
      user: userId,
      xp: xp.toLocaleString('en-US'),
      level,
    })
  );
}

export async function executeLevelCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  const { commandName, guild, config, args } = ctx;
  if (!['rank', 'leaderboard', 'xp'].includes(commandName)) return false;
  if (!config.enabledPlugins?.levels) {
    await ctx.reply({ content: tr(config, 'Levels are off in this server.'), ephemeral: true });
    return true;
  }
  if (commandName === 'xp') {
    await changeXp(ctx);
  } else if (commandName === 'leaderboard') {
    await ctx.reply(await buildLeaderboard(guild, config, (Number.parseInt(args[0] ?? '', 10) || 1) - 1));
  } else {
    const target = args[0] ? await resolveGuildMember(guild, args.join(' ')) : ctx.member;
    if (!target) await ctx.reply({ content: tr(config, 'That member is not in this server.'), ephemeral: true });
    else if (target.user.bot) await ctx.reply({ content: tr(config, 'Bots do not have levels.'), ephemeral: true });
    else await ctx.reply(await buildRankReply(target, config));
  }
  return true;
}
