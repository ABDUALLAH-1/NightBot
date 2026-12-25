import { ComponentType, EmbedBuilder, MessageFlags, type MessageCreateOptions } from 'discord.js';

const FILE_NAME = 'card.png';

/** Puts an Image Card into a message: inside the embed when it has room, otherwise below the text. */
export function attachCard(body: MessageCreateOptions, card: Buffer | null): MessageCreateOptions {
  if (!card) return body;
  const files = [...(body.files ?? []), { attachment: card, name: FILE_NAME }];
  const url = `attachment://${FILE_NAME}`;

  // Messages in the newer layout only show files that a component points to.
  if (body.flags === MessageFlags.IsComponentsV2) {
    const picture = { type: ComponentType.MediaGallery, items: [{ media: { url } }] };
    return { ...body, files, components: [...(body.components ?? []), picture] as MessageCreateOptions['components'] };
  }
  const [first, ...others] = body.embeds ?? [];
  if (!first) return { ...body, files };
  const embed = EmbedBuilder.from(first);
  if (embed.data.image) return { ...body, files };
  return { ...body, files, embeds: [embed.setImage(url), ...others] };
}

/** Discord refuses a message with nothing in it, for example when only the card was set and none could be drawn. */
export const hasContent = (body: MessageCreateOptions): boolean =>
  Boolean(
    body.content || body.embeds?.length || body.components?.length || body.files?.length || body.stickers?.length
  );
