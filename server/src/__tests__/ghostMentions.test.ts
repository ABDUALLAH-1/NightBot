import { describe, expect, it } from 'vitest';
import { evaluateGhostMention, type GhostMentionInput } from '../bot/plugins/automodEngine.js';
import { isOwnDeletion, markOwnDeletion } from '../services/ownDeletions.js';

const settings = (over: object = {}) =>
  ({
    ignoredChannels: ['quiet'],
    ignoredCategories: [],
    ignoredRoles: ['trusted'],
    filters: { ghostMentions: { action: 'warn', windowSec: 60, ...over } },
  }) as never;

const base: GhostMentionInput = {
  channelId: 'ch',
  parentId: null,
  authorId: 'author',
  memberRoleIds: [],
  isBot: false,
  isModeratorOrAdmin: false,
  mentionedUserIds: ['victim'],
  mentionedRoleIds: [],
  createdAtMs: 1_000_000,
  deletedAtMs: 1_010_000,
};

describe('ghost mentions', () => {
  it('a ping deleted soon after sending is caught', () => {
    expect(evaluateGhostMention(base, settings())).toMatchObject({ filterKey: 'ghostMentions', action: 'warn' });
  });

  it('a deleted role ping is caught too', () => {
    const input = { ...base, mentionedUserIds: [], mentionedRoleIds: ['role'] };
    expect(evaluateGhostMention(input, settings())).not.toBeNull();
  });

  it.each<[string, Partial<GhostMentionInput>]>([
    ['old messages', { deletedAtMs: base.createdAtMs + 61_000 }],
    ['messages with no ping', { mentionedUserIds: [] }],
    ['people who only mention themselves', { mentionedUserIds: ['author'] }],
    ['moderators', { isModeratorOrAdmin: true }],
    ['bots', { isBot: true }],
    ['ignored channels', { channelId: 'quiet' }],
    ['ignored roles', { memberRoleIds: ['trusted'] }],
  ])('%s are left alone', (_name, over) => {
    expect(evaluateGhostMention({ ...base, ...over }, settings())).toBeNull();
  });

  it('does nothing while the filter is off', () => {
    expect(evaluateGhostMention(base, settings({ action: 'disabled' }))).toBeNull();
  });
});

describe("NightBot's own deletions", () => {
  it('are remembered briefly so they are never blamed on the author', () => {
    markOwnDeletion('m1', 1_000);
    expect(isOwnDeletion('m1', 2_000)).toBe(true);
    expect(isOwnDeletion('m2', 2_000)).toBe(false);
    expect(isOwnDeletion('m1', 1_000 + 120_000)).toBe(false);
  });
});
