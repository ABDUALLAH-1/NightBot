import { describe, it, expect } from 'vitest';
import { NIGHTBOT_DOCS } from '../data/docsContent.js';
import { PLUGINS_REGISTRY } from '@nightbot/shared';

describe('Built-in NightBot docs catalog', () => {
  it('covers every one of the 18 plugins plus guides and variable reference without any Circle references', () => {
    const serialized = JSON.stringify(NIGHTBOT_DOCS).toLowerCase();
    expect(serialized).not.toContain('circle');
    expect(serialized).not.toContain('crcle');

    const slugs = new Set(NIGHTBOT_DOCS.map((d) => d.slug));
    for (const plugin of PLUGINS_REGISTRY) {
      expect(slugs.has(plugin.slug)).toBe(true);
    }
    expect(slugs.has('building-embeds')).toBe(true);
    expect(slugs.has('building-components-v2')).toBe(true);
    expect(slugs.has('variable-reference')).toBe(true);
    expect(slugs.has('command-palette')).toBe(true);
  });
});
