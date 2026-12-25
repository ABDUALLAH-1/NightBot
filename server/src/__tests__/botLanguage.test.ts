/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord objects */
import { COMMAND_DURATION_BOUNDS, SHARED_ARABIC } from '@nightbot/shared';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { allStrings, unwrappedBotTexts } from '../../../scripts/text-audit.mjs';

vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => ({}), updateGuildConfig: vi.fn() }));

const { BOT_ARABIC } = await import('../i18n/ar.js');
const { DEFAULT_COLUMNS } = await import('../i18n/defaultTexts.js');
const { tr, trAction, trDuration, trListed } = await import('../i18n/index.js');
const { toReplyBody, checkModerationTarget } = await import('../bot/commands/helpers.js');
const { executeInfoCommand } = await import('../bot/commands/info.js');
const { executeAdminCommand } = await import('../bot/commands/admin.js');
const { buildSlashArgs, suggestDurations } = await import('../bot/commands/slashOptions.js');
const { reportFormFields } = await import('../bot/plugins/reports.js');
const { describeRoleChanges } = await import('../bot/plugins/logChanges.js');
const { resolvePresetReason } = await import('../services/caseService.js');

const arabic = { core: { language: 'ar', prefix: '!' } } as any;
const english = { core: { language: 'en', prefix: '!' } } as any;
const ARABIC_LETTERS = /[\u0621-\u064A]/;

describe('Bot Language', () => {
  it('every Arabic text keeps the values of the English one', () => {
    const values = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const [en, ar] of Object.entries({ ...SHARED_ARABIC, ...BOT_ARABIC })) {
      expect(values(ar), en).toEqual(values(en));
      expect(ar, en).toMatch(/[\u0621-\u064A]|NightBot|^NightNews$|\{\w+\}/);
    }
  });

  it('nothing goes to Discord without a translation, and no Arabic text is left over', () => {
    const SRC = path.resolve(import.meta.dirname, '..');
    expect(unwrappedBotTexts([path.join(SRC, 'bot'), path.join(SRC, 'scheduler')])).toEqual([]);
    const used = new Set([...allStrings(SRC), ...DEFAULT_COLUMNS]);
    const actions = [
      'WARN',
      'MUTE',
      'UNMUTE',
      'KICK',
      'SOFTBAN',
      'BAN',
      'UNBAN',
      'LOCK',
      'UNLOCK',
      'QUARANTINE',
      'UNQUARANTINE',
      'Yes',
      'No',
    ];
    expect(Object.keys(BOT_ARABIC).filter((key) => !used.has(key) && !actions.includes(key))).toEqual([]);
  });

  it('is English for servers that never chose one', () => {
    expect(tr({}, 'Done.')).toBe('Done.');
    expect(tr({ core: {} }, 'Done.')).toBe('Done.');
    expect(tr(arabic, 'Done.')).toBe('تم.');
  });

  it('names actions, durations and plugins', () => {
    expect(trAction(arabic, 'ban')).toBe('حظر');
    expect(trAction(english, 'ban')).toBe('BAN');
    expect(trDuration(arabic, 7_200_000)).toBe('ساعتين');
    expect(trListed(arabic, 'Welcome')).toBe('الترحيب');
  });

  const run = async (config: any, commandName: string, args: string[] = []) => {
    const replies: any[] = [];
    const ctx: any = {
      commandName,
      args,
      config: { enabledPlugins: {}, ...config },
      guild: {
        id: '1',
        name: 'Test',
        ownerId: '2',
        client: { ws: { ping: 40 }, guilds: { cache: new Map() } },
        members: { me: null },
        roles: { cache: new Map() },
      },
      member: {
        id: '3',
        guild: { ownerId: '2' },
        permissions: { has: () => false },
        roles: { highest: { position: 1 } },
      },
      reply: async (p: any) => void replies.push(toReplyBody(p, config)),
    };
    if (!(await executeInfoCommand(ctx))) await executeAdminCommand(ctx);
    return replies[0]?.content ?? JSON.stringify(replies[0]?.embeds[0].data);
  };

  it('command replies follow the server, and so does the list of commands', async () => {
    expect(await run(english, 'prefix')).toBe('Current server prefix is `!`');
    expect(await run(arabic, 'prefix')).toBe('البادئة الحالية للسيرفر هي \u2066`!`\u2069');
    expect(await run(arabic, 'prefix', ['?'])).toMatch(ARABIC_LETTERS);
    for (const args of [[], ['ban'], ['moderation'], ['plugins']]) {
      expect(await run(arabic, 'help', args)).toMatch(ARABIC_LETTERS);
    }
    expect(await run(arabic, 'plugins')).toContain('الترحيب');
    expect(await run(arabic, 'help')).toContain('`ban` (حظر)');
    expect(await run(arabic, 'help', ['حظر'])).toContain('باند');
    expect(await run(english, 'help')).not.toMatch(ARABIC_LETTERS);
  });

  it('errors, forms, logs and default reasons follow it too', () => {
    const mute = (config: any) => buildSlashArgs('mute', null, { user: '1', duration: 'soon' }, '9', config);
    expect(mute(english)).toBe('`soon` is not a duration. Try `10m`, `2h` or `7d`.');
    expect(mute(arabic)).toMatch(ARABIC_LETTERS);
    expect(suggestDurations('2h', COMMAND_DURATION_BOUNDS.mute, false, arabic)[0]).toEqual({
      name: '2h (ساعتين)',
      value: '2h',
    });

    const member: any = { id: '3', guild: { ownerId: '2', members: { me: null } }, client: { user: { id: '4' } } };
    expect(checkModerationTarget(member, null, '3')?.text).toBe('You cannot use this on yourself.');

    const report = { messageReasons: ['Spam'], allowCustomMessageReason: true, allowAnonymous: true };
    for (const field of reportFormFields('message', { ...arabic, report })) {
      expect(field.label).toMatch(ARABIC_LETTERS);
    }

    const role = { name: 'a', hexColor: '#111111', hoist: false, mentionable: false, permissions: { bitfield: 0n } };
    const changes = describeRoleChanges(arabic, role as any, { ...role, hoist: true } as any);
    expect(changes[0]!.text).toBe('**الظهور بشكل منفصل:** لا ← نعم');
    expect(resolvePresetReason('', [], tr(arabic, 'No reason provided'))).toBe('لم يُذكر سبب');
  });
});
