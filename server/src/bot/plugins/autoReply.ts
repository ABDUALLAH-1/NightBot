import type { Message } from 'discord.js';
import type { MessagePayload } from '@nightbot/shared';
import { AutoReplyModel } from '../../db/models/Automation.js';
import { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { renderMessagePayload } from '../../services/messageRenderer.js';
import { markOwnDeletion } from '../../services/ownDeletions.js';
import { checkCommandPermission } from '../../services/permissionService.js';

export type AutoReplyTriggerType =
  | 'text'
  | 'boost'
  | 'boost_level_1'
  | 'boost_level_2'
  | 'boost_level_3'
  | 'pin'
  | 'discord_invite'
  | 'spotify_invite'
  | 'poll'
  | 'sticker'
  | 'specific_sticker'
  | 'custom_emoji'
  | 'specific_emoji'
  | 'image'
  | 'video'
  | 'file';

export interface AutoReplyTriggerRule {
  type: AutoReplyTriggerType;
  value: string;
  wildcard: boolean;
}

export interface AutoReplyRuleInput {
  id: string;
  name: string;
  enabled: boolean;
  triggers: AutoReplyTriggerRule[];
}

export interface AutoReplyEventContext {
  eventType: 'message' | 'boost' | 'pin';
  content?: string;
  boostTier?: number;
  hasDiscordInvite?: boolean;
  hasSpotifyInvite?: boolean;
  hasPoll?: boolean;
  hasSticker?: boolean;
  stickerIds?: string[];
  customEmojiIds?: string[];
  hasImage?: boolean;
  hasVideo?: boolean;
  hasFile?: boolean;
}

export function matchesAutoReplyRule(rule: AutoReplyRuleInput, ctx: AutoReplyEventContext): boolean {
  if (!rule.enabled || rule.triggers.length === 0) return false;
  const text = ctx.content ?? '';
  const lower = text.toLowerCase();

  return rule.triggers.some((t) => {
    switch (t.type) {
      case 'text': {
        if (ctx.eventType !== 'message') return false;
        if (t.value === '{*}') return true;
        const needle = t.value.trim().toLowerCase();
        if (!needle) return false;
        return t.wildcard ? lower.includes(needle) : lower.trim() === needle;
      }
      case 'boost':
        return ctx.eventType === 'boost';
      case 'boost_level_1':
        return ctx.eventType === 'boost' && (ctx.boostTier ?? 0) >= 1;
      case 'boost_level_2':
        return ctx.eventType === 'boost' && (ctx.boostTier ?? 0) >= 2;
      case 'boost_level_3':
        return ctx.eventType === 'boost' && (ctx.boostTier ?? 0) >= 3;
      case 'pin':
        return ctx.eventType === 'pin';
      case 'discord_invite':
        return Boolean(ctx.hasDiscordInvite || /(?:discord\.gg|discord\.com\/invite)\/[a-zA-Z0-9-]+/i.test(text));
      case 'spotify_invite':
        return Boolean(ctx.hasSpotifyInvite || lower.includes('open.spotify.com/'));
      case 'poll':
        return Boolean(ctx.hasPoll);
      case 'sticker':
        return Boolean(ctx.hasSticker || (ctx.stickerIds?.length ?? 0) > 0);
      case 'specific_sticker':
        return Boolean(ctx.stickerIds?.includes(t.value));
      case 'custom_emoji':
        return (ctx.customEmojiIds?.length ?? 0) > 0;
      case 'specific_emoji':
        return Boolean(ctx.customEmojiIds?.includes(t.value));
      case 'image':
        return Boolean(ctx.hasImage);
      case 'video':
        return Boolean(ctx.hasVideo);
      case 'file':
        return Boolean(ctx.hasFile);
      default:
        return false;
    }
  });
}

export function extractAutoReplyContextFromMessage(message: Message): AutoReplyEventContext {
  const customEmojiIds: string[] = [];
  for (const m of message.content.matchAll(/<a?:[a-zA-Z0-9_]+:(\d+)>/g)) {
    customEmojiIds.push(m[1]);
  }
  const attachments = [...message.attachments.values()];
  const hasImage = attachments.some((a) => (a.contentType ?? '').startsWith('image/'));
  const hasVideo = attachments.some((a) => (a.contentType ?? '').startsWith('video/'));
  const hasFile = attachments.length > 0 && !hasImage && !hasVideo;
  const stickerIds = [...message.stickers.keys()];

  let eventType: AutoReplyEventContext['eventType'] = 'message';
  if (message.type === 8 || message.type === 9 || message.type === 10 || message.type === 11) {
    eventType = 'boost';
  } else if (message.type === 6) {
    eventType = 'pin';
  }

  return {
    eventType,
    content: message.content,
    boostTier: message.guild?.premiumTier ?? 0,
    hasDiscordInvite: /(?:discord\.gg|discord\.com\/invite)\/[a-zA-Z0-9-]+/i.test(message.content),
    hasSpotifyInvite: message.content.toLowerCase().includes('open.spotify.com/'),
    hasPoll: Boolean(message.poll),
    hasSticker: stickerIds.length > 0,
    stickerIds,
    customEmojiIds,
    hasImage,
    hasVideo,
    hasFile,
  };
}

export async function handleAutoReply(message: Message, cfg: GuildConfigDoc): Promise<boolean> {
  if (!message.guild || message.author.bot) return false;
  if (!cfg.enabledPlugins?.['auto-reply']) return false;

  const rules = await AutoReplyModel.find({ guildId: message.guild.id, enabled: true }).lean();
  if (rules.length === 0) return false;

  const evCtx = extractAutoReplyContextFromMessage(message);
  const memberRoles = message.member ? [...message.member.roles.cache.keys()] : [];
  const isAdmin = Boolean(
    message.member?.permissions.has('Administrator') || message.member?.permissions.has('ManageGuild')
  );
  const isMod = Boolean(isAdmin || cfg.moderation.moderatorRoles.some((r) => memberRoles.includes(r)));
  const parentId = 'parentId' in message.channel ? message.channel.parentId : null;

  for (const rule of rules) {
    const matched = matchesAutoReplyRule(
      {
        id: String(rule._id),
        name: rule.name,
        enabled: rule.enabled,
        triggers: (rule.triggers ?? []) as AutoReplyTriggerRule[],
      },
      evCtx
    );
    if (!matched) continue;

    const perms = (rule.permissions ?? {}) as Record<string, string[]>;
    const permCheck = checkCommandPermission({
      isBuiltIn: false,
      commandName: `autoreply:${rule.name}`,
      commandEnabled: true,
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
    if (!permCheck.allowed) continue;

    if (rule.responseType === 'reaction') {
      for (const emoji of (rule.reactions ?? []).slice(0, 10)) {
        await message.react(emoji).catch(() => null);
      }
      return true;
    }

    if (rule.message) {
      const payload = {
        ...(rule.message as MessagePayload),
        allowMentions: Boolean(rule.allowMentions),
      };
      const rendered = await renderMessagePayload(payload, {
        scope: 'auto_reply',
        guild: {
          id: message.guild.id,
          name: message.guild.name,
          memberCount: message.guild.memberCount,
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
      });

      const targetChannel = rule.responseChannelId
        ? await message.guild.channels.fetch(rule.responseChannelId).catch(() => null)
        : message.channel;

      if (targetChannel && targetChannel.isTextBased() && !targetChannel.isDMBased()) {
        const sent =
          rule.useReply && targetChannel.id === message.channel.id
            ? await message.reply(rendered).catch(() => null)
            : await targetChannel.send(rendered).catch(() => null);

        if (rule.deleteTrigger && message.deletable) {
          markOwnDeletion(message.id);
          await message.delete().catch(() => null);
        }
        if (sent && rule.deleteAfterSec && rule.deleteAfterSec > 0) {
          setTimeout(() => {
            void sent.delete().catch(() => null);
          }, rule.deleteAfterSec * 1000);
        }
      }
    }
    return true;
  }

  return false;
}
