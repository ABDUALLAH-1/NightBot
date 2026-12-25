import { MAX_COINS } from '@nightbot/shared';
import { tr } from '../../i18n/index.js';
import { buyRole } from '../../services/shop.js';
import { addCoins, balanceOf, claimDaily, editCoins, richest, spendCoins } from '../../services/wallet.js';
import {
  buildNightEmbed,
  isMemberAdmin,
  parseSnowflake,
  resolveGuildMember,
  type UnifiedCommandContext,
} from './helpers.js';

const DAY_MS = 86_400_000;
const COMMANDS = ['coins', 'daily', 'shop', 'bank'];
const number = (n: number) => n.toLocaleString('en-US');
const wholeAmount = (raw: string | undefined) => {
  const n = Number(raw?.replaceAll(',', ''));
  return Number.isInteger(n) && n >= 0 && n <= MAX_COINS ? n : null;
};

const hidden = (ctx: UnifiedCommandContext, content: string) => ctx.reply({ content, ephemeral: true });
const say = (ctx: UnifiedCommandContext, content: string) => ctx.reply({ content });
const usage = (ctx: UnifiedCommandContext, text: string) =>
  hidden(ctx, tr(ctx.config, 'Usage: {usage}', { usage: text }));

async function send(ctx: UnifiedCommandContext): Promise<void> {
  const { guild, config, member, args } = ctx;
  const target = await resolveGuildMember(guild, args[1]);
  const amount = wholeAmount(args[2]);
  if (!target || !amount) return void (await usage(ctx, '`coins send <user> <amount>`'));
  if (!config.economy.transfers) return void (await hidden(ctx, tr(config, 'Sending Coins is off in this server.')));
  if (target.user.bot || target.id === member.id) {
    return void (await hidden(ctx, tr(config, 'You cannot send Coins to this member.')));
  }
  const days = config.economy.minAccountDays;
  if (Date.now() - member.user.createdTimestamp < days * DAY_MS) {
    return void (await hidden(ctx, tr(config, 'Your account must be {days} days old to send Coins.', { days })));
  }
  if (!(await spendCoins(guild.id, member.id, amount))) {
    return void (await hidden(ctx, tr(config, 'You do not have enough Coins.')));
  }
  await addCoins(guild.id, target.id, amount);
  await say(ctx, tr(config, 'You sent **{amount} Coins** to <@{user}>.', { amount: number(amount), user: target.id }));
}

async function coins(ctx: UnifiedCommandContext): Promise<void> {
  const { guild, config, member, args } = ctx;
  const action = args[0]?.toLowerCase();
  if (action === 'send') return send(ctx);
  if (action === 'top') {
    const lines = (await richest(guild.id, 10)).map((w, i) =>
      tr(config, '**{place}.** <@{user}> · {count}', { place: i + 1, user: w.userId, count: number(w.coins) })
    );
    await ctx.reply({
      embed: buildNightEmbed(tr(config, 'Most Coins'), lines.join('\n') || tr(config, 'Nobody has any Coins yet.')),
    });
    return;
  }
  const rest = action === 'balance' ? args.slice(1) : args;
  const target = rest.length > 0 ? await resolveGuildMember(guild, rest.join(' ')) : member;
  if (!target) return void (await hidden(ctx, tr(config, 'That member is not in this server.')));
  await say(
    ctx,
    tr(config, '<@{user}> has **{amount} Coins**.', {
      user: target.id,
      amount: number(await balanceOf(guild.id, target.id)),
    })
  );
}

async function daily(ctx: UnifiedCommandContext): Promise<void> {
  const { guild, config, member } = ctx;
  const amount = config.economy.dailyAmount;
  if (amount === 0) return void (await hidden(ctx, tr(config, 'The daily reward is off in this server.')));
  const next = await claimDaily(guild.id, member.id, amount);
  if (next) {
    return void (await hidden(
      ctx,
      tr(config, 'You already took today’s reward. Come back <t:{time}:R>.', {
        time: Math.ceil(next.getTime() / 1000),
      })
    ));
  }
  await say(ctx, tr(config, 'You received **{amount} Coins**.', { amount: number(amount) }));
}

async function shop(ctx: UnifiedCommandContext): Promise<void> {
  const { guild, config, member, args } = ctx;
  const items = config.economy.shop.filter((i) => i.roleId && guild.roles.cache.has(i.roleId));
  const time = (hours: number) => (hours ? tr(config, 'for {hours} hours', { hours }) : tr(config, 'for good'));
  if (args[0]?.toLowerCase() !== 'buy') {
    const lines = items.map(
      (item, i) => `**${i + 1}.** <@&${item.roleId}> · ${number(item.price)} · ${time(item.hours)}`
    );
    await ctx.reply({
      embed: buildNightEmbed(
        tr(config, 'Shop'),
        lines.length
          ? `${lines.join('\n')}\n\n${tr(config, 'Buy with `/shop buy <number>`.')}`
          : tr(config, 'The shop is empty.')
      ),
    });
    return;
  }
  const item = items[Number(args[1]) - 1];
  if (!item) return void (await usage(ctx, '`shop buy <number>`'));
  const result = await buyRole(member, item, tr(config, 'Bought in the shop'));
  const name = guild.roles.cache.get(item.roleId!)!.name;
  const answers = {
    bought: 'You bought **{name}**.',
    unsafe: 'NightBot cannot give this role. Tell the server staff.',
    owned: 'You already have this role.',
    poor: 'You do not have enough Coins.',
    failed: 'The role could not be given. Your Coins were not taken.',
  } as const;
  await hidden(ctx, tr(config, answers[result], { name }));
}

const EDITS: Record<string, (coins: number, amount: number) => number> = {
  give: (coins, amount) => coins + amount,
  take: (coins, amount) => coins - amount,
  reset: () => 0,
};

async function bank(ctx: UnifiedCommandContext): Promise<void> {
  const { guild, config, member: actor, args } = ctx;
  const action = args[0]?.toLowerCase() ?? '';
  const edit = Object.hasOwn(EDITS, action) ? EDITS[action] : undefined;
  const target = await resolveGuildMember(guild, args[1]);
  const userId = target?.id ?? parseSnowflake(args[1]);
  const amount = action === 'reset' ? 0 : wholeAmount(args[2]);
  if (!edit || !userId || amount === null) {
    return void (await usage(ctx, '`bank give <user> <amount>`, `bank take <user> <amount>`, `bank reset <user>`'));
  }
  if (target?.user.bot) return void (await hidden(ctx, tr(config, 'Bots do not have Coins.')));
  // Coins buy roles, so moderators cannot hand them to themselves.
  if (userId === actor.id && !isMemberAdmin(actor)) {
    return void (await hidden(ctx, tr(config, 'Only administrators can change their own Coins.')));
  }
  const total = await editCoins(guild.id, userId, (now) => edit(now, amount));
  await say(ctx, tr(config, '<@{user}> has **{amount} Coins**.', { user: userId, amount: number(total) }));
}

export async function executeEconomyCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  if (!COMMANDS.includes(ctx.commandName)) return false;
  if (!ctx.config.enabledPlugins?.economy) {
    await hidden(ctx, tr(ctx.config, 'The Economy is off in this server.'));
    return true;
  }
  const run = { coins, daily, shop, bank }[ctx.commandName as 'coins' | 'daily' | 'shop' | 'bank'];
  await run(ctx);
  return true;
}
