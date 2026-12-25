import path from 'node:path';
import { createTranslator, SHARED_ARABIC } from '@nightbot/shared';
import { describe, expect, it } from 'vitest';
import {
  allStrings,
  listedTexts,
  serverMessages,
  translatedTooEarly,
  unwrappedTexts,
} from '../../../scripts/text-audit.mjs';
import { UI_ARABIC } from '../i18n/ar-ui.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const WEB = path.join(ROOT, 'web/src');
const SERVER = path.join(ROOT, 'server/src');
const dictionary: Record<string, string> = { ...SHARED_ARABIC, ...UI_ARABIC };
const { translateLoose } = createTranslator(dictionary);

/** Stored values that `txWord` turns into words. */
const STORED_VALUES = [
  ...['pending', 'accepted', 'denied', 'approved', 'rejected'],
  ...['warn', 'mute', 'kick', 'softban', 'ban', 'disabled', 'delete', 'delete_warn'],
  ...['view', 'create', 'edit', 'send', 'overview', 'usage-logs', 'commands', 'settings'],
  ...['message', 'reaction', 'reactions', 'text', 'embed', 'components_v2', 'buttons'],
  ...['container', 'text_display', 'section', 'media_gallery', 'separator', 'button_row', 'user', 'role'],
  ...['none', 'sticky_if_not_bottom', 'always_delete_resend', 'custom_message'],
  ...['core', 'information', 'moderation', 'admin', 'roblox', 'utility', 'fun', 'automation', 'engagement'],
  ...['integrations', 'all', 'getting-started', 'guides', 'plugins', 'reference'],
].map((value) => value.charAt(0).toUpperCase() + value.slice(1).replace(/[-_]/g, ' '));
const UNITS = ['minutes', 'hours', 'days', 'weeks', 'months'];
/** Permission names in the Security and Tickets status (securityHealth.ts, tickets.ts), and schema messages in shared. */
const SENT_BY_NAME = [
  ...['Manage Roles', 'Timeout Members', 'Kick Members', 'Ban Members', 'Manage Channels', 'View Audit Log'],
  ...['View Channels', 'Send Messages', 'Embed Links', 'Attach Files', 'Read Message History'],
  ...['Move Members', 'Connect'],
  'Trusted Staff need a limit that is not lower than the normal one.',
  'The highest XP cannot be lower than the lowest XP.',
  'This time zone does not exist.',
  'The lowest amount is above the highest.',
  'This account id is not valid.',
  'The name of a counter needs {count} where the number goes.',
  ...['Write the message first.', 'This message has too many parts. Remove some.', 'This message is too long.'],
  ...['Only link buttons work in DMs.', 'The text can have at most 1900 characters.', 'Pick at least one role.'],
  ...['Pick a channel for the post.', 'Pick the role to ping.', 'Pick a date and time.'],
];

const messages = serverMessages([path.join(SERVER, 'api'), path.join(SERVER, 'services')]);
const isTranslated = (text: string) => translateLoose('ar', text) !== text;

describe('the dashboard in Arabic', () => {
  it('every text on a page goes through the translation', () => {
    expect(unwrappedTexts(WEB)).toEqual([]);
  });

  it('no text is translated before the language is known', () => {
    expect(translatedTooEarly(WEB)).toEqual([]);
  });

  it('labels in lists, stored values and server messages have Arabic', () => {
    const texts = [...listedTexts(WEB), ...STORED_VALUES, ...UNITS, ...SENT_BY_NAME, ...messages];
    expect(texts.filter((text) => !isTranslated(text))).toEqual([]);
  });

  it('has no Arabic for texts that no longer exist', () => {
    const used = new Set([...allStrings(WEB), ...STORED_VALUES, ...UNITS, ...SENT_BY_NAME]);
    const unusedKeys = Object.keys(UI_ARABIC).filter((key) => {
      if (used.has(key)) return false;
      const pattern = key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '(.+?)');
      return !messages.some((message) => new RegExp(`^${pattern}$`).test(message));
    });
    expect(unusedKeys).toEqual([]);
  });

  it('keeps the values of every text', () => {
    const values = (text: string) => (text.match(/\{[\w.]+\}/g) ?? []).sort();
    for (const [english, arabic] of Object.entries(UI_ARABIC)) {
      // "21st" makes no sense in an Arabic sentence, so that one text uses the plain number.
      if (english.includes('#{server.membersSuffix} member')) continue;
      expect(values(arabic), english).toEqual(values(english));
    }
  });
});
