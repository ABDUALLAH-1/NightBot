import mongoose, { Schema, type HydratedDocument } from 'mongoose';
import {
  NIGHTBOT_BRAND,
  PLUGINS_REGISTRY,
  type AntiNukeConfig,
  type AutomodConfig,
  type AutomodFilterKey,
  type AutoPunishConfig,
  type AutoSlowmodeManagedChannel,
  type BanAppealConfig,
  type BirthdaysConfig,
  type CommandOverrideConfig,
  type DashboardPermissionsConfig,
  type GiveawaysConfig,
  type NightNewsConfig,
  type GuildCoreSettings,
  type EconomyConfig,
  type InviteTrackerConfig,
  type JoinVerificationConfig,
  type LevelsConfig,
  type LoggingConfig,
  type ModerationConfig,
  type PluginId,
  type ReportConfig,
  type RobloxConfig,
  type SecurityConfig,
  type SocialAlertsConfig,
  type StarboardConfig,
  type SuggestionsConfig,
  type TicketsConfig,
  type VoiceConfig,
  type WelcomeConfig,
} from '@nightbot/shared';

function buildDefaultFilters(): AutomodConfig['filters'] {
  const base = {
    action: 'disabled' as const,
    ignoredChannels: [] as string[],
    ignoredCategories: [] as string[],
    ignoredRoles: [] as string[],
  };
  const keys: AutomodFilterKey[] = [
    'antiSpam',
    'multiUserSpam',
    'scamPatterns',
    'badWords',
    'imageSpam',
    'stickers',
    'inviteLinks',
    'excessiveCaps',
    'duplicatedText',
    'emojiSpam',
    'antiMention',
    'links',
    'files',
    'newlines',
    'massMentions',
    'noHeaders',
    'maxLength',
    'ghostMentions',
  ];
  const filters = {} as AutomodConfig['filters'];
  for (const k of keys) {
    filters[k] = { ...base };
  }
  filters.antiSpam.maxCount = 5;
  filters.antiSpam.windowSec = 5;
  filters.multiUserSpam.maxUsers = 3;
  filters.multiUserSpam.maxCount = 4;
  filters.multiUserSpam.windowSec = 10;
  filters.badWords.words = [];
  filters.badWords.antiBypass = true;
  filters.imageSpam.maxCount = 3;
  filters.excessiveCaps.minLength = 8;
  filters.excessiveCaps.percent = 70;
  filters.duplicatedText.maxCount = 6;
  filters.emojiSpam.maxCount = 6;
  filters.antiMention.vipUsers = [];
  filters.antiMention.vipRoles = [];
  filters.links.mode = 'all';
  filters.links.domains = [];
  filters.files.blockedExtensions = ['exe', 'bat', 'scr', 'msi'];
  filters.newlines.maxCount = 8;
  filters.massMentions.maxCount = 5;
  filters.maxLength.maxChars = 1500;
  filters.ghostMentions.windowSec = 60;
  return filters;
}

export function buildDefaultEnabledPlugins(): Record<PluginId, boolean> {
  const out = {} as Record<PluginId, boolean>;
  for (const plugin of PLUGINS_REGISTRY) {
    out[plugin.id] = plugin.defaultEnabled;
  }
  return out;
}

export interface GuildConfigDoc {
  _id: string;
  /** The bot account that serves this server (see guildDataService). */
  botId?: string | null;
  caseCounter: number;
  suggestionCounter: number;
  ticketCounter: number;
  giveawayCounter: number;
  nightNewsCounter: number;
  core: GuildCoreSettings;
  dashboardPermissions: DashboardPermissionsConfig;
  commands: Record<string, CommandOverrideConfig>;
  enabledPlugins: Record<PluginId, boolean>;
  automod: AutomodConfig;
  autoPunish: AutoPunishConfig;
  autoSlowmode: {
    channels: AutoSlowmodeManagedChannel[];
  };
  banAppeal: BanAppealConfig;
  logging: LoggingConfig;
  moderation: ModerationConfig;
  report: ReportConfig;
  roblox: RobloxConfig;
  security: SecurityConfig;
  /** Not part of `security`: only the server owner may change it (see routes/security.ts). */
  antiNuke: AntiNukeConfig;
  giveaways: GiveawaysConfig;
  birthdays: BirthdaysConfig;
  /** The last date birthdays were celebrated, such as "2026-12-25". Missing until the first time. */
  birthdaysDoneOn?: string;
  economy: EconomyConfig;
  nightNews: NightNewsConfig;
  inviteTracker: InviteTrackerConfig;
  joinVerification: JoinVerificationConfig;
  levels: LevelsConfig;
  starboard: StarboardConfig;
  suggestions: SuggestionsConfig;
  tickets: TicketsConfig;
  voice: VoiceConfig;
  socialAlerts: SocialAlertsConfig;
  /**
   * Where each ticket panel was posted, by panel id. Missing until the first one is posted.
   * Not a setting, so saving the page never overwrites it.
   */
  ticketPanelPosts?: Record<string, { channelId: string; messageId: string }>;
  welcome: WelcomeConfig;
  updatedAt: Date;
}

const guildConfigSchema = new Schema<GuildConfigDoc>(
  {
    _id: { type: String, required: true },
    botId: { type: String, default: null, index: true },
    caseCounter: { type: Number, default: 0 },
    suggestionCounter: { type: Number, default: 0 },
    ticketCounter: { type: Number, default: 0 },
    giveawayCounter: { type: Number, default: 0 },
    nightNewsCounter: { type: Number, default: 0 },
    birthdaysDoneOn: { type: String },
    core: {
      type: Schema.Types.Mixed,
      default: () => ({
        prefix: NIGHTBOT_BRAND.DEFAULT_PREFIX,
        enablePrefixCommands: true,
        ignoredChannels: [],
        ignoredRoles: [],
        restrictToMods: false,
        restrictSayToMods: true,
        useDiscordReply: false,
        respondWithEmbeds: false,
        language: 'en',
        botProfile: { nickname: '', avatarUrl: '', bannerUrl: '', bio: '' },
      }),
    },
    dashboardPermissions: {
      type: Schema.Types.Mixed,
      default: () => ({
        lockToOwnerOnly: false,
        managerRoles: [],
        entries: [],
      }),
    },
    commands: { type: Schema.Types.Mixed, default: () => ({}) },
    enabledPlugins: { type: Schema.Types.Mixed, default: () => buildDefaultEnabledPlugins() },
    automod: {
      type: Schema.Types.Mixed,
      default: () => ({
        ignoredChannels: [],
        ignoredCategories: [],
        ignoredRoles: [],
        dmOnWarn: false,
        repeatOffender: {
          enabled: false,
          maxViolations: 3,
          action: 'temp_mute',
          durationMs: 300_000,
        },
        filters: buildDefaultFilters(),
      }),
    },
    autoPunish: {
      type: Schema.Types.Mixed,
      default: () => ({
        mode: 'points',
        pointValues: { warn: 1, mute: 2, kick: 3, softban: 4, ban: 5 },
        rules: [],
      }),
    },
    autoSlowmode: {
      type: Schema.Types.Mixed,
      default: () => ({ channels: [] }),
    },
    banAppeal: {
      type: Schema.Types.Mixed,
      default: () => ({
        enabled: false,
        turnaroundMode: 'manual',
        turnaroundDays: 3,
        alertRoles: [],
        bannedReasonSnippets: [],
        allowTempAppeals: false,
        minTempBanDays: 0,
        allowMultipleAppeals: false,
        appealCooldownDays: 7,
        appearance: {
          title: 'Appeal Your Ban — {server.name}',
          description: 'Estimated turnaround: {appealTurnover} day(s).',
          submitLabel: 'Submit Appeal',
          accentColor: '#3B82F6',
        },
        questions: [],
      }),
    },
    logging: {
      type: Schema.Types.Mixed,
      default: () => ({
        mode: 'embed',
        separateEvents: false,
        ignoredChannels: [],
        ignoredRoles: [],
        pluralKitGraceMs: 1200,
        events: {},
        privateChannelLogs: [],
      }),
    },
    moderation: {
      type: Schema.Types.Mixed,
      default: () => ({
        loggingMode: 'embed',
        moderatorRoles: [],
        banDeleteDays: 0,
        defaultBanDurationMs: null,
        defaultMuteDurationMs: null,
        useTimeoutsForMute: true,
        requireMuteDuration: false,
        removeRolesOnMute: false,
        requireReasons: false,
        showReasonOnConfirmation: true,
        showCaseNumberOnConfirmation: true,
        dmOnModAction: true,
        showModeratorInDm: false,
        deleteModInvocation: false,
        replyToModerate: true,
        silentOnSuccess: false,
        allowPurgePinned: false,
        showVoidedCases: false,
        modlogsSortOrder: 'newest',
        defaultModlogsPage: 'modlogs',
        presetReasons: [],
        autoPurge: [],
      }),
    },
    report: {
      type: Schema.Types.Mixed,
      default: () => ({
        notifyRoles: [],
        blockedRoles: [],
        exemptRoles: [],
        askReason: false,
        allowCustomMessageReason: false,
        messageReasons: [],
        allowCustomUserReason: false,
        userReasons: [],
        allowAnonymous: false,
        allowMultipleUsersOnSameMessage: true,
        requireMultipleReports: false,
        requiredReportCount: 2,
        autoDeleteEnabled: false,
        autoDeleteThreshold: 3,
        notifyReportersOnReview: false,
      }),
    },
    roblox: {
      type: Schema.Types.Mixed,
      default: () => ({
        minAccountAgeDays: 0,
        dontChangeNicknames: false,
        keepInSync: false,
        promptMessage: {
          mode: 'embed',
          allowMentions: false,
          embed: {
            title: 'Roblox Verification',
            description: 'Click the button below to verify your Roblox account in {server.name}.',
            color: '#3B82F6',
          },
        },
        promptButtonLabel: 'Verify with Roblox',
        logSettings: {
          logVerified: true,
          logTooNew: true,
          logExcluded: true,
          excludedAction: 'alert',
          verifiedMessage: {
            mode: 'embed',
            allowMentions: false,
            embed: {
              title: 'Roblox Verified',
              description: '{user} verified as **{roblox.username}** (`{roblox.id}`).',
              color: '#17C964',
            },
          },
          tooNewMessage: {
            mode: 'embed',
            allowMentions: false,
            embed: {
              title: 'Verification Blocked (Account Too New)',
              description: '{user} attempted to verify with {roblox.username} ({roblox.daysOld}d old).',
              color: '#F5A524',
            },
          },
          excludedMessage: {
            mode: 'embed',
            allowMentions: false,
            embed: {
              title: 'Excluded Roblox User Alert',
              description: '{user} attempted to verify as excluded user {roblox.username} (`{roblox.id}`).',
              color: '#F31260',
            },
          },
        },
        binds: [],
      }),
    },
    security: {
      type: Schema.Types.Mixed,
      default: () => ({
        alertRoles: [],
        raid: { enabled: true, joins: 10, windowSec: 10, quietMinutes: 10 },
        honeypot: { enabled: false, channelId: null },
      }),
    },
    antiNuke: {
      type: Schema.Types.Mixed,
      default: () => ({ enabled: false, limit: 5, trustedLimit: 15, windowSec: 60, trustedUsers: [] }),
    },
    tickets: {
      type: Schema.Types.Mixed,
      default: () => ({
        types: [
          {
            id: 'support',
            name: 'Support',
            emoji: '🎫',
            style: 'blurple',
            staffRoles: [],
            pingStaff: true,
            openingText: 'Thank you for opening a ticket, {user}. Tell us how we can help, and staff will answer soon.',
            questions: [],
          },
        ],
        panels: [
          {
            id: 'main',
            typeIds: ['support'],
            message: {
              mode: 'embed',
              allowMentions: false,
              embed: {
                title: 'Need help?',
                description: 'Press the button below to talk to the staff of **{server.name}** in private.',
                color: '#3B82F6',
              },
            },
          },
        ],
        sendTranscriptToMember: true,
        membersCanClose: true,
        blockedRoles: [],
      }),
    },
    ticketPanelPosts: { type: Schema.Types.Mixed },
    giveaways: {
      type: Schema.Types.Mixed,
      default: () => ({ managerRoles: [], dmWinners: true, color: '#3B82F6' }),
    },
    birthdays: {
      type: Schema.Types.Mixed,
      default: () => ({
        hour: 9,
        timeZone: 'UTC',
        message: { mode: 'text', content: '🎂 Happy birthday, {user}!', allowMentions: true },
      }),
    },
    socialAlerts: { type: Schema.Types.Mixed, default: () => ({ accounts: [] }) },
    voice: { type: Schema.Types.Mixed, default: () => ({ creators: [], counters: [] }) },
    economy: {
      type: Schema.Types.Mixed,
      default: () => ({
        dailyAmount: 100,
        chat: { enabled: true, min: 1, max: 3, cooldownSec: 60 },
        perLevel: 50,
        transfers: true,
        minAccountDays: 7,
        ignoredChannels: [],
        ignoredRoles: [],
        shop: [],
      }),
    },
    nightNews: {
      type: Schema.Types.Mixed,
      default: () => ({
        subscriberRoles: [],
        button: { label: '', style: 'green' },
        inviteText: '',
        confirmText: '',
        showIn: { welcome: false, joinVerification: false },
        speed: { mode: 'auto', perMinute: 30 },
      }),
    },
    inviteTracker: { type: Schema.Types.Mixed, default: () => ({ minAccountDays: 7 }) },
    levels: {
      type: Schema.Types.Mixed,
      default: () => ({
        textXp: { enabled: true, min: 15, max: 25, cooldownSec: 60 },
        voiceXp: { enabled: true, perMinute: 10 },
        ignoredChannels: [],
        ignoredRoles: [],
        rewards: [],
        announce: {
          where: 'same',
          message: { mode: 'text', content: '{user} reached level **{level}**!', allowMentions: true },
          showCard: false,
        },
        card: { backgroundColor: '#111827', accentColor: '#3B82F6', textColor: '#FFFFFF' },
        webLeaderboard: false,
      }),
    },
    joinVerification: {
      type: Schema.Types.Mixed,
      default: () => ({
        method: 'button',
        promptMessage: {
          mode: 'embed',
          allowMentions: false,
          embed: {
            title: 'Welcome! One quick check',
            description: 'Press the button below to show that you are a real person and open **{server.name}**.',
            color: '#3B82F6',
          },
        },
        promptButtonLabel: 'I am a real person',
        kickUnverified: false,
        kickAfterHours: 24,
      }),
    },
    starboard: {
      type: Schema.Types.Mixed,
      default: () => ({
        emoji: '⭐',
        requiredReactions: 3,
        superReactionValue: 1,
        colorChoice: 'specific',
        embedColor: '#3B82F6',
        ignoredChannels: [],
        ignoredRoles: [],
        allowSelfStar: false,
        showAttachments: true,
        showReplyContext: true,
        showNickname: true,
      }),
    },
    suggestions: {
      type: Schema.Types.Mixed,
      default: () => ({
        managerRoles: [],
        notifyRoles: [],
        notifyManagers: false,
        submissionStyle: 'slash',
        modalTitle: 'Submit a Suggestion',
        modalFields: [{ id: 'f1', type: 'paragraph', label: 'Suggestion', required: true }],
        newSuggestionMessage: {
          mode: 'embed',
          allowMentions: false,
          embed: {
            title: 'New Suggestion',
            description: '{suggestion}',
            color: '#3B82F6',
            footerText: 'Status: {suggestion.status}',
            timestamp: true,
          },
        },
        allowMemberVoting: true,
        upvoteButton: { label: 'Upvote', emoji: '👍', style: 'green' },
        downvoteButton: { label: 'Downvote', emoji: '👎', style: 'red' },
        actions: [],
        reviewButtons: [],
        exclusions: {
          ignoredChannels: [],
          ignoredRoles: [],
          ignoredUsers: [],
          excludedPhrases: [],
          showMatchedPhrases: true,
          filterAutomodBadWords: false,
        },
      }),
    },
    welcome: {
      type: Schema.Types.Mixed,
      default: () => ({
        regularAutoroles: [],
        ignoreBotsForRegularAutoroles: true,
        botAutoroles: [],
        waitForMembershipScreening: false,
        messages: [],
      }),
    },
  },
  { timestamps: true, collection: 'guild_configs' }
);

export type GuildConfigDocument = HydratedDocument<GuildConfigDoc>;
export const GuildConfigModel =
  mongoose.models.GuildConfig || mongoose.model<GuildConfigDoc>('GuildConfig', guildConfigSchema);

let defaults: Record<string, unknown> | null = null;

/** Every section as a new server has it. */
export function defaultSections(): Record<string, unknown> {
  // Without `minimize: false` empty settings such as `{}` would be missing, and could then not be saved either.
  defaults ??= new GuildConfigModel({ _id: 'defaults' }).toObject({ minimize: false }) as Record<string, unknown>;
  return defaults;
}

/** Servers saved before a section existed do not have it, so it is filled in with its defaults. */
export function withDefaultSections(doc: GuildConfigDoc): GuildConfigDoc {
  const complete = { ...doc } as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(defaultSections())) {
    if (complete[key] === undefined || complete[key] === null) complete[key] = structuredClone(value);
  }
  return complete as unknown as GuildConfigDoc;
}

/** The next number of a counter, such as the Case number. Numbers are never given twice. */
async function nextNumber(
  guildId: string,
  counter: 'caseCounter' | 'suggestionCounter' | 'ticketCounter' | 'giveawayCounter' | 'nightNewsCounter'
) {
  const updated = await GuildConfigModel.findByIdAndUpdate(
    guildId,
    { $inc: { [counter]: 1 }, $setOnInsert: { _id: guildId } },
    { upsert: true, returnDocument: 'after', select: counter }
  ).lean<Partial<Record<typeof counter, number>>>();
  return updated?.[counter] ?? 1;
}

export const allocateCaseNumber = (guildId: string) => nextNumber(guildId, 'caseCounter');
export const allocateSuggestionNumber = (guildId: string) => nextNumber(guildId, 'suggestionCounter');
export const allocateTicketNumber = (guildId: string) => nextNumber(guildId, 'ticketCounter');
export const allocateGiveawayNumber = (guildId: string) => nextNumber(guildId, 'giveawayCounter');
export const allocateIssueNumber = (guildId: string) => nextNumber(guildId, 'nightNewsCounter');
