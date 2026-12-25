import { normalizeArabic, type AutomodAction, type AutomodFilterKey } from '@nightbot/shared';
import type { BotText, Text } from '../../i18n/index.js';

export interface AutomodFilterSettings {
  action: AutomodAction;
  logChannelId?: string;
  customWarningMessage?: string;
  ignoredChannels?: string[];
  ignoredCategories?: string[];
  ignoredRoles?: string[];
  maxCount?: number;
  maxMessages?: number;
  maxImages?: number;
  maxRepeatedChars?: number;
  maxEmojis?: number;
  maxNewlines?: number;
  maxMentions?: number;
  maxUsers?: number;
  maxChars?: number;
  windowSec?: number;
  minLength?: number;
  percent?: number;
  words?: string[];
  antiBypass?: boolean;
  mode?: 'all' | 'allowlist' | 'blocklist';
  domains?: string[];
  blockedExtensions?: string[];
  vipUsers?: string[];
  vipRoles?: string[];
  timeoutMs?: number;
}

export interface AutomodSettingsInput {
  enabled?: boolean;
  logChannelId?: string;
  ignoredChannels: string[];
  ignoredCategories: string[];
  ignoredRoles: string[];
  dmOnWarn: boolean;
  repeatOffender: {
    enabled: boolean;
    maxViolations: number;
    action: string;
    durationMs?: number;
  };
  filters: Record<AutomodFilterKey, AutomodFilterSettings>;
}

export interface AutomodMessageInput {
  guildId: string;
  channelId: string;
  parentId: string | null;
  authorId: string;
  memberRoleIds: string[];
  isBot: boolean;
  isModeratorOrAdmin: boolean;
  content: string;
  attachmentCount: number;
  imageAttachmentCount: number;
  attachmentFilenames: string[];
  stickerCount: number;
  mentionCount: number;
  mentionedUserIds: string[];
  mentionedRoleIds: string[];
  pollTexts: string[];
  timestampMs: number;
}

export interface AutomodRuntimeState {
  userMessageTimestamps: Map<string, number[]>;
  recentChannelMessages: Map<string, Array<{ authorId: string; normalized: string; ts: number }>>;
}

export interface AutomodHit {
  filterKey: AutomodFilterKey;
  action: Exclude<AutomodAction, 'disabled'>;
  reason: Text;
  matchedValue?: string;
}

const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
};

const SCAM_PHRASES = [
  'free nitro',
  'nitro airdrop',
  'airdrop nitro',
  'steam gift',
  'claim your nitro',
  'who is first will get nitro',
];

const SCAM_DOMAIN_PATTERNS = [
  /discorcl\./i,
  /dlscord\./i,
  /disc0rd\./i,
  /steamcommunlty\./i,
  /steampowered\.ru/i,
  /discord-gift\./i,
  /nitro-drop\./i,
];

export function normalizeForBadWords(text: string): string {
  // Strip invisible zero-width chars and combining marks, convert leetspeak, then drop separators
  const noZeroWidth = text.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g, '');
  const noAccents = noZeroWidth
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  let mapped = '';
  for (const ch of noAccents) {
    mapped += LEET_MAP[ch] ?? ch;
  }
  const stripped = mapped.replace(/[^a-z0-9]/g, '');
  return stripped.replace(/([a-z])\1{2,}/g, '$1');
}

const NON_LATIN_LETTER = /(?!\p{Script=Latin})\p{L}/u;
const ARABIC_ONLY = /^\p{Script=Arabic}+$/u;
/** What may stand around a short Arabic word without making it a different word: "and", "the", "your"… */
const ARABIC_PREFIXES = ['', 'و', 'يا', 'ال', 'وال', 'يال'];
const ARABIC_SUFFIXES = ['', 'ك', 'كم', 'ي', 'ه', 'ها', 'هم', 'ين', 'ات'];

/**
 * Text as separate words, without vowel marks, stretched letters, hidden characters or signs inside
 * a word. Letters written apart ("ح م ا ر") are joined again.
 */
function foldWords(text: string): string[] {
  const words = normalizeArabic(
    text
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD\u0640]/g, '')
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
  )
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, '').replace(/(\p{L})\1{2,}/gu, '$1'))
    .filter(Boolean);
  const joined: string[] = [];
  let apart = '';
  for (const word of [...words, '']) {
    if ([...word].length === 1) {
      apart += word;
      continue;
    }
    if (apart) joined.push(apart);
    apart = '';
    if (word) joined.push(word);
  }
  return joined;
}

/**
 * Finds a blocked word or phrase in Arabic and other non-Latin text. Spaces count here, unlike in
 * `normalizeForBadWords`: many Arabic words have three letters, which often meet by chance across two words.
 */
function containsWord(words: string[], needle: string[]): boolean {
  if (needle.length === 0) return false;
  if (needle.length > 1) return ` ${words.join(' ')} `.includes(` ${needle.join(' ')} `);
  const [word] = needle as [string];
  if ([...word].length > 3 || !ARABIC_ONLY.test(word)) return words.some((w) => w.includes(word));
  return words.some((w) => {
    const at = w.indexOf(word);
    if (at < 0) return false;
    return ARABIC_PREFIXES.includes(w.slice(0, at)) && ARABIC_SUFFIXES.includes(w.slice(at + word.length));
  });
}

/** The first blocked word found in any of the texts, as staff wrote it. */
export function findBadWord(
  texts: string[],
  filter: Pick<AutomodFilterSettings, 'words' | 'antiBypass'> | undefined
): string | undefined {
  const clean = (value: string) =>
    filter?.antiBypass !== false ? normalizeForBadWords(value) : value.toLowerCase().trim();
  const inspected = texts.map(clean);
  const inspectedWords = texts.map(foldWords);
  return filter?.words?.find((word) => {
    if (filter.antiBypass !== false && NON_LATIN_LETTER.test(word)) {
      const wanted = foldWords(word);
      return inspectedWords.some((words) => containsWord(words, wanted));
    }
    const needle = clean(word);
    return needle.length > 0 && inspected.some((text) => text.includes(needle));
  });
}

function isExempt(
  input: Pick<AutomodMessageInput, 'channelId' | 'parentId' | 'memberRoleIds'>,
  ignoredChannels?: string[],
  ignoredCategories?: string[],
  ignoredRoles?: string[]
): boolean {
  if (ignoredChannels?.includes(input.channelId)) return true;
  if (input.parentId && ignoredCategories?.includes(input.parentId)) return true;
  if (ignoredRoles && input.memberRoleIds.some((r) => ignoredRoles.includes(r))) return true;
  return false;
}

function extractUrls(text: string): string[] {
  const normalized = text.replace(/\\/g, '/');
  const matches = normalized.match(/https?:\/\/[^\s<>()]+/gi);
  return matches ?? [];
}

function domainMatches(hostname: string, list: string[]): boolean {
  const lower = hostname.toLowerCase();
  return list.some((d) => {
    const clean = d.trim().toLowerCase().replace(/^\*\./, '');
    return clean.length > 0 && (lower === clean || lower.endsWith(`.${clean}`));
  });
}

function countEmojis(text: string): number {
  const custom = text.match(/<a?:[a-zA-Z0-9_]+:\d+>/g) ?? [];
  const withoutCustom = text.replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '');
  const unicode = withoutCustom.match(/\p{Extended_Pictographic}/gu) ?? [];
  return custom.length + unicode.length;
}

function hit(
  filterKey: AutomodFilterKey,
  f: AutomodFilterSettings,
  reason: BotText | Text,
  matchedValue?: string
): AutomodHit | null {
  if (f.action === 'disabled') return null;
  return { filterKey, action: f.action, reason: typeof reason === 'string' ? { text: reason } : reason, matchedValue };
}

export function evaluateAutomodMessage(
  input: AutomodMessageInput,
  settings: AutomodSettingsInput,
  state: AutomodRuntimeState
): AutomodHit | null {
  if (settings.enabled === false) return null;
  if (input.isBot || input.isModeratorOrAdmin) return null;
  if (isExempt(input, settings.ignoredChannels, settings.ignoredCategories, settings.ignoredRoles)) {
    return null;
  }

  const checkFilterExempt = (f: AutomodFilterSettings) =>
    f.action === 'disabled' || isExempt(input, f.ignoredChannels, f.ignoredCategories, f.ignoredRoles);

  const textsToInspect = [input.content, ...input.pollTexts].filter(Boolean);
  const combinedText = textsToInspect.join(' ');
  const now = input.timestampMs;

  // 1. Anti-Spam (per-user velocity)
  const antiSpam = settings.filters.antiSpam;
  if (!checkFilterExempt(antiSpam)) {
    const key = `${input.guildId}:${input.authorId}`;
    const windowMs = (antiSpam.windowSec ?? 5) * 1000;
    const limit = antiSpam.maxMessages ?? antiSpam.maxCount ?? 5;
    const prev = (state.userMessageTimestamps.get(key) ?? []).filter((t) => now - t <= windowMs);
    prev.push(now);
    state.userMessageTimestamps.set(key, prev);
    if (prev.length > limit) {
      return hit('antiSpam', antiSpam, {
        text: 'Sent {count} messages within {seconds} seconds',
        vars: { count: prev.length, seconds: antiSpam.windowSec ?? 5 },
      });
    }
  }

  // 2. Multi-User Spam (raid/coordinated identical content)
  const multiSpam = settings.filters.multiUserSpam;
  if (!checkFilterExempt(multiSpam) && input.content.trim().length > 0) {
    const chKey = `${input.guildId}:${input.channelId}`;
    const windowMs = (multiSpam.windowSec ?? 10) * 1000;
    const norm = NON_LATIN_LETTER.test(input.content)
      ? foldWords(input.content).join('')
      : normalizeForBadWords(input.content);
    const prev = (state.recentChannelMessages.get(chKey) ?? []).filter((m) => now - m.ts <= windowMs);
    prev.push({ authorId: input.authorId, normalized: norm, ts: now });
    state.recentChannelMessages.set(chKey, prev);

    const sameText = prev.filter((m) => m.normalized === norm && norm.length >= 4);
    const uniqueAuthors = new Set(sameText.map((m) => m.authorId));
    if (
      uniqueAuthors.size >= (multiSpam.maxUsers ?? 3) &&
      sameText.length >= (multiSpam.maxMessages ?? multiSpam.maxCount ?? 4)
    ) {
      return hit('multiUserSpam', multiSpam, 'Coordinated multi-user spam detected');
    }
  }

  // 3. Scam Patterns
  const scam = settings.filters.scamPatterns;
  if (!checkFilterExempt(scam)) {
    const lower = combinedText.toLowerCase();
    const matchedPhrase = SCAM_PHRASES.find((p) => lower.includes(p));
    if (matchedPhrase) return hit('scamPatterns', scam, 'Scam phrase detected', matchedPhrase);
    if (SCAM_DOMAIN_PATTERNS.some((rx) => rx.test(combinedText))) {
      return hit('scamPatterns', scam, 'Phishing domain lookalike detected');
    }
  }

  // 4. Invite Links (handles backslash / obfuscation bypasses)
  const invites = settings.filters.inviteLinks;
  if (!checkFilterExempt(invites)) {
    const normalizedForInv = combinedText.replace(/\\/g, '/').replace(/\s+/g, '');
    const invMatch =
      /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord\.com\/invite|discordapp\.com\/invite|dsc\.gg)\/([a-zA-Z0-9-]+)/i.exec(
        normalizedForInv
      );
    if (invMatch) {
      return hit('inviteLinks', invites, 'Unauthorized Discord invite link', invMatch[0]);
    }
  }

  // 5. Bad Words (text + poll choices)
  const badWords = settings.filters.badWords;
  if (!checkFilterExempt(badWords) && (badWords.words?.length ?? 0) > 0) {
    const word = findBadWord(textsToInspect, badWords);
    if (word) return hit('badWords', badWords, 'Blocked word detected', word);
  }

  // 6. Anti Mention (VIP users/roles)
  const antiMention = settings.filters.antiMention;
  if (!checkFilterExempt(antiMention)) {
    const hitVipUser = input.mentionedUserIds.some((id) => antiMention.vipUsers?.includes(id));
    const hitVipRole = input.mentionedRoleIds.some((id) => antiMention.vipRoles?.includes(id));
    if (hitVipUser || hitVipRole) {
      return hit('antiMention', antiMention, 'Protected member/role mention');
    }
  }

  // 7. Mass Mentions
  const massMentions = settings.filters.massMentions;
  if (!checkFilterExempt(massMentions)) {
    const limit = massMentions.maxMentions ?? massMentions.maxCount ?? 5;
    if (input.mentionCount > limit) {
      return hit('massMentions', massMentions, {
        text: 'Too many mentions ({count}/{limit})',
        vars: { count: input.mentionCount, limit },
      });
    }
  }

  // 8. Stickers
  const stickers = settings.filters.stickers;
  if (!checkFilterExempt(stickers) && input.stickerCount > 0) {
    return hit('stickers', stickers, 'Stickers are disabled in this channel');
  }

  // 9. Image Spam
  const imageSpam = settings.filters.imageSpam;
  if (!checkFilterExempt(imageSpam)) {
    const limit = imageSpam.maxImages ?? imageSpam.maxCount ?? 3;
    if (input.imageAttachmentCount > limit) {
      return hit('imageSpam', imageSpam, {
        text: 'Too many images ({count}/{limit})',
        vars: { count: input.imageAttachmentCount, limit },
      });
    }
  }

  // 10. Files (blocked extensions)
  const files = settings.filters.files;
  if (!checkFilterExempt(files) && input.attachmentFilenames.length > 0) {
    const blocked = (files.blockedExtensions ?? []).map((e) => e.replace(/^\./, '').toLowerCase());
    for (const filename of input.attachmentFilenames) {
      const ext = filename.split('.').pop()?.toLowerCase() ?? '';
      if (ext && blocked.includes(ext)) {
        return hit('files', files, { text: 'Blocked file type .{ext}', vars: { ext } }, filename);
      }
    }
  }

  // 11. Links (all / allowlist / blocklist with subdomain support)
  const links = settings.filters.links;
  if (!checkFilterExempt(links)) {
    const urls = extractUrls(input.content);
    if (urls.length > 0) {
      const mode = links.mode ?? 'all';
      const domains = links.domains ?? [];
      if (mode === 'all') {
        return hit('links', links, 'External links are not allowed', urls[0]);
      }
      for (const rawUrl of urls) {
        let host: string;
        try {
          host = new URL(rawUrl).hostname;
        } catch {
          continue;
        }
        const matched = domainMatches(host, domains);
        if (mode === 'allowlist' && !matched) {
          return hit('links', links, { text: 'Links to {host} are not allowed', vars: { host } }, rawUrl);
        }
        if (mode === 'blocklist' && matched) {
          return hit('links', links, { text: 'Links to {host} are not allowed', vars: { host } }, rawUrl);
        }
      }
    }
  }

  // 12. Excessive Caps
  const caps = settings.filters.excessiveCaps;
  if (!checkFilterExempt(caps)) {
    const letters = input.content.replace(/[^a-zA-Z]/g, '');
    const minLen = caps.minLength ?? 8;
    const thresholdPct = caps.percent ?? 70;
    if (letters.length >= minLen) {
      const upperCount = (letters.match(/[A-Z]/g) ?? []).length;
      const pct = (upperCount / letters.length) * 100;
      if (pct >= thresholdPct) {
        return hit('excessiveCaps', caps, {
          text: 'Too many capital letters ({percent}%)',
          vars: { percent: Math.round(pct) },
        });
      }
    }
  }

  // 13. Duplicated Text / Repeated characters
  const dup = settings.filters.duplicatedText;
  if (!checkFilterExempt(dup)) {
    const maxRep = dup.maxRepeatedChars ?? dup.maxCount ?? 6;
    const rx = new RegExp(`(.)\\1{${maxRep - 1},}`, 'u');
    if (rx.test(input.content)) {
      return hit('duplicatedText', dup, 'Excessive repeated characters');
    }
  }

  // 14. Emoji Spam
  const emojiSpam = settings.filters.emojiSpam;
  if (!checkFilterExempt(emojiSpam)) {
    const limit = emojiSpam.maxEmojis ?? emojiSpam.maxCount ?? 6;
    const count = countEmojis(input.content);
    if (count > limit) {
      return hit('emojiSpam', emojiSpam, { text: 'Too many emojis ({count}/{limit})', vars: { count, limit } });
    }
  }

  // 15. Newlines
  const newlines = settings.filters.newlines;
  if (!checkFilterExempt(newlines)) {
    const limit = newlines.maxNewlines ?? newlines.maxCount ?? 8;
    const count = (input.content.match(/\n/g) ?? []).length;
    if (count > limit) {
      return hit('newlines', newlines, { text: 'Too many lines ({count}/{limit})', vars: { count, limit } });
    }
  }

  // 16. No Headers (Markdown #, ##, ###)
  const noHeaders = settings.filters.noHeaders;
  if (!checkFilterExempt(noHeaders)) {
    if (/^\s{0,3}#{1,6}\s+\S/m.test(input.content)) {
      return hit('noHeaders', noHeaders, 'Markdown headers are disabled');
    }
  }

  // 17. Max Length
  const maxLen = settings.filters.maxLength;
  if (!checkFilterExempt(maxLen)) {
    const limit = maxLen.maxChars ?? maxLen.maxCount ?? 1500;
    if (input.content.length > limit) {
      return hit('maxLength', maxLen, { text: 'Message is longer than {limit} characters', vars: { limit } });
    }
  }

  return null;
}

export interface GhostMentionInput {
  channelId: string;
  parentId: string | null;
  authorId: string;
  memberRoleIds: string[];
  isBot: boolean;
  isModeratorOrAdmin: boolean;
  mentionedUserIds: string[];
  mentionedRoleIds: string[];
  createdAtMs: number;
  deletedAtMs: number;
}

/** A Ghost Mention: pinging someone and deleting the message soon after, so they find nothing. */
export function evaluateGhostMention(
  input: GhostMentionInput,
  settings: Pick<AutomodSettingsInput, 'ignoredChannels' | 'ignoredCategories' | 'ignoredRoles' | 'filters'>
): AutomodHit | null {
  const f = settings.filters.ghostMentions;
  if (!f || f.action === 'disabled' || input.isBot || input.isModeratorOrAdmin) return null;
  if (isExempt(input, settings.ignoredChannels, settings.ignoredCategories, settings.ignoredRoles)) return null;
  if (isExempt(input, f.ignoredChannels, f.ignoredCategories, f.ignoredRoles)) return null;
  if (input.deletedAtMs - input.createdAtMs > (f.windowSec ?? 60) * 1000) return null;

  const pinged = input.mentionedUserIds.filter((id) => id !== input.authorId);
  if (pinged.length === 0 && input.mentionedRoleIds.length === 0) return null;
  const names = [...pinged.map((id) => `<@${id}>`), ...input.mentionedRoleIds.map((id) => `<@&${id}>`)];
  return hit('ghostMentions', f, {
    text: 'Deleted a message that mentioned {names}',
    vars: { names: names.slice(0, 5).join(', ') },
  });
}

export interface TimeoutableMember {
  communicationDisabledUntilTimestamp: number | null;
  timeout: (ms: number, reason?: string) => Promise<unknown>;
}

/** Never overwrites a longer existing timeout when ghost mentions or automod apply a short mute. */
export async function safeApplyTimeout(
  member: TimeoutableMember,
  durationMs: number,
  reason = 'Automod'
): Promise<'applied' | 'kept_longer'> {
  const existingUntil = member.communicationDisabledUntilTimestamp;
  const targetUntil = Date.now() + durationMs;
  if (existingUntil && existingUntil > targetUntil) {
    return 'kept_longer';
  }
  await member.timeout(durationMs, reason);
  return 'applied';
}
