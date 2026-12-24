import { QuarantineModel, type QuarantineDoc } from '../../db/models/Security.js';
import { tr, trText, type BotText } from '../../i18n/index.js';
import { resolvePresetReason } from '../../services/caseService.js';
import { quarantineMember, releaseMember, type QuarantineResult } from '../../services/quarantineService.js';
import {
  buildNightEmbed,
  checkModerationTarget,
  isMemberAdmin,
  parseSnowflake,
  type UnifiedCommandContext,
} from './helpers.js';
import { sendModLogEntry } from './moderation.js';

const REFUSED: Record<Extract<QuarantineResult, { ok: false }>['error'], BotText> = {
  owner: 'You cannot moderate the server owner.',
  bot: 'A bot cannot be put in quarantine. Kick it instead.',
  already: 'This member is already in quarantine.',
  refused: 'NightBot cannot act on this member. Move the NightBot role above theirs and check its permissions.',
};

async function add(ctx: UnifiedCommandContext, args: string[]): Promise<void> {
  const { guild, config } = ctx;
  if (!config.enabledPlugins?.security) {
    return void (await ctx.reply(tr(config, 'The Security plugin is off in this server.')));
  }
  const userId = parseSnowflake(args[0]);
  const member = userId ? await guild.members.fetch(userId).catch(() => null) : null;
  if (!member) return void (await ctx.reply(tr(config, 'Usage: {usage}', { usage: '`quarantine <user> [reason]`' })));
  const blocked = checkModerationTarget(ctx.member, member, member.id);
  if (blocked) return void (await ctx.reply({ content: trText(config, blocked), ephemeral: true }));
  const typed = args.slice(1).join(' ');
  if (config.moderation.requireReasons && !typed) return void (await ctx.reply(tr(config, 'A reason is required.')));
  const reason = resolvePresetReason(typed, config.moderation.presetReasons, tr(config, 'No reason provided'));

  const result = await quarantineMember({
    guild,
    cfg: config,
    member,
    moderatorId: ctx.authorId,
    reason,
    source: 'staff',
  });
  if (!result.ok) return void (await ctx.reply(tr(config, REFUSED[result.error])));
  await sendModLogEntry(ctx, result.caseNumber, 'quarantine', member.id, reason, null);
  const done = tr(config, '<@{user}> is in quarantine (Case #{number}). Their roles are saved for later.', {
    user: member.id,
    number: result.caseNumber,
  });
  await ctx.reply(
    result.held
      ? done
      : `${done}\n${tr(
          config,
          '⚠️ They still have power, because NightBot cannot take away everything: {roles}. Remove that yourself.',
          { roles: result.stuckRoles.map((name) => `**${name}**`).join(', ') || tr(config, 'Unknown') }
        )}`
  );
}

async function release(ctx: UnifiedCommandContext, rawUser: string | undefined): Promise<void> {
  const { guild, config, member } = ctx;
  const userId = parseSnowflake(rawUser);
  if (!userId) return void (await ctx.reply(tr(config, 'Usage: {usage}', { usage: '`quarantine release <user>`' })));
  const result = await releaseMember({
    guild,
    cfg: config,
    userId,
    actor: {
      id: member.id,
      isOwner: member.id === guild.ownerId,
      isAdmin: isMemberAdmin(member),
      highestPosition: member.roles.highest.position,
    },
  });
  if (!result.ok) return void (await ctx.reply(releaseError(ctx, result)));
  await sendModLogEntry(ctx, result.caseNumber, 'unquarantine', userId, tr(config, 'Released from quarantine'), null);
  await ctx.reply(
    tr(
      config,
      result.inServer
        ? '<@{user}> was released and has their roles back.'
        : '<@{user}> was released. They are not in the server, so their old roles are gone.',
      { user: userId }
    )
  );
}

function releaseError(
  { config }: Pick<UnifiedCommandContext, 'config'>,
  result: Extract<Awaited<ReturnType<typeof releaseMember>>, { ok: false }>
): string {
  switch (result.error) {
    case 'not_quarantined':
      return tr(config, 'This member is not in quarantine.');
    case 'owner_only':
      return tr(config, 'Anti-nuke stopped this member, so only the server owner can release them.');
    case 'self':
      return tr(config, 'You cannot use this on yourself.');
    case 'role':
      return tr(config, 'They had the role **{name}**, which you cannot give. Ask someone with a higher role.', {
        name: result.roleName,
      });
    case 'refused':
      return tr(config, REFUSED.refused);
  }
}

async function list(ctx: UnifiedCommandContext): Promise<void> {
  const { guild, config } = ctx;
  const held = await QuarantineModel.find({ guildId: guild.id, active: true })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean<QuarantineDoc[]>();
  await ctx.reply({
    embed: buildNightEmbed(
      tr(config, 'In quarantine ({count})', { count: held.length }),
      held
        .map((q) => `<@${q.userId}> <t:${Math.floor(new Date(q.createdAt).getTime() / 1000)}:R> · ${q.reason}`)
        .join('\n')
        .slice(0, 4000) || tr(config, 'Nobody is in quarantine.')
    ),
  });
}

export async function executeSecurityCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  if (ctx.commandName !== 'quarantine') return false;
  const [first, ...rest] = ctx.args;
  if (first?.toLowerCase() === 'release') await release(ctx, rest[0]);
  else if (first?.toLowerCase() === 'list') await list(ctx);
  else await add(ctx, first?.toLowerCase() === 'add' ? rest : ctx.args);
  return true;
}
