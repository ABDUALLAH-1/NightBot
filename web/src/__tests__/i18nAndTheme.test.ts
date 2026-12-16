import { describe, it, expect } from 'vitest';
import en from '../i18n/en.json';
import ar from '../i18n/ar.json';
import { parsePaletteQuery } from '../components/layout/paletteParser.js';

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe('i18n & Command Palette', () => {
  it('maintains 100% key parity between English (default) and Arabic translations with zero Circle branding', () => {
    const enKeys = collectKeys(en);
    const arKeys = collectKeys(ar);
    expect(enKeys).toEqual(arKeys);
    expect(enKeys.length).toBeGreaterThan(40);
    expect(JSON.stringify(en).toLowerCase()).not.toContain('circle');
    expect(JSON.stringify(ar).toLowerCase()).not.toContain('circle');
  });

  it('parses all 5 command palette search prefixes (*, >, /, #, ?) cleanly', () => {
    expect(parsePaletteQuery('*community')).toEqual({ mode: 'servers', query: 'community' });
    expect(parsePaletteQuery('>dark mode')).toEqual({ mode: 'actions', query: 'dark mode' });
    expect(parsePaletteQuery('/automod')).toEqual({ mode: 'plugins', query: 'automod' });
    expect(parsePaletteQuery('#log channel')).toEqual({ mode: 'settings', query: 'log channel' });
    expect(parsePaletteQuery('?variables')).toEqual({ mode: 'docs', query: 'variables' });
    expect(parsePaletteQuery('welcome')).toEqual({ mode: 'all', query: 'welcome' });
  });
});
