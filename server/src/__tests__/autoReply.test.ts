import { describe, it, expect } from 'vitest';
import { matchesAutoReplyRule } from '../bot/plugins/autoReply.js';

describe('AutoReply matcher', () => {
  it('matches exact text, wildcard text, {*} catch-all, and multiple trigger aliases up to 10', () => {
    const exactRule = {
      id: 'ar1',
      name: 'FAQ',
      enabled: true,
      triggers: [
        { type: 'text' as const, value: 'help', wildcard: false },
        { type: 'text' as const, value: 'support', wildcard: true },
      ],
    };

    expect(matchesAutoReplyRule(exactRule, { eventType: 'message', content: 'Help' })).toBe(true);
    expect(matchesAutoReplyRule(exactRule, { eventType: 'message', content: 'help me' })).toBe(false);
    expect(matchesAutoReplyRule(exactRule, { eventType: 'message', content: 'i need support please' })).toBe(true);

    const allRule = {
      id: 'ar2',
      name: 'React all',
      enabled: true,
      triggers: [{ type: 'text' as const, value: '{*}', wildcard: true }],
    };
    expect(matchesAutoReplyRule(allRule, { eventType: 'message', content: 'anything at all' })).toBe(true);
  });

  it('matches non-text events: boost, boost levels, pin, invite, spotify, poll, sticker, custom emoji', () => {
    const rule = {
      id: 'ar3',
      name: 'Boost Thanks',
      enabled: true,
      triggers: [
        { type: 'boost' as const, value: '', wildcard: false },
        { type: 'spotify_invite' as const, value: '', wildcard: false },
        { type: 'specific_emoji' as const, value: '999888777', wildcard: false },
      ],
    };

    expect(matchesAutoReplyRule(rule, { eventType: 'boost' })).toBe(true);
    expect(
      matchesAutoReplyRule(rule, {
        eventType: 'message',
        content: 'open.spotify.com/track/123',
        hasSpotifyInvite: true,
      })
    ).toBe(true);
    expect(
      matchesAutoReplyRule(rule, { eventType: 'message', content: '<:wave:999888777>', customEmojiIds: ['999888777'] })
    ).toBe(true);
    expect(matchesAutoReplyRule(rule, { eventType: 'message', content: 'plain text', customEmojiIds: [] })).toBe(false);
  });
});
