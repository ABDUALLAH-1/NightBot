import {
  DISCORD_LIMITS,
  type ComponentsV2Block,
  type ComponentsV2Button,
  type ComponentsV2InnerBlock,
  type EmbedPayload,
} from '@nightbot/shared';
import { tx } from '../../i18n/tx.js';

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
    errors.push(
      tx('{prefix}: button label exceeds {BUTTON_MAX_LABEL} characters.', {
        prefix,
        BUTTON_MAX_LABEL: DISCORD_LIMITS.BUTTON_MAX_LABEL,
      })
    );
  }
  if (btn.kind === 'link') {
    if (!isValidHttpUrl(btn.url)) {
      errors.push(tx('{prefix}: link button requires a valid http(s) URL.', { prefix }));
    }
  } else if (btn.kind === 'role' && !btn.roleId) {
    errors.push(tx('{prefix}: role button must target a role.', { prefix }));
  }
}

export function validateComponentsV2Message(blocks: ComponentsV2Block[]): string[] {
  const errors: string[] = [];
  const stats = countComponentsV2Stats(blocks);

  if (stats.totalComponents > DISCORD_LIMITS.COMPONENTS_V2_MAX_COMPONENTS) {
    errors.push(
      tx('Message uses {totalComponents}/{COMPONENTS_V2_MAX_COMPONENTS} components.', {
        totalComponents: stats.totalComponents,
        COMPONENTS_V2_MAX_COMPONENTS: DISCORD_LIMITS.COMPONENTS_V2_MAX_COMPONENTS,
      })
    );
  }
  if (stats.totalTextChars > DISCORD_LIMITS.COMPONENTS_V2_MAX_TEXT_CHARS) {
    errors.push(
      tx('Total Text Display characters ({totalTextChars}) exceed {COMPONENTS_V2_MAX_TEXT_CHARS}.', {
        totalTextChars: stats.totalTextChars,
        COMPONENTS_V2_MAX_TEXT_CHARS: DISCORD_LIMITS.COMPONENTS_V2_MAX_TEXT_CHARS,
      })
    );
  }

  const checkInner = (item: ComponentsV2InnerBlock, label: string) => {
    if (item.type === 'text_display') {
      if (!item.content.trim()) errors.push(tx('{label}: Text Display cannot be empty.', { label }));
    } else if (item.type === 'section') {
      if (item.texts.length === 0 || item.texts.length > DISCORD_LIMITS.COMPONENTS_V2_MAX_TEXTS_PER_SECTION) {
        errors.push(
          tx('{label}: Section must have 1 to {COMPONENTS_V2_MAX_TEXTS_PER_SECTION} text items.', {
            label,
            COMPONENTS_V2_MAX_TEXTS_PER_SECTION: DISCORD_LIMITS.COMPONENTS_V2_MAX_TEXTS_PER_SECTION,
          })
        );
      }
      if (item.accessory?.kind === 'thumbnail' && !isValidHttpUrl(item.accessory.url)) {
        errors.push(tx('{label}: Section thumbnail needs a valid URL.', { label }));
      }
      if (item.accessory?.kind === 'button') {
        validateButton(item.accessory.button, errors, label);
      }
    } else if (item.type === 'media_gallery') {
      if (item.items.length === 0 || item.items.length > DISCORD_LIMITS.COMPONENTS_V2_MAX_GALLERY_ITEMS) {
        errors.push(
          tx('{label}: Media Gallery accepts 1 to {COMPONENTS_V2_MAX_GALLERY_ITEMS} images.', {
            label,
            COMPONENTS_V2_MAX_GALLERY_ITEMS: DISCORD_LIMITS.COMPONENTS_V2_MAX_GALLERY_ITEMS,
          })
        );
      }
      item.items.forEach((m, i) => {
        if (!isValidHttpUrl(m.url)) errors.push(tx('{label} image #{i}: valid URL required.', { label, i: i + 1 }));
      });
    } else if (item.type === 'button_row') {
      if (item.buttons.length === 0 || item.buttons.length > DISCORD_LIMITS.COMPONENTS_V2_MAX_BUTTONS_PER_ROW) {
        errors.push(
          tx('{label}: Button Row accepts 1 to {COMPONENTS_V2_MAX_BUTTONS_PER_ROW} buttons.', {
            label,
            COMPONENTS_V2_MAX_BUTTONS_PER_ROW: DISCORD_LIMITS.COMPONENTS_V2_MAX_BUTTONS_PER_ROW,
          })
        );
      }
      item.buttons.forEach((btn, i) => validateButton(btn, errors, tx('{label} button #{i}', { label, i: i + 1 })));
    }
  };

  blocks.forEach((block, idx) => {
    if (block.type === 'container') {
      block.items.forEach((item, subIdx) =>
        checkInner(item, tx('Container #{idx} block #{subIdx}', { idx: idx + 1, subIdx: subIdx + 1 }))
      );
    } else {
      checkInner(block, tx('Block #{idx}', { idx: idx + 1 }));
    }
  });

  return errors;
}

export function validateEmbedDraft(embed: EmbedPayload): string[] {
  const errors: string[] = [];

  if ((embed.title?.length ?? 0) > DISCORD_LIMITS.EMBED_MAX_TITLE) {
    errors.push(tx('Title exceeds {EMBED_MAX_TITLE} characters.', { EMBED_MAX_TITLE: DISCORD_LIMITS.EMBED_MAX_TITLE }));
  }
  if ((embed.description?.length ?? 0) > DISCORD_LIMITS.EMBED_MAX_DESCRIPTION) {
    errors.push(
      tx('Description exceeds {EMBED_MAX_DESCRIPTION} characters.', {
        EMBED_MAX_DESCRIPTION: DISCORD_LIMITS.EMBED_MAX_DESCRIPTION,
      })
    );
  }
  if ((embed.authorName?.length ?? 0) > DISCORD_LIMITS.EMBED_MAX_AUTHOR_NAME) {
    errors.push(
      tx('Author name exceeds {EMBED_MAX_AUTHOR_NAME} characters.', {
        EMBED_MAX_AUTHOR_NAME: DISCORD_LIMITS.EMBED_MAX_AUTHOR_NAME,
      })
    );
  }
  if ((embed.footerText?.length ?? 0) > DISCORD_LIMITS.EMBED_MAX_FOOTER_TEXT) {
    errors.push(
      tx('Footer text exceeds {EMBED_MAX_FOOTER_TEXT} characters.', {
        EMBED_MAX_FOOTER_TEXT: DISCORD_LIMITS.EMBED_MAX_FOOTER_TEXT,
      })
    );
  }
  if ((embed.fields?.length ?? 0) > DISCORD_LIMITS.EMBED_MAX_FIELDS) {
    errors.push(
      tx('Embed cannot exceed {EMBED_MAX_FIELDS} fields.', { EMBED_MAX_FIELDS: DISCORD_LIMITS.EMBED_MAX_FIELDS })
    );
  }

  let total =
    (embed.title?.length ?? 0) +
    (embed.description?.length ?? 0) +
    (embed.authorName?.length ?? 0) +
    (embed.footerText?.length ?? 0);

  embed.fields?.forEach((f, i) => {
    total += f.name.length + f.value.length;
    if (f.name.length > DISCORD_LIMITS.EMBED_MAX_FIELD_NAME) {
      errors.push(
        tx('Field #{i} name exceeds {EMBED_MAX_FIELD_NAME} chars.', {
          i: i + 1,
          EMBED_MAX_FIELD_NAME: DISCORD_LIMITS.EMBED_MAX_FIELD_NAME,
        })
      );
    }
    if (f.value.length > DISCORD_LIMITS.EMBED_MAX_FIELD_VALUE) {
      errors.push(
        tx('Field #{i} value exceeds {EMBED_MAX_FIELD_VALUE} chars.', {
          i: i + 1,
          EMBED_MAX_FIELD_VALUE: DISCORD_LIMITS.EMBED_MAX_FIELD_VALUE,
        })
      );
    }
  });

  if (total > DISCORD_LIMITS.EMBED_TOTAL_CHARS) {
    errors.push(
      tx('Total embed characters ({total}) exceed {EMBED_TOTAL_CHARS}.', {
        total,
        EMBED_TOTAL_CHARS: DISCORD_LIMITS.EMBED_TOTAL_CHARS,
      })
    );
  }

  return errors;
}
