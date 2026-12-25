import { describe, expect, it, vi } from 'vitest';
import { executeModerationCommand } from '../bot/commands/moderation.js';
import { buildModerationForm, moderationFormFields, readModerationForm } from '../bot/moderationForm.js';

const config = (over: object = {}) =>
  ({ core: { language: 'ar' }, moderation: { requireReasons: false, requireMuteDuration: false, ...over } }) as never;
const ids = (command: 'ban' | 'mute', over: object) =>
  moderationFormFields(command, config(over)).map((f) => `${f.id}${f.required ? '*' : ''}`);

describe('right-click Ban and Mute', () => {
  it('ask nothing when the server requires nothing', () => {
    expect(buildModerationForm('ban', '1', config())).toBeNull();
    expect(buildModerationForm('mute', '1', config())).toBeNull();
    expect(buildModerationForm('ban', '1', config({ requireMuteDuration: true }))).toBeNull();
  });

  it('ask for what the server requires', () => {
    expect(ids('ban', { requireReasons: true })).toEqual(['duration', 'reason*']);
    expect(ids('mute', { requireMuteDuration: true })).toEqual(['duration*', 'reason']);
    const form = buildModerationForm('ban', '1', config({ requireReasons: true }))!.toJSON();
    expect(form).toMatchObject({ custom_id: 'nb_mod:ban:1', title: 'حظر العضو' });
  });

  it('are turned back into the command that was asked for', () => {
    const fields = { getTextInputValue: (id: string) => ({ duration: '2h', reason: 'سبام متكرر' })[id] ?? '' };
    const read = (customId: string) =>
      readModerationForm({ customId, fields } as never, config({ requireReasons: true }));
    expect(read('nb_mod:mute:123')).toEqual({
      command: 'mute',
      args: ['123', 'سبام', 'متكرر'],
      explicitDuration: '2h',
    });
    expect(read('nb_mod:ban:123')?.command).toBe('ban');
    expect(read('nb_mod:kick:123')).toBeNull();
    expect(read('nb_other')).toBeNull();
  });
});

describe('"Require a reason"', () => {
  it.each(['kick', 'ban', 'softban'])('stops a %s without one', async (commandName) => {
    const TARGET = '222222222222222222';
    const punish = vi.fn(async () => null);
    const highest = (position: number) => ({ highest: { position } });
    const target = {
      id: TARGET,
      kickable: true,
      bannable: true,
      roles: highest(1),
      kick: punish,
      user: { username: 'x' },
    };
    const guild = {
      id: '1',
      ownerId: '9',
      client: { user: { id: '8' } },
      members: { me: { roles: highest(5) }, fetch: async () => target, ban: punish },
    };
    const replies: unknown[] = [];
    await executeModerationCommand({
      commandName,
      args: [TARGET],
      rawArgs: TARGET,
      guild,
      member: { id: '3', guild, client: guild.client, roles: highest(3) },
      authorId: '3',
      channelId: 'c',
      config: { core: {}, moderation: { requireReasons: true, presetReasons: [] } },
      reply: async (p: unknown) => void replies.push(p),
    } as never);
    expect(replies).toEqual(['A reason is required.']);
    expect(punish).not.toHaveBeenCalled();
  });
});
