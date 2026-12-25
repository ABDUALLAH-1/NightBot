import { normalizeArabic } from '../utils/arabic.js';

/**
 * Ready-made Arabic names for typed commands, such as `n!حظر`. They always work, whatever the Bot Language.
 * The first name of each command is the one shown on the dashboard. Slash commands stay in English,
 * because Discord has no Arabic for them.
 */
export const ARABIC_COMMAND_NAMES: Record<string, readonly string[]> = {
  help: ['مساعدة', 'الأوامر', 'اوامر'],
  ping: ['بينج', 'بنج', 'بنق'],
  info: ['معلومات'],
  plugins: ['الإضافات', 'اضافات'],
  docs: ['الشرح', 'شرح'],
  ban: ['حظر', 'باند', 'بان'],
  unban: ['فك-الحظر', 'فك-حظر', 'فك-باند'],
  softban: ['طرد-وحذف'],
  kick: ['طرد', 'كيك'],
  mute: ['كتم', 'إسكات', 'اسكت', 'ميوت'],
  unmute: ['فك-الكتم', 'فك-كتم', 'فك-ميوت'],
  warn: ['تحذير', 'إنذار'],
  quarantine: ['عزل'],
  purge: ['مسح', 'حذف'],
  clean: ['تنظيف'],
  lock: ['قفل'],
  unlock: ['فتح'],
  locked: ['المقفلة'],
  slowmode: ['بطيء', 'الوضع-البطيء'],
  case: ['حالة'],
  editcase: ['تعديل-حالة'],
  void: ['إلغاء-حالة'],
  modlogs: ['سجل', 'سجل-العقوبات'],
  modstats: ['إحصائيات'],
  moderations: ['العقوبات'],
  note: ['ملاحظة'],
  notes: ['ملاحظات'],
  points: ['نقاط', 'النقاط'],
  presets: ['أسباب', 'الأسباب'],
  prefix: ['بادئة', 'البادئة'],
  dashboard: ['لوحة-التحكم', 'لوحة', 'داشبورد'],
  role: ['رتبة'],
  roles: ['رتب', 'الرتب'],
  addrole: ['إنشاء-رتبة'],
  delrole: ['حذف-رتبة'],
  roleinfo: ['معلومات-رتبة'],
  members: ['أعضاء', 'الأعضاء'],
  membercount: ['عدد-الأعضاء', 'عدد'],
  nick: ['لقب', 'نك'],
  say: ['قل', 'قول'],
  avatar: ['صورة', 'أفتار'],
  serverinfo: ['سيرفر', 'السيرفر'],
  whois: ['عضو', 'يوزر'],
  emojis: ['إيموجيات'],
  enlarge: ['تكبير'],
  quote: ['اقتباس'],
  remindme: ['ذكرني', 'تذكير'],
  report: ['بلاغ', 'إبلاغ'],
  suggest: ['اقتراح', 'اقترح'],
  ticket: ['تذكرة', 'تكت'],
  afk: ['غائب', 'مشغول'],
  coins: ['عملاتي', 'رصيدي'],
  daily: ['يومي', 'المكافأة'],
  shop: ['المتجر', 'متجر'],
  bank: ['البنك', 'العملات'],
  nightnews: ['نشرة', 'النشرة'],
  highlight: ['تنبيهي', 'كلماتي'],
  giveaway: ['سحب', 'قيف', 'جيف'],
  poll: ['تصويت', 'استطلاع'],
  birthday: ['ميلاد', 'عيد-ميلاد', 'ميلادي'],
  invites: ['دعوات', 'الدعوات', 'دعواتي'],
  rank: ['مستوى', 'مستواي', 'رانك'],
  leaderboard: ['المتصدرين', 'المتصدرون', 'توب'],
  xp: ['خبرة', 'اكسبي'],
  verify: ['توثيق'],
  update: ['تحديث'],
  getroles: ['رتبي'],
};

const simplify = (name: string) => normalizeArabic(name.toLowerCase()).replace(/[-_]/g, '');
const COMMAND_BY_NAME = new Map(
  Object.entries(ARABIC_COMMAND_NAMES).flatMap(([command, names]) =>
    names.map((name) => [simplify(name), command] as const)
  )
);

/** The command an Arabic name stands for. Different spellings, "-" and "_" do not matter. */
export const findArabicCommand = (name: string): string | null => COMMAND_BY_NAME.get(simplify(name)) ?? null;
