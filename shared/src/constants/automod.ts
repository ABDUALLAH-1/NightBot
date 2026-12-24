import type { AutomodFilterKey } from '../types/domain.js';

/** Every Automod filter, in the order the dashboard shows them. */
export const AUTOMOD_FILTERS = [
  { key: 'antiSpam', label: 'Anti Spam', desc: 'Limits rapid consecutive messages per member.' },
  { key: 'multiUserSpam', label: 'Multi-User Spam', desc: 'Detects coordinated identical messages across users.' },
  { key: 'scamPatterns', label: 'Scam Patterns', desc: 'Blocks phishing links, lookalike domains & nitro scams.' },
  {
    key: 'badWords',
    label: 'Bad Words (Anti-Bypass)',
    desc: 'Matches banned phrases inside text & polls with zero-width/leet normalization.',
  },
  {
    key: 'inviteLinks',
    label: 'Discord Invite Links',
    desc: 'Blocks Discord invite links including backslash/space bypasses.',
  },
  {
    key: 'links',
    label: 'External Links Filter',
    desc: 'Allowlist or blocklist domains with automatic subdomain support.',
  },
  { key: 'massMentions', label: 'Mass Mentions', desc: 'Caps total user and role pings per message.' },
  {
    key: 'antiMention',
    label: 'Protected Member/Role Mentions',
    desc: 'Stops members from pinging VIP users or roles.',
  },
  {
    key: 'ghostMentions',
    label: 'Ghost Mentions',
    desc: 'Catches members who ping someone and delete the message right after.',
  },
  { key: 'imageSpam', label: 'Image Spam', desc: 'Caps image attachments per message.' },
  { key: 'files', label: 'Blocked File Extensions', desc: 'Blocks dangerous attachments such as .exe, .bat, .msi.' },
  { key: 'stickers', label: 'Stickers', desc: 'Blocks Discord sticker messages.' },
  { key: 'excessiveCaps', label: 'Excessive Caps', desc: 'Detects messages over percentage uppercase threshold.' },
  { key: 'duplicatedText', label: 'Duplicated Characters', desc: 'Flags stretched repeated characters.' },
  { key: 'emojiSpam', label: 'Emoji Spam', desc: 'Limits combined Unicode & custom emojis per message.' },
  { key: 'newlines', label: 'Max Newlines', desc: 'Prevents vertical wall-of-text spam.' },
  { key: 'noHeaders', label: 'No Markdown Headers', desc: 'Blocks #, ##, ### oversized chat headings.' },
  { key: 'maxLength', label: 'Max Character Length', desc: 'Enforces maximum message length per channel.' },
] as const satisfies ReadonlyArray<{ key: AutomodFilterKey; label: string; desc: string }>;
