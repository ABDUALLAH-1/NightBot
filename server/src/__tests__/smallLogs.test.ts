import { MessageFlags } from 'discord.js';
import { CustomCommandSchema } from '@nightbot/shared';
import { describe, expect, it } from 'vitest';
import { cooldownKey } from '../bot/plugins/customCommands.js';
import { wasJustPublished } from '../bot/wireEvents.js';

const flags = (...on: MessageFlags[]) => ({ has: (f: MessageFlags) => on.includes(f) });
const msg = (over: object = {}) => ({ partial: false, editedTimestamp: null, flags: flags(), ...over });

describe('announcement published', () => {
  const published = flags(MessageFlags.Crossposted);

  it('is noticed when the message gains the published flag', () => {
    expect(wasJustPublished(msg(), msg({ flags: published }))).toBe(true);
  });
  it('is not repeated when a published message is edited', () => {
    expect(wasJustPublished(msg({ flags: published }), msg({ flags: published, editedTimestamp: 5 }))).toBe(false);
    expect(wasJustPublished(msg({ partial: true, flags: null }), msg({ flags: published, editedTimestamp: 5 }))).toBe(
      false
    );
  });
  it('is not an ordinary edit', () => {
    expect(wasJustPublished(msg(), msg({ editedTimestamp: 5 }))).toBe(false);
  });
});

describe('custom command cooldowns', () => {
  it('a server-wide cooldown is shared by everyone', () => {
    expect(cooldownKey('g', 'hi', 'a', 'global')).toBe(cooldownKey('g', 'hi', 'b', 'global'));
  });
  it('a member cooldown is personal', () => {
    expect(cooldownKey('g', 'hi', 'a', 'user')).not.toBe(cooldownKey('g', 'hi', 'b', 'user'));
  });
  it('the server-wide choice can be saved', () => {
    const cooldown = { seconds: 5, type: 'global', message: '' };
    expect(CustomCommandSchema.safeParse({ name: 'hi', response: { mode: 'text' }, cooldown }).success).toBe(true);
  });
});
