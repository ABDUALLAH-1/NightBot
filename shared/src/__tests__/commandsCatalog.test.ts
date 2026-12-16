import { describe, it, expect } from 'vitest';
import { PLUGINS_REGISTRY, DASHBOARD_PAGE_KEYS } from '../constants/plugins.js';
import {
  BUILT_IN_COMMANDS,
  CONTEXT_MENU_COMMANDS,
  FUN_COMMANDS,
} from '../constants/commands.js';
import { DISCORD_LIMITS } from '../constants/limits.js';

describe('NightBot shared catalog parity', () => {
  it('registers all 18 plugins unlocked with zero Circle branding', () => {
    expect(PLUGINS_REGISTRY).toHaveLength(18);
    const ids = new Set(PLUGINS_REGISTRY.map((p) => p.id));
    expect(ids.size).toBe(18);
    const serialized = JSON.stringify(PLUGINS_REGISTRY).toLowerCase();
    expect(serialized).not.toContain('circle');
    expect(serialized).not.toContain('crcle');
    expect(DASHBOARD_PAGE_KEYS.length).toBe(21);
  });

  it('exposes the full 61 core built-in commands across the 5 core categories plus 9 fun and 6 context commands', () => {
    const counts = BUILT_IN_COMMANDS.reduce<Record<string, number>>((acc, cmd) => {
      acc[cmd.category] = (acc[cmd.category] ?? 0) + 1;
      return acc;
    }, {});

    expect(counts.information).toBe(8);
    expect(counts.moderation).toBe(25);
    expect(counts.admin).toBe(14);
    expect(counts.roblox).toBe(3);
    expect(counts.utility).toBe(11);
    expect(BUILT_IN_COMMANDS).toHaveLength(61);
    expect(FUN_COMMANDS).toHaveLength(9);
    expect(CONTEXT_MENU_COMMANDS).toHaveLength(6);

    const coreUncancellable = BUILT_IN_COMMANDS.filter((c) => !c.canDisable).map((c) => c.name);
    expect(coreUncancellable.sort()).toEqual(['diagnose', 'help', 'ping']);
  });

  it('pins Discord API limits accurately', () => {
    expect(DISCORD_LIMITS.COMPONENTS_V2_MAX_COMPONENTS).toBe(40);
    expect(DISCORD_LIMITS.COMPONENTS_V2_MAX_TEXT_CHARS).toBe(4000);
    expect(DISCORD_LIMITS.FORM_MAX_QUESTIONS).toBe(50);
    expect(DISCORD_LIMITS.FORM_MAX_PAGES).toBe(20);
    expect(DISCORD_LIMITS.EMBED_MAX_FIELDS).toBe(25);
  });
});
