import {
  DISCORD_LIMITS,
  type ComponentsV2Block,
  type ComponentsV2Button,
  type ComponentsV2InnerBlock,
  type EmbedPayload,
} from '@nightbot/shared';

function isValidHttpUrl(val?: string): boolean {
  if (!val) return false;
  try {
    const u = new URL(val);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function countComponentsV2Stats(blocks: ComponentsV2Block[]): {
  totalComponents: number;
  totalTextChars: number;
} {
  let totalComponents = 0;
  let totalTextChars = 0;

  const countInner = (block: ComponentsV2InnerBlock) => {
    totalComponents++;
    if (block.type === 'text_display') {
      totalTextChars += block.content.length;
    } else if (block.type === 'section') {
      totalComponents += block.texts.length;
      if (block.accessory) totalComponents++;
      for (const line of block.texts) totalTextChars += line.length;
    } else if (block.type === 'media_gallery') {
      totalComponents += block.items.length;
    } else if (block.type === 'button_row') {
      totalComponents += block.buttons.length;
    }
  };

  for (const b of blocks) {
    if (b.type === 'container') {
      totalComponents++;
      for (const item of b.items) countInner(item);
    } else {
      countInner(b);
    }
  }

  return { totalComponents, totalTextChars };
}

function validateButton(btn: ComponentsV2Button, errors: string[], prefix: string) {
  if ((btn.label ?? '').length > DISCORD_LIMITS.BUTTON_MAX_LABEL) {
    errors.push(`${prefix}: button label exceeds ${DISCORD_LIMITS.BUTTON_MAX_LABEL} characters.`);
  }
  if (btn.kind === 'link') {
    if (!isValidHttpUrl(btn.url)) {
      errors.push(`${prefix}: link button requires a valid http(s) URL.`);
    }
  } else if (btn.kind === 'role' && !btn.roleId) {
    errors.push(`${prefix}: role button must target a role.`);
  }
}

export function validateComponentsV2Message(blocks: ComponentsV2Block[]): string[] {
  const errors: string[] = [];
  const stats = countComponentsV2Stats(blocks);

  if (stats.totalComponents > DISCORD_LIMITS.COMPONENTS_V2_MAX_COMPONENTS) {
    errors.push(`Message uses ${stats.totalComponents}/${DISCORD_LIMITS.COMPONENTS_V2_MAX_COMPONENTS} components.`);
  }
  if (stats.totalTextChars > DISCORD_LIMITS.COMPONENTS_V2_MAX_TEXT_CHARS) {
    errors.push(
      `Total Text Display characters (${stats.totalTextChars}) exceed ${DISCORD_LIMITS.COMPONENTS_V2_MAX_TEXT_CHARS}.`
    );
  }

  const checkInner = (item: ComponentsV2InnerBlock, label: string) => {
    if (item.type === 'text_display') {
      if (!item.content.trim()) errors.push(`${label}: Text Display cannot be empty.`);
    } else if (item.type === 'section') {
      if (item.texts.length === 0 || item.texts.length > DISCORD_LIMITS.COMPONENTS_V2_MAX_TEXTS_PER_SECTION) {
        errors.push(
          `${label}: Section must have 1 to ${DISCORD_LIMITS.COMPONENTS_V2_MAX_TEXTS_PER_SECTION} text items.`
        );
      }
      if (item.accessory?.kind === 'thumbnail' && !isValidHttpUrl(item.accessory.url)) {
        errors.push(`${label}: Section thumbnail needs a valid URL.`);
      }
      if (item.accessory?.kind === 'button') {
        validateButton(item.accessory.button, errors, label);
      }
    } else if (item.type === 'media_gallery') {
      if (item.items.length === 0 || item.items.length > DISCORD_LIMITS.COMPONENTS_V2_MAX_GALLERY_ITEMS) {
        errors.push(`${label}: Media Gallery accepts 1 to ${DISCORD_LIMITS.COMPONENTS_V2_MAX_GALLERY_ITEMS} images.`);
      }
      item.items.forEach((m, i) => {
        if (!isValidHttpUrl(m.url)) errors.push(`${label} image #${i + 1}: valid URL required.`);
      });
    } else if (item.type === 'button_row') {
      if (item.buttons.length === 0 || item.buttons.length > DISCORD_LIMITS.COMPONENTS_V2_MAX_BUTTONS_PER_ROW) {
        errors.push(`${label}: Button Row accepts 1 to ${DISCORD_LIMITS.COMPONENTS_V2_MAX_BUTTONS_PER_ROW} buttons.`);
      }
      item.buttons.forEach((btn, i) => validateButton(btn, errors, `${label} button #${i + 1}`));
    }
  };

  blocks.forEach((block, idx) => {
    if (block.type === 'container') {
      block.items.forEach((item, subIdx) => checkInner(item, `Container #${idx + 1} block #${subIdx + 1}`));
    } else {
      checkInner(block, `Block #${idx + 1}`);
    }
  });

  return errors;
}

export function validateEmbedDraft(embed: EmbedPayload): string[] {
  const errors: string[] = [];

  if ((embed.title?.length ?? 0) > DISCORD_LIMITS.EMBED_MAX_TITLE) {
    errors.push(`Title exceeds ${DISCORD_LIMITS.EMBED_MAX_TITLE} characters.`);
  }
  if ((embed.description?.length ?? 0) > DISCORD_LIMITS.EMBED_MAX_DESCRIPTION) {
    errors.push(`Description exceeds ${DISCORD_LIMITS.EMBED_MAX_DESCRIPTION} characters.`);
  }
  if ((embed.authorName?.length ?? 0) > DISCORD_LIMITS.EMBED_MAX_AUTHOR_NAME) {
    errors.push(`Author name exceeds ${DISCORD_LIMITS.EMBED_MAX_AUTHOR_NAME} characters.`);
  }
  if ((embed.footerText?.length ?? 0) > DISCORD_LIMITS.EMBED_MAX_FOOTER_TEXT) {
    errors.push(`Footer text exceeds ${DISCORD_LIMITS.EMBED_MAX_FOOTER_TEXT} characters.`);
  }
  if ((embed.fields?.length ?? 0) > DISCORD_LIMITS.EMBED_MAX_FIELDS) {
    errors.push(`Embed cannot exceed ${DISCORD_LIMITS.EMBED_MAX_FIELDS} fields.`);
  }

  let total =
    (embed.title?.length ?? 0) +
    (embed.description?.length ?? 0) +
    (embed.authorName?.length ?? 0) +
    (embed.footerText?.length ?? 0);

  embed.fields?.forEach((f, i) => {
    total += f.name.length + f.value.length;
    if (f.name.length > DISCORD_LIMITS.EMBED_MAX_FIELD_NAME) {
      errors.push(`Field #${i + 1} name exceeds ${DISCORD_LIMITS.EMBED_MAX_FIELD_NAME} chars.`);
    }
    if (f.value.length > DISCORD_LIMITS.EMBED_MAX_FIELD_VALUE) {
      errors.push(`Field #${i + 1} value exceeds ${DISCORD_LIMITS.EMBED_MAX_FIELD_VALUE} chars.`);
    }
  });

  if (total > DISCORD_LIMITS.EMBED_TOTAL_CHARS) {
    errors.push(`Total embed characters (${total}) exceed ${DISCORD_LIMITS.EMBED_TOTAL_CHARS}.`);
  }

  return errors;
}
