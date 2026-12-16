import type { GuildEmoji, MessageReaction, TextChannel, User } from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { StarboardPostModel } from '../../db/models/Community.js';
import { buildNightEmbed } from '../commands/helpers.js';

export function computeStarboardWeight(params: {
  regularUsers: string[];
  superUsers: string[];
  authorId: string;
  allowSelfStar: boolean;
  superReactionWeight: number;
}): number {
  const reg = new Set(params.regularUsers);
  const sup = new Set(params.superUsers);
  if (!params.allowSelfStar) {
    reg.delete(params.authorId);
    sup.delete(params.authorId);
  }
  const weight = Math.max(1, params.superReactionWeight);
  return reg.size + sup.size * weight;
}

export function shouldBlockStarboardAttachments(
  isSourceChannelNsfw: boolean,
  isTargetChannelNsfw: boolean
): boolean {
  return isSourceChannelNsfw && !isTargetChannelNsfw;
}

function reactionMatchesEmoji(reaction: MessageReaction, configuredEmoji: string): boolean {
  const emoji = reaction.emoji;
  if (emoji.id && emoji.id === configuredEmoji) return true;
  if (emoji.name && emoji.name === configuredEmoji) return true;
  if (emoji instanceof Object && 'toString' in emoji && String(emoji) === configuredEmoji) return true;
  return false;
}

export async function handleStarboardReaction(
  reaction: MessageReaction,
  user: User,
  cfg: GuildConfigDoc
): Promise<void> {
  if (user.bot || !cfg.enabledPlugins?.starboard) return;
  const sb = cfg.starboard;
  if (!sb.channelId) return;

  if (reaction.partial) {
    await reaction.fetch().catch(() => null);
  }
  const msg = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
  if (!msg || !msg.guild || !msg.author) return;
  if (!reactionMatchesEmoji(reaction, sb.emoji || '⭐')) return;
  if (sb.ignoredChannels.includes(msg.channel.id)) return;

  const authorMember = await msg.guild.members.fetch(msg.author.id).catch(() => null);
  if (authorMember && sb.ignoredRoles.some((r) => authorMember.roles.cache.has(r))) return;

  const targetChannel = await msg.guild.channels.fetch(sb.channelId).catch(() => null);
  if (!targetChannel || !targetChannel.isTextBased() || targetChannel.isDMBased()) return;

  const users = await reaction.users.fetch().catch(() => null);
  const regularUsers = users ? [...users.keys()] : [];
  const totalScore = computeStarboardWeight({
    regularUsers,
    superUsers: [],
    authorId: msg.author.id,
    allowSelfStar: sb.allowSelfStar,
    superReactionWeight: sb.superReactionValue ?? 1,
  });

  const existing = await StarboardPostModel.findOne({
    guildId: msg.guild.id,
    sourceMessageId: msg.id,
  });

  if (totalScore < sb.requiredReactions && !existing) return;

  const sourceNsfw = 'nsfw' in msg.channel && Boolean((msg.channel as TextChannel).nsfw);
  const targetNsfw = Boolean((targetChannel as TextChannel).nsfw);
  const blockAtt = shouldBlockStarboardAttachments(sourceNsfw, targetNsfw);

  const authorName = sb.showNickname && authorMember ? authorMember.displayName : msg.author.username;
  const embedColor =
    sb.colorChoice === 'user_role' && authorMember?.displayHexColor && authorMember.displayHexColor !== '#000000'
      ? authorMember.displayHexColor
      : sb.colorChoice === 'bot_role' && msg.guild.members.me?.displayHexColor && msg.guild.members.me.displayHexColor !== '#000000'
        ? msg.guild.members.me.displayHexColor
        : sb.embedColor || '#f5a524';

  const embed = buildNightEmbed(
    '',
    `${msg.content || ''}\n\n[Jump to Message](${msg.url})`.trim(),
    embedColor
  )
    .setTitle(null)
    .setAuthor({ name: authorName, iconURL: msg.author.displayAvatarURL() });

  if (sb.showAttachments && !blockAtt) {
    const img = [...msg.attachments.values()].find((a) => (a.contentType ?? '').startsWith('image/'));
    if (img) embed.setImage(img.url);
  }

  const headerText = `${sb.emoji || '⭐'} **${totalScore}** | <#${msg.channel.id}>`;
  if (existing) {
    const sbMsg = await (targetChannel as TextChannel).messages.fetch(existing.starboardMessageId).catch(() => null);
    if (sbMsg) {
      await sbMsg.edit({ content: headerText, embeds: [embed] }).catch(() => null);
    }
    existing.starCount = totalScore;
    await existing.save();
  } else {
    const sent = await (targetChannel as TextChannel).send({ content: headerText, embeds: [embed] }).catch(() => null);
    if (sent) {
      await StarboardPostModel.create({
        guildId: msg.guild.id,
        sourceChannelId: msg.channel.id,
        sourceMessageId: msg.id,
        starboardMessageId: sent.id,
        authorId: msg.author.id,
        starCount: totalScore,
      });
    }
  }
}

export type _UnusedEmojiImport = GuildEmoji;
