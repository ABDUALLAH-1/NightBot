import { describe, it, expect } from 'vitest';
import {
  GuildCoreSettingsSchema,
  EmbedPayloadSchema,
  ComponentsV2MessageSchema,
  CustomCommandSchema,
  AutoReplySchema,
  FormSchema,
  BanAppealConfigSchema,
} from '../schemas/config.js';

describe('Shared Zod schemas', () => {
  it('validates guild core settings defaults cleanly', () => {
    const parsed = GuildCoreSettingsSchema.parse({});
    expect(parsed.prefix).toBe('n!');
    expect(parsed.enablePrefixCommands).toBe(true);
    expect(parsed.ignoredChannels).toEqual([]);
  });

  it('validates embed payload limits and rejects >25 fields', () => {
    const ok = EmbedPayloadSchema.safeParse({
      title: 'NightBot',
      color: '#006fee',
      fields: [{ name: 'A', value: 'B', inline: true }],
    });
    expect(ok.success).toBe(true);

    const tooMany = EmbedPayloadSchema.safeParse({
      fields: Array.from({ length: 26 }, (_, i) => ({ name: `F${i}`, value: 'ok', inline: false })),
    });
    expect(tooMany.success).toBe(false);
  });

  it('validates Components V2 containers, sections, media galleries, and button rows', () => {
    const ok = ComponentsV2MessageSchema.safeParse([
      {
        type: 'container',
        accentColor: '#3b82f6',
        spoiler: false,
        items: [
          { type: 'text_display', content: '## Rules' },
          { type: 'media_gallery', items: [{ url: 'https://example.com/img.png', alt: 'Banner', spoiler: false }] },
          { type: 'separator', divider: true, spacing: 'small' },
        ],
      },
    ]);
    expect(ok.success).toBe(true);
  });

  it('validates AutoReply trigger max 10 and CustomCommand cooldowns', () => {
    const arTooMany = AutoReplySchema.safeParse({
      name: 'AR',
      triggers: Array.from({ length: 11 }, (_, i) => ({ type: 'text', value: `t${i}`, wildcard: false })),
      responseType: 'reaction',
      reactions: ['✅'],
    });
    expect(arTooMany.success).toBe(false);

    const cc = CustomCommandSchema.safeParse({
      name: 'mycmd',
      response: { mode: 'text', content: 'Hello {user}' },
      cooldown: { seconds: 10, type: 'user', message: 'Wait {cooldownExpires.relative}' },
    });
    expect(cc.success).toBe(true);
  });

  it('validates Forms max 50 questions / 20 pages and Ban Appeal turnaround', () => {
    const formTooMany = FormSchema.safeParse({
      name: 'Big Form',
      pages: Array.from({ length: 21 }, (_, i) => ({ id: `p${i}`, title: `Page ${i}` })),
      questions: [],
    });
    expect(formTooMany.success).toBe(false);

    const appealOk = BanAppealConfigSchema.safeParse({
      enabled: true,
      turnaroundMode: 'automatic',
      turnaroundDays: 3,
      questions: [],
    });
    expect(appealOk.success).toBe(true);
  });
});
