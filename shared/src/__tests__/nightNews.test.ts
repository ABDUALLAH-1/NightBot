import { describe, expect, it } from 'vitest';
import { NightNewsConfigSchema, NightNewsIssueInputSchema, type NightNewsIssueInput } from '../schemas/nightNews.js';

const ROLE = '300000000000000001';
const CHANNEL = '400000000000000001';
const issue = (over: Partial<NightNewsIssueInput> = {}) => ({
  name: 'Update 1',
  message: { mode: 'text', content: 'Hello {user}' },
  audience: { kind: 'all', requiredRoles: [], excludedRoles: [] },
  channelPost: { enabled: false, channelId: null, ping: 'none', pingRoleId: null, subscribeButton: true },
  schedule: { mode: 'now', at: null, every: 1, unit: 'weeks' },
  ...over,
});
const problem = (over: object) => {
  const parsed = NightNewsIssueInputSchema.safeParse(issue(over));
  return parsed.success ? null : parsed.error.issues[0]!.message;
};
const buttons = (n: number, kind = 'link') => ({
  type: 'button_row',
  buttons: Array.from({ length: n }, () => ({ kind, label: 'Open', url: 'https://example.com', roleId: ROLE })),
});

describe('a NightNews Issue', () => {
  it('accepts a simple text', () => {
    expect(NightNewsIssueInputSchema.parse(issue()).name).toBe('Update 1');
  });

  it('refuses a message with nothing in it', () => {
    const empty = 'Write the message first.';
    expect(problem({ message: { mode: 'text', content: '  ' } })).toBe(empty);
    expect(problem({ message: { mode: 'embed', embed: { color: '#ffffff' } } })).toBe(empty);
    expect(problem({ message: { mode: 'components_v2', componentsV2: [] } })).toBe(empty);
    expect(problem({ message: { mode: 'embed', embed: { imageUrl: 'https://example.com/a.png' } } })).toBeNull();
  });

  it('leaves room for the ping above a text', () => {
    expect(problem({ message: { mode: 'text', content: 'a'.repeat(1900) } })).toBeNull();
    expect(problem({ message: { mode: 'text', content: 'a'.repeat(1901) } })).toBe(
      'The text can have at most 1900 characters.'
    );
  });

  it('only allows link buttons, because the others do nothing in a DM', () => {
    const text = 'Only link buttons work in DMs.';
    expect(problem({ message: { mode: 'components_v2', componentsV2: [buttons(1)] } })).toBeNull();
    expect(problem({ message: { mode: 'components_v2', componentsV2: [buttons(1, 'role')] } })).toBe(text);
    expect(
      problem({
        message: { mode: 'components_v2', componentsV2: [{ type: 'container', items: [buttons(1, 'role')] }] },
      })
    ).toBe(text);
    expect(
      problem({ message: { mode: 'text', content: 'Hi', interactionButton: { label: 'Go', style: 'blurple' } } })
    ).toBe(text);
  });

  it('leaves room for the Unsubscribe button in Components V2', () => {
    const rows = (n: number) => ({ mode: 'components_v2', componentsV2: Array.from({ length: n }, () => buttons(5)) });
    expect(problem({ message: rows(6) })).toBeNull(); // 36
    expect(problem({ message: rows(7) })).toBe('This message has too many parts. Remove some.');
  });

  it('needs what each choice asks for', () => {
    const post = { enabled: true, channelId: CHANNEL, ping: 'none', pingRoleId: null, subscribeButton: true };
    expect(problem({ audience: { kind: 'roles', requiredRoles: [], excludedRoles: [] } })).toBe(
      'Pick at least one role.'
    );
    expect(problem({ channelPost: { ...post, channelId: null } })).toBe('Pick a channel for the post.');
    expect(problem({ channelPost: { ...post, ping: 'role' } })).toBe('Pick the role to ping.');
    expect(problem({ schedule: { mode: 'at', at: null, every: 1, unit: 'weeks' } })).toBe('Pick a date and time.');
    expect(problem({ channelPost: { ...post, ping: 'role', pingRoleId: ROLE } })).toBeNull();
  });

  it('does not repeat more often than once an hour', () => {
    expect(problem({ schedule: { mode: 'repeat', at: null, every: 30, unit: 'minutes' } })).not.toBeNull();
    expect(problem({ schedule: { mode: 'repeat', at: null, every: 1, unit: 'hours' } })).toBeNull();
  });
});

describe('the NightNews settings', () => {
  const config = {
    subscriberRoles: [ROLE],
    button: { label: '', style: 'green' },
    inviteText: '',
    confirmText: '',
    showIn: { welcome: false, joinVerification: false },
    speed: { mode: 'auto', perMinute: 30 },
  };
  it('checks every value', () => {
    expect(NightNewsConfigSchema.safeParse(config).success).toBe(true);
    expect(NightNewsConfigSchema.safeParse({ ...config, speed: { mode: 'auto', perMinute: 0 } }).success).toBe(false);
    expect(NightNewsConfigSchema.safeParse({ ...config, subscriberRoles: ['x'] }).success).toBe(false);
    expect(NightNewsConfigSchema.safeParse({ ...config, ignoreLimits: true }).success).toBe(false);
  });
});
