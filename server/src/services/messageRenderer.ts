import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  EmbedBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
  type BaseMessageOptions,
  type ColorResolvable,
  type MessageCreateOptions,
} from 'discord.js';
import type {
  ButtonStyleName,
  ComponentsV2Block,
  ComponentsV2Button,
  ComponentsV2InnerBlock,
  MessagePayload,
} from '@nightbot/shared';
import { resolveVariables, type VariableContext } from './variableEngine.js';

function parseHexColor(hex?: string): number | undefined {
  if (!hex) return undefined;
  const cleaned = hex.replace(/^#/, '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return undefined;
  return Number.parseInt(cleaned, 16);
}

function mapButtonStyle(style?: ButtonStyleName, isLink?: boolean): ButtonStyle {
  if (isLink || style === 'link') return ButtonStyle.Link;
  switch (style) {
    case 'grey':
      return ButtonStyle.Secondary;
    case 'green':
      return ButtonStyle.Success;
    case 'red':
      return ButtonStyle.Danger;
    case 'blurple':
    default:
      return ButtonStyle.Primary;
  }
}

async function buildDiscordButton(
  btn: ComponentsV2Button,
  ctx: VariableContext,
  fallbackIdx: number
): Promise<ButtonBuilder> {
  const builder = new ButtonBuilder();
  const label = btn.label ? (await resolveVariables(btn.label, ctx)).text : undefined;
  if (label) builder.setLabel(label);
  if (btn.emoji) builder.setEmoji(btn.emoji);

  if (btn.kind === 'link' && btn.url) {
    const resolvedUrl = (await resolveVariables(btn.url, ctx)).text;
    builder.setStyle(ButtonStyle.Link).setURL(resolvedUrl);
  } else if (btn.kind === 'role' && btn.roleId) {
    builder.setStyle(mapButtonStyle(btn.style)).setCustomId(`nb_rr:${btn.roleId}:${fallbackIdx}`);
  } else {
    const id = btn.interactionId || `nb_act:${fallbackIdx}`;
    builder.setStyle(mapButtonStyle(btn.style)).setCustomId(id);
  }
  return builder;
}

async function resolveSectionToComponents(
  block: Extract<ComponentsV2InnerBlock, { type: 'section' }>,
  ctx: VariableContext,
  btnSeed: number
): Promise<{ section?: SectionBuilder; fallbackTexts?: TextDisplayBuilder[] }> {
  const textDisplays: TextDisplayBuilder[] = [];
  for (const rawLine of block.texts) {
    const resolved = (await resolveVariables(rawLine, ctx)).text;
    if (resolved) {
      textDisplays.push(new TextDisplayBuilder().setContent(resolved));
    }
  }

  // Discord Components V2 requires every Section to carry an accessory;
  // downgrade accessory-less sections into standard TextDisplay blocks.
  if (!block.accessory) {
    return { fallbackTexts: textDisplays };
  }

  const section = new SectionBuilder();
  if (textDisplays.length > 0) {
    section.addTextDisplayComponents(...textDisplays);
  }

  if (block.accessory.kind === 'thumbnail') {
    const resolvedUrl = (await resolveVariables(block.accessory.url, ctx)).text;
    const thumb = new ThumbnailBuilder().setURL(resolvedUrl);
    if (block.accessory.alt) thumb.setDescription(block.accessory.alt);
    if (block.accessory.spoiler) thumb.setSpoiler(true);
    section.setThumbnailAccessory(thumb);
  } else {
    section.setButtonAccessory(await buildDiscordButton(block.accessory.button, ctx, btnSeed));
  }

  return { section };
}

async function buildContainerBlock(
  containerBlock: Extract<ComponentsV2Block, { type: 'container' }>,
  ctx: VariableContext
): Promise<ContainerBuilder> {
  const container = new ContainerBuilder();
  const accentInt = parseHexColor(containerBlock.accentColor);
  if (accentInt !== undefined) container.setAccentColor(accentInt);
  if (containerBlock.spoiler) container.setSpoiler(true);

  let btnIdx = 0;
  for (const item of containerBlock.items) {
    if (item.type === 'text_display') {
      const content = (await resolveVariables(item.content, ctx)).text;
      if (content) container.addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
    } else if (item.type === 'section') {
      const resolved = await resolveSectionToComponents(item, ctx, btnIdx++);
      if (resolved.section) {
        container.addSectionComponents(resolved.section);
      } else if (resolved.fallbackTexts && resolved.fallbackTexts.length > 0) {
        container.addTextDisplayComponents(...resolved.fallbackTexts);
      }
    } else if (item.type === 'separator') {
      container.addSeparatorComponents(
        new SeparatorBuilder()
          .setDivider(item.divider)
          .setSpacing(
            item.spacing === 'large' ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small
          )
      );
    } else if (item.type === 'media_gallery') {
      const gallery = new MediaGalleryBuilder();
      const galleryItems: MediaGalleryItemBuilder[] = [];
      for (const media of item.items) {
        const url = (await resolveVariables(media.url, ctx)).text;
        const gItem = new MediaGalleryItemBuilder().setURL(url);
        if (media.alt) gItem.setDescription(media.alt);
        if (media.spoiler) gItem.setSpoiler(true);
        galleryItems.push(gItem);
      }
      if (galleryItems.length > 0) {
        gallery.addItems(...galleryItems);
        container.addMediaGalleryComponents(gallery);
      }
    } else if (item.type === 'button_row') {
      const row = new ActionRowBuilder<ButtonBuilder>();
      for (const btn of item.buttons) {
        row.addComponents(await buildDiscordButton(btn, ctx, btnIdx++));
      }
      if (row.components.length > 0) {
        container.addActionRowComponents(row);
      }
    }
  }

  return container;
}

export async function renderMessagePayload(
  payload: MessagePayload,
  ctx: VariableContext
): Promise<MessageCreateOptions> {
  const allowedMentions =
    payload.allowMentions === false
      ? { parse: [] as Array<'everyone' | 'roles' | 'users'> }
      : undefined;

  if (payload.mode === 'components_v2') {
    const topComponents: Array<Record<string, unknown>> = [];
    let btnIdx = 0;

    for (const block of payload.componentsV2 ?? []) {
      if (block.type === 'container') {
        const built = await buildContainerBlock(block, ctx);
        topComponents.push(built.toJSON() as unknown as Record<string, unknown>);
      } else if (block.type === 'text_display') {
        const content = (await resolveVariables(block.content, ctx)).text;
        if (content) {
          topComponents.push(
            new TextDisplayBuilder().setContent(content).toJSON() as unknown as Record<string, unknown>
          );
        }
      } else if (block.type === 'section') {
        const resolved = await resolveSectionToComponents(block, ctx, btnIdx++);
        if (resolved.section) {
          topComponents.push(resolved.section.toJSON() as unknown as Record<string, unknown>);
        } else if (resolved.fallbackTexts) {
          for (const td of resolved.fallbackTexts) {
            topComponents.push(td.toJSON() as unknown as Record<string, unknown>);
          }
        }
      } else if (block.type === 'separator') {
        topComponents.push(
          new SeparatorBuilder()
            .setDivider(block.divider)
            .setSpacing(
              block.spacing === 'large' ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small
            )
            .toJSON() as unknown as Record<string, unknown>
        );
      } else if (block.type === 'media_gallery') {
        const gallery = new MediaGalleryBuilder();
        for (const media of block.items) {
          const url = (await resolveVariables(media.url, ctx)).text;
          const item = new MediaGalleryItemBuilder().setURL(url);
          if (media.alt) item.setDescription(media.alt);
          if (media.spoiler) item.setSpoiler(true);
          gallery.addItems(item);
        }
        topComponents.push(gallery.toJSON() as unknown as Record<string, unknown>);
      } else if (block.type === 'button_row') {
        const row = new ActionRowBuilder<ButtonBuilder>();
        for (const btn of block.buttons) {
          row.addComponents(await buildDiscordButton(btn, ctx, btnIdx++));
        }
        topComponents.push(row.toJSON() as unknown as Record<string, unknown>);
      }
    }

    return {
      flags: MessageFlags.IsComponentsV2,
      components: topComponents as unknown as BaseMessageOptions['components'],
      ...(allowedMentions ? { allowedMentions } : {}),
    };
  }

  const options: BaseMessageOptions = {};
  if (allowedMentions) options.allowedMentions = allowedMentions;

  if (payload.content) {
    const resolved = (await resolveVariables(payload.content, ctx)).text;
    if (resolved) options.content = resolved;
  }

  if (payload.mode === 'embed' && payload.embed) {
    const e = payload.embed;
    const eb = new EmbedBuilder();
    if (e.title) eb.setTitle((await resolveVariables(e.title, ctx)).text);
    if (e.titleUrl) eb.setURL((await resolveVariables(e.titleUrl, ctx)).text);
    if (e.description) eb.setDescription((await resolveVariables(e.description, ctx)).text);
    const colorInt = parseHexColor(e.color);
    if (colorInt !== undefined) eb.setColor(colorInt as ColorResolvable);
    if (e.authorName) {
      eb.setAuthor({
        name: (await resolveVariables(e.authorName, ctx)).text,
        url: e.authorUrl ? (await resolveVariables(e.authorUrl, ctx)).text : undefined,
        iconURL: e.authorIconUrl ? (await resolveVariables(e.authorIconUrl, ctx)).text : undefined,
      });
    }
    if (e.thumbnailUrl) eb.setThumbnail((await resolveVariables(e.thumbnailUrl, ctx)).text);
    if (e.imageUrl) eb.setImage((await resolveVariables(e.imageUrl, ctx)).text);
    if (e.footerText) {
      eb.setFooter({
        text: (await resolveVariables(e.footerText, ctx)).text,
        iconURL: e.footerIconUrl ? (await resolveVariables(e.footerIconUrl, ctx)).text : undefined,
      });
    }
    if (e.timestamp) eb.setTimestamp();
    if (e.fields && e.fields.length > 0) {
      const resolvedFields = await Promise.all(
        e.fields.map(async (f) => ({
          name: (await resolveVariables(f.name, ctx)).text || '\u200B',
          value: (await resolveVariables(f.value, ctx)).text || '\u200B',
          inline: Boolean(f.inline),
        }))
      );
      eb.addFields(resolvedFields);
    }
    options.embeds = [eb];
  }

  if (payload.interactionButton?.label) {
    const btnLabel = (await resolveVariables(payload.interactionButton.label, ctx)).text;
    const btn = new ButtonBuilder()
      .setCustomId('nb_msg_interact')
      .setLabel(btnLabel)
      .setStyle(mapButtonStyle(payload.interactionButton.style));
    if (payload.interactionButton.emoji) btn.setEmoji(payload.interactionButton.emoji);
    options.components = [new ActionRowBuilder<ButtonBuilder>().addComponents(btn)];
  }

  return options;
}
