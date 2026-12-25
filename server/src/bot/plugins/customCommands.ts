import { tr, trDuration } from '../../i18n/index.js';
import type { Message, MessageCreateOptions } from 'discord.js';
import type { MessagePayload } from '@nightbot/shared';
import { CustomCommandModel } from '../../db/models/Automation.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { markOwnDeletion } from '../../services/ownDeletions.js';
import { renderMessagePayload } from '../../services/messageRenderer.js';
import { checkCommandPermission } from '../../services/permissionService.js';
import { resolveVariables } from '../../services/variableEngine.js';
import { logCommandUse } from './logging.js';

const cooldownBuckets = new Map<string, number>();

// Forget expired cooldowns so the map does not grow for the lifetime of the process.
const cooldownSweep = setInterval(() => {
  const now = Date.now();
  for (const [key, readyAt] of cooldownBuckets) if (readyAt <= now) cooldownBuckets.delete(key);
}, 10 * 60_000);
cooldownSweep.unref?.();

/** A "global" cooldown is shared by the whole server; otherwise every member has their own. */
export function cooldownKey(guildId: string, command: string, userId: string, type?: 'user' | 'global'): string {
  return type === 'global' ? `${guildId}:${command}` : `${guildId}:${command}:${userId}`;
}

export async function handleCustomCommand(
  message: Message,
  commandName: string,
  rawArgsString: string,
  cfg: GuildConfigDoc,
  runNestedCommand: (cmdText: string) => Promise<void>,
  /** For slash commands: answers the command itself in place of a new message in the channel. */
  respond?: (body: MessageCreateOptions) => Promise<Message | null>
): Promise<boolean> {
  if (!message.guild || message.author.bot) return false;
  if (!cfg.enabledPlugins?.['custom-commands']) return false;

  const cmd = await CustomCommandModel.findOne({
    guildId: message.guild.id,
    name: commandName.toLowerCase(),
    enabled: true,
    trigger: respond ? { $in: ['slash', 'both'] } : { $ne: 'slash' },
  }).lean();
  if (!cmd) return false;

  const memberRoles = message.member ? [...message.member.roles.cache.keys()] : [];
  const isAdmin = Boolean(
    message.member?.permissions.has('Administrator') || message.member?.permissions.has('ManageGuild')
  );
  const isMod = Boolean(isAdmin || cfg.moderation.moderatorRoles.some((r) => memberRoles.includes(r)));
  const parentId = 'parentId' in message.channel ? message.channel.parentId : null;
  const perms = (cmd.permissions ?? {}) as Record<string, string[]>;

  const permCheck = checkCommandPermission({
    isBuiltIn: false,
    commandName: cmd.name,
    commandEnabled: cmd.enabled,
    canDisable: true,
    isGuildAdminOrManager: isAdmin,
    isServerMod: isMod,
    memberRoleIds: memberRoles,
    channelId: message.channel.id,
    parentChannelId: parentId,
    coreSettings: cfg.core,
    commandPerms: {
      requiredRoles: perms.requiredRoles ?? [],
      ignoredRoles: perms.ignoredRoles ?? [],
      requiredChannels: perms.requiredChannels ?? [],
      ignoredChannels: perms.ignoredChannels ?? [],
    },
  });

  if (!permCheck.allowed) {
    return true;
  }

  // Cooldown enforcement
  const cd = (cmd.cooldown ?? {}) as { seconds?: number; type?: 'user' | 'global'; message?: string };
  if (cd.seconds && cd.seconds > 0) {
    const scopeKey = cooldownKey(message.guild.id, cmd.name, message.author.id, cd.type);
    const nextReadyAt = cooldownBuckets.get(scopeKey) ?? 0;
    const now = Date.now();
    if (nextReadyAt > now) {
      const remSec = Math.ceil((nextReadyAt - now) / 1000);
      const remaining = trDuration(cfg, remSec * 1000);
      const cdMsg =
        cd.message ||
        tr(cfg, 'Please wait {time} before using `{command}` again.', { time: remaining, command: cmd.name });
      const resolved = await resolveVariables(cdMsg, {
        scope: 'custom_command',
        cooldown: { remainingSeconds: remSec, remainingText: remaining },
        user: { id: message.author.id, username: message.author.username },
      });
      await message.reply({ content: resolved.text, allowedMentions: { parse: [] } }).catch(() => null);
      return true;
    }
    cooldownBuckets.set(scopeKey, now + cd.seconds * 1000);
  }

  void logCommandUse({
    guild: message.guild,
    cfg,
    member: message.member,
    userId: message.author.id,
    channelId: message.channel.id,
    text: message.content,
  });

  const varCtx = {
    scope: 'custom_command' as const,
    guild: {
      id: message.guild.id,
      name: message.guild.name,
      prefix: cfg.core.prefix,
      memberCount: message.guild.memberCount,
      ownerId: message.guild.ownerId,
      premiumSubscriptionCount: message.guild.premiumSubscriptionCount ?? 0,
      premiumTier: message.guild.premiumTier,
    },
    channel: {
      id: message.channel.id,
      name: 'name' in message.channel && message.channel.name ? message.channel.name : 'channel',
      mention: `<#${message.channel.id}>`,
    },
    user: {
      id: message.author.id,
      username: message.author.username,
      globalName: message.author.globalName,
      nickname: message.member?.nickname,
      avatarURL: message.author.displayAvatarURL(),
    },
    rawArgsString,
  };

  const payload = {
    ...(cmd.response as MessagePayload),
    allowMentions: Boolean(cmd.allowMentions),
  };

  // Resolve top-level directives ({c!...}, {react:...}) on content or text_display
  const rawDirectiveSource = [
    payload.content ?? '',
    payload.embed?.description ?? '',
    ...(payload.componentsV2?.map((b) => JSON.stringify(b)) ?? []),
  ].join('\n');

  const directives = await resolveVariables(rawDirectiveSource, varCtx);
  for (const emoji of directives.reactEmojis) {
    await message.react(emoji).catch(() => null);
  }

  if (!cmd.suppressCommandOutput) {
    const rendered = await renderMessagePayload(payload, varCtx);
    const hasContent = Boolean(rendered.content || rendered.embeds?.length || rendered.components?.length);
    if (hasContent) {
      const targetChannel = cmd.responseChannelId
        ? await message.guild.channels.fetch(cmd.responseChannelId).catch(() => null)
        : message.channel;

      if (targetChannel && targetChannel.isTextBased() && !targetChannel.isDMBased()) {
        const sent =
          respond && !cmd.responseChannelId
            ? await respond(rendered as MessageCreateOptions)
            : await targetChannel.send(rendered).catch(() => null);
        if (sent && cmd.deleteAfterSec && cmd.deleteAfterSec > 0) {
          setTimeout(() => void sent.delete().catch(() => null), cmd.deleteAfterSec * 1000);
        }
      }
    }
  }

  for (const nested of directives.nestedCommands) {
    await runNestedCommand(nested);
  }

  if (cmd.deleteTrigger && message.deletable) {
    markOwnDeletion(message.id);
    await message.delete().catch(() => null);
  }

  return true;
}
