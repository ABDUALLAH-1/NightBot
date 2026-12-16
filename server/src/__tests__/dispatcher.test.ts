import { describe, it, expect } from 'vitest';
import {
  extractModerationFlags,
  resolveTargetFromMessageOrArg,
} from '../bot/commands/dispatcher.js';

describe('Command Dispatcher helpers', () => {
  it('parses standard --silent and iOS em-dash —silent flags cleanly', () => {
    const a = extractModerationFlags('1h Being spammy --silent');
    expect(a.silent).toBe(true);
    expect(a.cleanInput).toBe('1h Being spammy');

    const b = extractModerationFlags('—silent 2h flooding');
    expect(b.silent).toBe(true);
    expect(b.cleanInput).toBe('2h flooding');

    const c = extractModerationFlags('No flags here');
    expect(c.silent).toBe(false);
    expect(c.cleanInput).toBe('No flags here');
  });

  it('resolves reply-to-moderate target when enabled and explicit target is omitted', () => {
    const res = resolveTargetFromMessageOrArg({
      explicitUserArg: null,
      repliedAuthorId: '123456789012345678',
      replyToModerateEnabled: true,
      restArgs: '1h Being naughty',
    });
    expect(res.targetUserId).toBe('123456789012345678');
    expect(res.remainingArgs).toBe('1h Being naughty');
  });
});
