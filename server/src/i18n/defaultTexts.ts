import type { Language } from '@nightbot/shared';
import { SuggestionColumnModel } from '../db/models/Community.js';
import type { GuildConfigDoc } from '../db/models/GuildConfig.js';
import { tr } from './index.js';

/** The texts a new server starts with (see `GuildConfig`), in Arabic. Staff can rewrite all of them. */
export const DEFAULT_TEXTS = {
  'Appeal Your Ban — {server.name}': 'طلب فك الحظر — {server.name}',
  'Estimated turnaround: {appealTurnover} day(s).': 'مدة المراجعة المتوقعة بالأيام: {appealTurnover}.',
  'Submit Appeal': 'إرسال الطلب',
  'Roblox Verification': 'توثيق روبلوكس',
  'Click the button below to verify your Roblox account in {server.name}.':
    'اضغط على الزر أدناه لتوثيق حسابك في روبلوكس داخل {server.name}.',
  'Verify with Roblox': 'التوثيق عبر روبلوكس',
  'Roblox Verified': 'تم توثيق حساب روبلوكس',
  '{user} verified as **{roblox.username}** (`{roblox.id}`).':
    'تم توثيق {user} بحساب **{roblox.username}** (`{roblox.id}`).',
  'Verification Blocked (Account Too New)': 'تم منع التوثيق (الحساب جديد جدًا)',
  '{user} attempted to verify with {roblox.username} ({roblox.daysOld}d old).':
    'محاولة توثيق من {user} بحساب {roblox.username} (عمر الحساب بالأيام: {roblox.daysOld}).',
  'Excluded Roblox User Alert': 'تنبيه: حساب روبلوكس مستبعد',
  '{user} attempted to verify as excluded user {roblox.username} (`{roblox.id}`).':
    'محاولة توثيق من {user} بالحساب المستبعد {roblox.username} (`{roblox.id}`).',
  'Welcome! One quick check': 'أهلًا بك! خطوة سريعة',
  'Press the button below to show that you are a real person and open **{server.name}**.':
    'اضغط على الزر أدناه لإثبات أنك شخص حقيقي والدخول إلى **{server.name}**.',
  'I am a real person': 'أنا شخص حقيقي',
  '🎂 Happy birthday, {user}!': '🎂 عيد ميلاد سعيد {user}!',
  '{user} reached level **{level}**!': 'وصل {user} إلى المستوى **{level}**!',
  Support: 'الدعم',
  'Thank you for opening a ticket, {user}. Tell us how we can help, and staff will answer soon.':
    'شكرًا على فتح التذكرة {user}. اكتب ما تحتاج إليه، وسيتم الرد من الإدارة قريبًا.',
  'Need help?': 'تحتاج إلى مساعدة؟',
  'Press the button below to talk to the staff of **{server.name}** in private.':
    'اضغط على الزر أدناه للتحدث مع إدارة **{server.name}** على انفراد.',
  'Submit a Suggestion': 'إرسال اقتراح',
  Suggestion: 'الاقتراح',
  'New Suggestion': 'اقتراح جديد',
  'Status: {suggestion.status}': 'الحالة: {suggestion.status}',
  Upvote: 'تأييد',
  Downvote: 'معارضة',
} as const satisfies Record<string, string>;

/** The columns a new suggestion board starts with. */
export const DEFAULT_COLUMNS = ['Pending Review', 'Under Consideration', 'Planned', 'Implemented'] as const;

const TO_ARABIC = new Map<string, string>(Object.entries(DEFAULT_TEXTS));
const TO_ENGLISH = new Map<string, string>(Object.entries(DEFAULT_TEXTS).map(([en, ar]) => [ar, en]));

type TranslatedSection =
  'banAppeal' | 'birthdays' | 'joinVerification' | 'levels' | 'roblox' | 'suggestions' | 'tickets';

function replaceTexts<T>(value: T, words: Map<string, string>): T {
  if (typeof value === 'string') return (words.get(value) ?? value) as T;
  if (Array.isArray(value)) return value.map((item) => replaceTexts(item, words)) as T;
  if (value === null || typeof value !== 'object' || value instanceof Date) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceTexts(item, words)])) as T;
}

/**
 * The sections that change when a server switches its Bot Language: texts still equal to the default
 * are translated, and anything staff wrote themselves stays exactly as it is.
 */
export function translateDefaultTexts(
  config: Pick<GuildConfigDoc, TranslatedSection>,
  to: Language
): Partial<Pick<GuildConfigDoc, TranslatedSection>> {
  const words = to === 'ar' ? TO_ARABIC : TO_ENGLISH;
  const { banAppeal, birthdays, joinVerification, levels, roblox, suggestions, tickets } = config;
  const next = replaceTexts({ banAppeal, birthdays, joinVerification, levels, roblox, suggestions, tickets }, words);
  return Object.fromEntries(
    Object.entries(next).filter(
      ([key, section]) => JSON.stringify(section) !== JSON.stringify(config[key as keyof typeof next])
    )
  );
}

/** Renames board columns that still have their default name. */
export async function translateDefaultColumns(guildId: string, to: Language): Promise<void> {
  const other = { core: { language: to === 'ar' ? 'en' : 'ar' } } as const;
  const next = { core: { language: to } };
  await Promise.all(
    DEFAULT_COLUMNS.map((name) =>
      SuggestionColumnModel.updateMany({ guildId, name: tr(other, name) }, { $set: { name: tr(next, name) } })
    )
  );
}
