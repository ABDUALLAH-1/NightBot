import { createHash } from 'node:crypto';
import type { StarboardConfig } from '@nightbot/shared';
import { ReactionType, type MessageReaction, type TextChannel, type User } from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { StarboardPostModel } from '../../db/models/Community.js';
import { buildNightEmbed } from '../commands/helpers.js';
import { tr, type HasLanguage } from '../../i18n/index.js';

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

/** Stars on a message: ordinary reactions count once, super reactions by the configured weight. */
export async function countStars(
  reaction: MessageReaction,
  authorId: string,
  sb: Pick<StarboardConfig, 'allowSelfStar' | 'superReactionValue'>
): Promise<number> {
  const idsOf = async (type: ReactionType) => {
    const users = await reaction.users.fetch({ type }).catch(() => null);
    return users ? [...users.keys()] : [];
  };
  return computeStarboardWeight({
    regularUsers: await idsOf(ReactionType.Normal),
    superUsers: await idsOf(ReactionType.Super),
    authorId,
    allowSelfStar: sb.allowSelfStar,
    superReactionWeight: sb.superReactionValue ?? 1,
  });
}

export function starboardColor(
  sb: Pick<StarboardConfig, 'colorChoice' | 'embedColor'>,
  messageId: string,
  authorColor: string | null | undefined,
  botColor: string | null | undefined
): string {
  const chosen = sb.embedColor || '#f5a524';
  // Discord uses black for "no role color".
  const roleColor = (hex: string | null | undefined) => (hex && hex !== '#000000' ? hex : chosen);
  switch (sb.colorChoice) {
    case 'user_role':
      return roleColor(authorColor);
    case 'bot_role':
      return roleColor(botColor);
    case 'random':
      // Taken from the message id, so the color doesn't change every time someone adds a star.
      return `#${createHash('sha256').update(messageId).digest('hex').slice(0, 6)}`;
    default:
      return chosen;
  }
}

export function replyQuote(cfg: HasLanguage, authorName: string, content: string): string {
  const oneLine = content.replace(/\s+/g, ' ').trim();
  const shown = oneLine.length > 200 ? `${oneLine.slice(0, 200)}…` : oneLine;
  return tr(cfg, '> **Replying to {authorName}:** {shown}', { authorName, shown: shown || tr(cfg, '*attachment*') });
}

export function shouldBlockStarboardAttachments(isSourceChannelNsfw: boolean, isTargetChannelNsfw: boolean): boolean {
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

  const totalScore = await countStars(reaction, msg.author.id, sb);

  const existing = await StarboardPostModel.findOne({
    guildId: msg.guild.id,
    sourceMessageId: msg.id,
  });

  if (totalScore < sb.requiredReactions && !existing) return;

  const sourceNsfw = 'nsfw' in msg.channel && Boolean((msg.channel as TextChannel).nsfw);
  const targetNsfw = Boolean((targetChannel as TextChannel).nsfw);
  const blockAtt = shouldBlockStarboardAttachments(sourceNsfw, targetNsfw);

  const authorName = sb.showNickname && authorMember ? authorMember.displayName : msg.author.username;
  const embedColor = starboardColor(sb, msg.id, authorMember?.displayHexColor, msg.guild.members.me?.displayHexColor);

  const repliedTo =
    sb.showReplyContext && msg.reference?.messageId ? await msg.fetchReference().catch(() => null) : null;
  const quote = repliedTo ? `${replyQuote(cfg, repliedTo.author.username, repliedTo.content)}\n\n` : '';

  const embed = buildNightEmbed(
    '',
    `${quote}${(msg.content || '').slice(0, 3500)}\n\n[${tr(cfg, 'Jump to Message')}](${msg.url})`.trim(),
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
