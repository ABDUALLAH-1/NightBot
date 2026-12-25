import { runNightNewsAction } from '../plugins/nightNews.js';
import type { UnifiedCommandContext } from './helpers.js';

export async function executeNightNewsCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  if (ctx.commandName !== 'nightnews') return false;
  const answer = await runNightNewsAction(ctx.args[0]?.toLowerCase(), ctx.member, ctx.config);
  await ctx.reply({ ...answer, ephemeral: true });
  return true;
}
