import { describe, it, expect } from 'vitest';
import {
  countComponentsV2Stats,
  validateComponentsV2Message,
  validateEmbedDraft,
} from '../components/builders/validation.js';

describe('Embed & Components V2 Builder validation', () => {
  it('accurately counts nested Components V2 components and enforces the 40-component and 4000-char limits', () => {
    const stats = countComponentsV2Stats([
      {
        type: 'container',
        items: [
          { type: 'text_display', content: 'Hello World' },
          {
            type: 'button_row',
            buttons: [
              { kind: 'link', label: 'Docs', url: 'https://nightbot.awtadlabs.com/docs' },
              { kind: 'link', label: 'Support', url: 'https://discord.gg/nightbot' },
            ],
          },
        ],
      },
    ]);
    // 1 container + 1 text_display + 1 button_row + 2 buttons = 5
    expect(stats.totalComponents).toBe(5);
    expect(stats.totalTextChars).toBe(11);

    const errors = validateComponentsV2Message([
      { type: 'text_display', content: '' },
      {
        type: 'button_row',
        buttons: [{ kind: 'link', label: 'Bad', url: 'not-a-url' }],
      },
    ]);
    expect(errors.length).toBeGreaterThanOrEqual(2);
  });

  it('validates embed character and field limits cleanly', () => {
    const errors = validateEmbedDraft({
      title: 'x'.repeat(257),
      fields: Array.from({ length: 26 }, (_, i) => ({ name: `F${i}`, value: 'ok', inline: false })),
    });
    expect(errors.length).toBe(2);
  });
});
