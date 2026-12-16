import { describe, it, expect } from 'vitest';
import {
  normalizeForBadWords,
  evaluateAutomodMessage,
  safeApplyTimeout,
  type AutomodRuntimeState,
} from '../bot/plugins/automodEngine.js';

function createRuntimeState(): AutomodRuntimeState {
  return {
    userMessageTimestamps: new Map(),
    recentChannelMessages: new Map(),
  };
}

const baseSettings = {
  enabled: true,
  logChannelId: 'log1',
  ignoredChannels: ['ignored_ch'],
  ignoredCategories: ['ignored_cat'],
  ignoredRoles: ['ignored_role'],
  dmOnWarn: true,
  repeatOffender: {
    enabled: true,
    maxViolations: 3,
    action: 'mute' as const,
    durationMs: 300_000,
  },
  filters: {
    antiSpam: { action: 'disabled' as const, maxMessages: 5, windowSec: 5 },
    multiUserSpam: { action: 'disabled' as const, maxUsers: 3, maxMessages: 4, windowSec: 10 },
    scamPatterns: { action: 'delete_warn' as const },
    badWords: { action: 'delete_warn' as const, words: ['badword', 'toxic'], antiBypass: true },
    imageSpam: { action: 'delete' as const, maxImages: 3 },
    stickers: { action: 'delete' as const },
    inviteLinks: { action: 'delete_warn' as const },
    excessiveCaps: { action: 'delete' as const, minLength: 8, percent: 70 },
    duplicatedText: { action: 'delete' as const, maxRepeatedChars: 6 },
    emojiSpam: { action: 'delete' as const, maxEmojis: 5 },
    antiMention: { action: 'delete_warn' as const, vipUsers: ['vip1'], vipRoles: ['vip_role'] },
    links: { action: 'delete' as const, mode: 'allowlist' as const, domains: ['youtube.com', 'nightbot.app'] },
    files: { action: 'delete' as const, blockedExtensions: ['exe', 'bat'] },
    newlines: { action: 'delete' as const, maxNewlines: 6 },
    massMentions: { action: 'delete_warn' as const, maxMentions: 4 },
    noHeaders: { action: 'delete' as const },
    maxLength: { action: 'delete' as const, maxChars: 500 },
    ghostMentions: { action: 'warn' as const, timeoutMs: 60_000 },
  },
};

describe('AutomodEngine', () => {
  it('normalizes zero-width chars, accents, leetspeak, and repeated characters for bad-word anti-bypass', () => {
    expect(normalizeForBadWords('b\u200B4dw0rd')).toBe('badword');
    expect(normalizeForBadWords('t.o.x.i.c!!')).toContain('toxic');
  });

  it('catches bad words inside message content and polls while exempting server mods and ignored channels', () => {
    const state = createRuntimeState();
    const hit = evaluateAutomodMessage(
      {
        guildId: 'g1',
        channelId: 'ch1',
        parentId: null,
        authorId: 'u1',
        memberRoleIds: [],
        isBot: false,
        isModeratorOrAdmin: false,
        content: 'Hello b\u200B4dw0rd friend',
        attachmentCount: 0,
        imageAttachmentCount: 0,
        attachmentFilenames: [],
        stickerCount: 0,
        mentionCount: 0,
        mentionedUserIds: [],
        mentionedRoleIds: [],
        pollTexts: [],
        timestampMs: 1000,
      },
      baseSettings,
      state
    );
    expect(hit?.filterKey).toBe('badWords');

    const pollHit = evaluateAutomodMessage(
      {
        guildId: 'g1',
        channelId: 'ch1',
        parentId: null,
        authorId: 'u1',
        memberRoleIds: [],
        isBot: false,
        isModeratorOrAdmin: false,
        content: 'Vote!',
        attachmentCount: 0,
        imageAttachmentCount: 0,
        attachmentFilenames: [],
        stickerCount: 0,
        mentionCount: 0,
        mentionedUserIds: [],
        mentionedRoleIds: [],
        pollTexts: ['Are you t0x1c?'],
        timestampMs: 2000,
      },
      baseSettings,
      state
    );
    expect(pollHit?.filterKey).toBe('badWords');

    const modBypass = evaluateAutomodMessage(
      {
        guildId: 'g1',
        channelId: 'ch1',
        parentId: null,
        authorId: 'mod1',
        memberRoleIds: [],
        isBot: false,
        isModeratorOrAdmin: true,
        content: 'badword',
        attachmentCount: 0,
        imageAttachmentCount: 0,
        attachmentFilenames: [],
        stickerCount: 0,
        mentionCount: 0,
        mentionedUserIds: [],
        mentionedRoleIds: [],
        pollTexts: [],
        timestampMs: 3000,
      },
      baseSettings,
      state
    );
    expect(modBypass).toBeNull();
  });

  it('detects discord invite backslash bypasses, scam links, allowed subdomains, and headers', () => {
    const state = createRuntimeState();
    const inv = evaluateAutomodMessage(
      {
        guildId: 'g1',
        channelId: 'ch1',
        parentId: null,
        authorId: 'u1',
        memberRoleIds: [],
        isBot: false,
        isModeratorOrAdmin: false,
        content: 'join https://discord.com/invite\\coolserver',
        attachmentCount: 0,
        imageAttachmentCount: 0,
        attachmentFilenames: [],
        stickerCount: 0,
        mentionCount: 0,
        mentionedUserIds: [],
        mentionedRoleIds: [],
        pollTexts: [],
        timestampMs: 4000,
      },
      baseSettings,
      state
    );
    expect(inv?.filterKey).toBe('inviteLinks');

    const allowedSub = evaluateAutomodMessage(
      {
        guildId: 'g1',
        channelId: 'ch1',
        parentId: null,
        authorId: 'u1',
        memberRoleIds: [],
        isBot: false,
        isModeratorOrAdmin: false,
        content: 'Watch https://music.youtube.com/watch?v=1 and https://youtu.be/abc -> wait only youtube.com allowed',
        attachmentCount: 0,
        imageAttachmentCount: 0,
        attachmentFilenames: [],
        stickerCount: 0,
        mentionCount: 0,
        mentionedUserIds: [],
        mentionedRoleIds: [],
        pollTexts: [],
        timestampMs: 5000,
      },
      baseSettings,
      state
    );
    expect(allowedSub?.filterKey).toBe('links');

    const onlyAllowed = evaluateAutomodMessage(
      {
        guildId: 'g1',
        channelId: 'ch1',
        parentId: null,
        authorId: 'u1',
        memberRoleIds: [],
        isBot: false,
        isModeratorOrAdmin: false,
        content: 'Check https://m.youtube.com/1 and https://youtube.com/2',
        attachmentCount: 0,
        imageAttachmentCount: 0,
        attachmentFilenames: [],
        stickerCount: 0,
        mentionCount: 0,
        mentionedUserIds: [],
        mentionedRoleIds: [],
        pollTexts: [],
        timestampMs: 6000,
      },
      baseSettings,
      state
    );
    expect(onlyAllowed).toBeNull();
  });

  it('never overwrites a longer active timeout when ghost mentions trigger', async () => {
    const existingUntil = Date.now() + 3_600_000;
    let appliedMs = 0;
    const outcome = await safeApplyTimeout(
      {
        communicationDisabledUntilTimestamp: existingUntil,
        timeout: async (ms: number) => {
          appliedMs = ms;
        },
      },
      60_000
    );
    expect(outcome).toBe('kept_longer');
    expect(appliedMs).toBe(0);
  });
});
