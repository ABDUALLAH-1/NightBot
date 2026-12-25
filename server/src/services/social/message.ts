import type { SocialAccount } from '@nightbot/shared';
import { ComponentType, EmbedBuilder, MessageFlags, type MessageCreateOptions } from 'discord.js';
import { tr, trDuration, type HasLanguage } from '../../i18n/index.js';
import { renderMessagePayload } from '../messageRenderer.js';

const COLORS = { youtube: 0xff0000, twitch: 0x9146ff, kick: 0x53fc18, over: 0x71717a } as const;

export interface AlertContent {
  title: string;
  url: string;
  category: string;
  /** Only for streams. */
  stream?: { thumbnailUrl: string | null; endedAt: Date | null; startedAt: Date };
}

/** Staff's own message, and for streams a box below it that changes when the stream ends. */
export async function buildAlert(
  cfg: HasLanguage,
  guild: { id: string; name: string },
  account: SocialAccount,
  content: AlertContent
): Promise<MessageCreateOptions> {
  const rendered = await renderMessagePayload(account.message, {
    scope: 'social',
    guild,
    social: { creator: account.name, title: content.title, url: content.url, category: content.category },
  });
  const role = account.pingRoleId;
  const allowedMentions = { parse: [], roles: role ? [role] : [] };
  const ping = role ? `<@&${role}>` : '';
  const { stream } = content;
  const ended = stream?.endedAt;
  const heading = ended
    ? tr(cfg, 'The stream has ended after {time}.', {
        time: trDuration(cfg, Math.max(60_000, ended.getTime() - stream.startedAt.getTime())),
      })
    : '';

  if (rendered.flags === MessageFlags.IsComponentsV2) {
    const extra = [ping, heading].filter(Boolean).map((text) => ({ type: ComponentType.TextDisplay, content: text }));
    const components = [...extra, ...(rendered.components ?? [])] as MessageCreateOptions['components'];
    return { ...rendered, components, allowedMentions };
  }

  const body: MessageCreateOptions = {
    ...rendered,
    content: [ping, rendered.content].filter(Boolean).join(' ').slice(0, 2000),
    allowedMentions,
  };
  if (!stream) return body;
  const embed = new EmbedBuilder()
    .setColor(ended ? COLORS.over : COLORS[account.platform])
    .setAuthor({ name: account.name.slice(0, 256), url: account.url })
    .setTitle((content.title || account.name).slice(0, 256))
    .setURL(content.url);
  const lines = [heading, content.category].filter(Boolean).join('\n');
  if (lines) embed.setDescription(lines);
  if (!ended && stream.thumbnailUrl?.startsWith('https://')) embed.setImage(stream.thumbnailUrl);
  return { ...body, embeds: [...(rendered.embeds ?? []), embed].slice(0, 10) };
}
