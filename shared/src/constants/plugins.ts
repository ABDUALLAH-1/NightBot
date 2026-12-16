export type PluginId =
  | 'settings'
  | 'automod'
  | 'auto-punish'
  | 'auto-reply'
  | 'auto-slowmode'
  | 'ban-appeal'
  | 'custom-commands'
  | 'forms'
  | 'logging'
  | 'message-builder'
  | 'moderation'
  | 'reaction-roles'
  | 'recurring-reminders'
  | 'report'
  | 'roblox'
  | 'starboard'
  | 'suggestions'
  | 'welcome';

export type DashboardPageKey =
  | 'overview'
  | 'settings'
  | 'commands'
  | 'usage-logs'
  | Exclude<PluginId, 'settings'>;

export type RbacAction = 'view' | 'create' | 'edit' | 'delete';

export interface PluginMeta {
  id: PluginId;
  slug: PluginId;
  pageKey: DashboardPageKey;
  nameKey: string;
  defaultName: string;
  descriptionKey: string;
  defaultDescription: string;
  category: 'core' | 'moderation' | 'automation' | 'engagement' | 'integrations';
  icon: string;
  hasCreateEditDelete: boolean;
  defaultEnabled: boolean;
}

export const PLUGINS_REGISTRY: readonly PluginMeta[] = [
  {
    id: 'settings',
    slug: 'settings',
    pageKey: 'settings',
    nameKey: 'plugins.settings.name',
    defaultName: 'Core Settings',
    descriptionKey: 'plugins.settings.desc',
    defaultDescription: "Configure NightBot's prefix, global exclusions, per-server profile, and dashboard access.",
    category: 'core',
    icon: 'Settings',
    hasCreateEditDelete: false,
    defaultEnabled: true,
  },
  {
    id: 'automod',
    slug: 'automod',
    pageKey: 'automod',
    nameKey: 'plugins.automod.name',
    defaultName: 'Automod',
    descriptionKey: 'plugins.automod.desc',
    defaultDescription: 'Automatically detect spam, scams, bad words, mass mentions, and unwanted behavior.',
    category: 'moderation',
    icon: 'ShieldAlert',
    hasCreateEditDelete: false,
    defaultEnabled: false,
  },
  {
    id: 'auto-punish',
    slug: 'auto-punish',
    pageKey: 'auto-punish',
    nameKey: 'plugins.autoPunish.name',
    defaultName: 'Auto Punish',
    descriptionKey: 'plugins.autoPunish.desc',
    defaultDescription: 'Automatically escalate moderation actions using points or infraction thresholds.',
    category: 'moderation',
    icon: 'Scale',
    hasCreateEditDelete: true,
    defaultEnabled: false,
  },
  {
    id: 'auto-reply',
    slug: 'auto-reply',
    pageKey: 'auto-reply',
    nameKey: 'plugins.autoReply.name',
    defaultName: 'Auto Reply',
    descriptionKey: 'plugins.autoReply.desc',
    defaultDescription: 'Automatically respond to keywords, boosts, stickers, custom emojis, invites, and polls.',
    category: 'automation',
    icon: 'MessageSquareReply',
    hasCreateEditDelete: true,
    defaultEnabled: false,
  },
  {
    id: 'auto-slowmode',
    slug: 'auto-slowmode',
    pageKey: 'auto-slowmode',
    nameKey: 'plugins.autoSlowmode.name',
    defaultName: 'Auto Slowmode',
    descriptionKey: 'plugins.autoSlowmode.desc',
    defaultDescription: 'Dynamically raise and lower channel slowmode based on live chat velocity.',
    category: 'moderation',
    icon: 'Gauge',
    hasCreateEditDelete: true,
    defaultEnabled: false,
  },
  {
    id: 'ban-appeal',
    slug: 'ban-appeal',
    pageKey: 'ban-appeal',
    nameKey: 'plugins.banAppeal.name',
    defaultName: 'Ban Appeal',
    descriptionKey: 'plugins.banAppeal.desc',
    defaultDescription: 'Collect, review, and automatically process ban appeals directly on your web portal.',
    category: 'moderation',
    icon: 'Gavel',
    hasCreateEditDelete: true,
    defaultEnabled: false,
  },
  {
    id: 'custom-commands',
    slug: 'custom-commands',
    pageKey: 'custom-commands',
    nameKey: 'plugins.customCommands.name',
    defaultName: 'Custom Commands',
    descriptionKey: 'plugins.customCommands.desc',
    defaultDescription: 'Build programmable commands with variables, categories, cooldowns, and nested actions.',
    category: 'automation',
    icon: 'Terminal',
    hasCreateEditDelete: true,
    defaultEnabled: false,
  },
  {
    id: 'forms',
    slug: 'forms',
    pageKey: 'forms',
    nameKey: 'plugins.forms.name',
    defaultName: 'Forms',
    descriptionKey: 'plugins.forms.desc',
    defaultDescription: 'Create multi-page applications, quizzes, and surveys with automated role/message actions.',
    category: 'engagement',
    icon: 'ClipboardList',
    hasCreateEditDelete: true,
    defaultEnabled: false,
  },
  {
    id: 'logging',
    slug: 'logging',
    pageKey: 'logging',
    nameKey: 'plugins.logging.name',
    defaultName: 'Logging',
    descriptionKey: 'plugins.logging.desc',
    defaultDescription: 'Audit messages, members, roles, channels, voice activity, invites, and AutoMod events.',
    category: 'core',
    icon: 'ScrollText',
    hasCreateEditDelete: false,
    defaultEnabled: false,
  },
  {
    id: 'message-builder',
    slug: 'message-builder',
    pageKey: 'message-builder',
    nameKey: 'plugins.messageBuilder.name',
    defaultName: 'Message Builder',
    descriptionKey: 'plugins.messageBuilder.desc',
    defaultDescription: 'Design, save, publish, and live-edit reusable Embed and Components V2 messages.',
    category: 'automation',
    icon: 'LayoutTemplate',
    hasCreateEditDelete: true,
    defaultEnabled: false,
  },
  {
    id: 'moderation',
    slug: 'moderation',
    pageKey: 'moderation',
    nameKey: 'plugins.moderation.name',
    defaultName: 'Moderation',
    descriptionKey: 'plugins.moderation.desc',
    defaultDescription: 'Protect your community with 25 moderation commands, modlogs, notes, and preset reasons.',
    category: 'moderation',
    icon: 'ShieldCheck',
    hasCreateEditDelete: false,
    defaultEnabled: true,
  },
  {
    id: 'reaction-roles',
    slug: 'reaction-roles',
    pageKey: 'reaction-roles',
    nameKey: 'plugins.reactionRoles.name',
    defaultName: 'Reaction Roles',
    descriptionKey: 'plugins.reactionRoles.desc',
    defaultDescription: 'Let members self-assign roles with interactive buttons, legacy reactions, and custom DMs.',
    category: 'engagement',
    icon: 'UserCheck',
    hasCreateEditDelete: true,
    defaultEnabled: false,
  },
  {
    id: 'recurring-reminders',
    slug: 'recurring-reminders',
    pageKey: 'recurring-reminders',
    nameKey: 'plugins.recurringReminders.name',
    defaultName: 'Recurring Reminders',
    descriptionKey: 'plugins.recurringReminders.desc',
    defaultDescription: 'Schedule repeating announcements and sticky channel reminders on flexible intervals.',
    category: 'automation',
    icon: 'Clock',
    hasCreateEditDelete: true,
    defaultEnabled: false,
  },
  {
    id: 'report',
    slug: 'report',
    pageKey: 'report',
    nameKey: 'plugins.report.name',
    defaultName: 'Report',
    descriptionKey: 'plugins.report.desc',
    defaultDescription: 'Allow members to report messages or users straight to your moderation queue.',
    category: 'moderation',
    icon: 'Flag',
    hasCreateEditDelete: false,
    defaultEnabled: false,
  },
  {
    id: 'roblox',
    slug: 'roblox',
    pageKey: 'roblox',
    nameKey: 'plugins.roblox.name',
    defaultName: 'Roblox',
    descriptionKey: 'plugins.roblox.desc',
    defaultDescription: 'Link Roblox accounts, sync nicknames, bind group/rank/item roles, and manage exclusions.',
    category: 'integrations',
    icon: 'Gamepad2',
    hasCreateEditDelete: true,
    defaultEnabled: false,
  },
  {
    id: 'starboard',
    slug: 'starboard',
    pageKey: 'starboard',
    nameKey: 'plugins.starboard.name',
    defaultName: 'Starboard',
    descriptionKey: 'plugins.starboard.desc',
    defaultDescription: 'Highlight memorable community messages in a dedicated channel via reactions.',
    category: 'engagement',
    icon: 'Star',
    hasCreateEditDelete: false,
    defaultEnabled: false,
  },
  {
    id: 'suggestions',
    slug: 'suggestions',
    pageKey: 'suggestions',
    nameKey: 'plugins.suggestions.name',
    defaultName: 'Suggestions',
    descriptionKey: 'plugins.suggestions.desc',
    defaultDescription: 'Collect ideas via /suggest or modals, vote, review with actions, and track on a Kanban board.',
    category: 'engagement',
    icon: 'Lightbulb',
    hasCreateEditDelete: true,
    defaultEnabled: false,
  },
  {
    id: 'welcome',
    slug: 'welcome',
    pageKey: 'welcome',
    nameKey: 'plugins.welcome.name',
    defaultName: 'Welcome',
    descriptionKey: 'plugins.welcome.desc',
    defaultDescription: 'Assign regular/bot autoroles and send join, goodbye, and ban announcements.',
    category: 'engagement',
    icon: 'Sparkles',
    hasCreateEditDelete: true,
    defaultEnabled: false,
  },
] as const;

export const DASHBOARD_PAGE_KEYS: readonly DashboardPageKey[] = [
  'overview',
  'settings',
  'commands',
  'usage-logs',
  ...PLUGINS_REGISTRY.filter((p) => p.id !== 'settings').map((p) => p.pageKey),
];
