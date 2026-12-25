import type { Language } from '../i18n/text.js';
import type { DashboardPageKey, RbacAction } from '../constants/plugins.js';

export type ButtonStyleName = 'blurple' | 'grey' | 'green' | 'red' | 'link';

export interface EmbedFieldData {
  name: string;
  value: string;
  inline?: boolean;
}

export interface EmbedPayload {
  title?: string;
  titleUrl?: string;
  description?: string;
  color?: string;
  authorName?: string;
  authorUrl?: string;
  authorIconUrl?: string;
  thumbnailUrl?: string;
  imageUrl?: string;
  footerText?: string;
  footerIconUrl?: string;
  timestamp?: boolean;
  fields?: EmbedFieldData[];
}

export interface ComponentsV2Button {
  kind: 'link' | 'role' | 'interaction';
  label?: string;
  emoji?: string;
  style?: Exclude<ButtonStyleName, 'link'>;
  url?: string;
  roleId?: string;
  interactionId?: string;
}

export interface ComponentsV2Section {
  type: 'section';
  texts: string[];
  accessory?:
    | { kind: 'thumbnail'; url: string; alt?: string; spoiler?: boolean }
    | { kind: 'button'; button: ComponentsV2Button };
}

export interface ComponentsV2MediaGallery {
  type: 'media_gallery';
  items: Array<{ url: string; alt?: string; spoiler?: boolean }>;
}

export interface ComponentsV2Separator {
  type: 'separator';
  divider: boolean;
  spacing: 'small' | 'large';
}

export interface ComponentsV2ButtonRow {
  type: 'button_row';
  buttons: ComponentsV2Button[];
}

export interface ComponentsV2TextDisplay {
  type: 'text_display';
  content: string;
}

export type ComponentsV2InnerBlock =
  | ComponentsV2TextDisplay
  | ComponentsV2Section
  | ComponentsV2MediaGallery
  | ComponentsV2Separator
  | ComponentsV2ButtonRow;

export interface ComponentsV2Container {
  type: 'container';
  accentColor?: string;
  spoiler?: boolean;
  items: ComponentsV2InnerBlock[];
}

export type ComponentsV2Block = ComponentsV2InnerBlock | ComponentsV2Container;

export interface MessagePayload {
  mode: 'text' | 'embed' | 'components_v2';
  content?: string;
  embed?: EmbedPayload;
  componentsV2?: ComponentsV2Block[];
  allowMentions?: boolean;
  stickerId?: string;
  interactionButton?: {
    label: string;
    emoji?: string;
    style: Exclude<ButtonStyleName, 'link'>;
  };
}

export interface GuildCoreSettings {
  prefix: string;
  enablePrefixCommands: boolean;
  ignoredChannels: string[];
  ignoredRoles: string[];
  restrictToMods: boolean;
  restrictSayToMods: boolean;
  useDiscordReply: boolean;
  respondWithEmbeds: boolean;
  /** The Bot Language: what NightBot writes in Discord. */
  language: Language;
  botProfile: {
    nickname: string;
    avatarUrl: string;
    bannerUrl: string;
    bio: string;
  };
}

export interface RbacPagePerms {
  view?: boolean;
  create?: boolean;
  edit?: boolean;
  delete?: boolean;
  /** Only NightNews uses it. */
  send?: boolean;
}

export interface RbacEntry {
  id: string;
  targetType: 'role' | 'user';
  targetId: string;
  syncedToEntryId?: string;
  pages: Partial<Record<DashboardPageKey, RbacPagePerms>>;
}

export interface DashboardPermissionsConfig {
  lockToOwnerOnly: boolean;
  managerRoles: string[];
  entries: RbacEntry[];
}

export interface CommandOverrideConfig {
  enabled: boolean;
  aliases: string[];
  requiredRoles: string[];
  ignoredRoles: string[];
  requiredChannels: string[];
  ignoredChannels: string[];
  noPermissionMessage?: string;
}

export type AutomodAction = 'disabled' | 'delete' | 'warn' | 'delete_warn';

export interface AutomodFilterConfig {
  action: AutomodAction;
  logChannelId?: string;
  customWarningMessage?: string;
  ignoredChannels: string[];
  ignoredCategories: string[];
  ignoredRoles: string[];
  // Per-filter tuning fields
  maxCount?: number;
  windowSec?: number;
  percent?: number;
  minLength?: number;
  words?: string[];
  antiBypass?: boolean;
  mode?: 'all' | 'allowlist' | 'blocklist';
  domains?: string[];
  blockedExtensions?: string[];
  vipUsers?: string[];
  vipRoles?: string[];
  maxUsers?: number;
  maxChars?: number;
}

export type AutomodFilterKey =
  | 'antiSpam'
  | 'multiUserSpam'
  | 'scamPatterns'
  | 'badWords'
  | 'imageSpam'
  | 'stickers'
  | 'inviteLinks'
  | 'excessiveCaps'
  | 'duplicatedText'
  | 'emojiSpam'
  | 'antiMention'
  | 'links'
  | 'files'
  | 'newlines'
  | 'massMentions'
  | 'noHeaders'
  | 'maxLength'
  | 'ghostMentions';

export interface AutomodConfig {
  logChannelId?: string;
  ignoredChannels: string[];
  ignoredCategories: string[];
  ignoredRoles: string[];
  dmOnWarn: boolean;
  repeatOffender: {
    enabled: boolean;
    maxViolations: number;
    action: 'warn' | 'temp_mute' | 'perm_mute' | 'kick' | 'softban' | 'temp_ban' | 'perm_ban';
    durationMs?: number;
  };
  filters: Record<AutomodFilterKey, AutomodFilterConfig>;
}

export interface AutoPunishRule {
  id: string;
  trackAction?: 'warn' | 'mute' | 'kick' | 'softban' | 'ban' | 'all';
  threshold: number;
  timeframeMs: number | null;
  action: 'warn' | 'temp_mute' | 'perm_mute' | 'kick' | 'softban' | 'temp_ban' | 'perm_ban';
  durationMs?: number | null;
  reason?: string;
}

export interface AutoPunishConfig {
  mode: 'points' | 'thresholds';
  pointValues: {
    warn: number;
    mute: number;
    kick: number;
    softban: number;
    ban: number;
  };
  rules: AutoPunishRule[];
}

export interface AutoSlowmodeManagedChannel {
  channelId: string;
  mode: 'fully_managed' | 'threshold';
  messageThreshold: number;
  windowSeconds: number;
  minSlowmodeSec: number;
  maxSlowmodeSec: number;
  stepSeconds: number;
  enabled: boolean;
}

export interface ModerationPresetReason {
  shortcut: string;
  reason: string;
}

export interface ModerationConfig {
  modlogChannelId?: string;
  loggingMode: 'embed' | 'compact';
  moderatorRoles: string[];
  banDeleteDays: number;
  defaultBanDurationMs?: number | null;
  defaultMuteDurationMs?: number | null;
  useTimeoutsForMute: boolean;
  mutedRoleId?: string;
  requireMuteDuration: boolean;
  removeRolesOnMute: boolean;
  requireReasons: boolean;
  showReasonOnConfirmation: boolean;
  showCaseNumberOnConfirmation: boolean;
  dmOnModAction: boolean;
  showModeratorInDm: boolean;
  deleteModInvocation: boolean;
  replyToModerate: boolean;
  silentOnSuccess: boolean;
  allowPurgePinned: boolean;
  showVoidedCases: boolean;
  modlogsSortOrder: 'newest' | 'oldest';
  defaultModlogsPage: 'overview' | 'modlogs' | 'notes';
  presetReasons: ModerationPresetReason[];
  autoPurge: AutoPurgeRule[];
}

/** A channel that is emptied again and again. */
export interface AutoPurgeRule {
  id: string;
  channelId?: string | null;
  everyHours: number;
}

export type LoggingEventKey =
  | 'bulkMessageDelete'
  | 'messageDelete'
  | 'messageEdit'
  | 'messagePublish'
  | 'commandLogs'
  | 'memberBan'
  | 'memberUnban'
  | 'memberJoin'
  | 'memberLeave'
  | 'memberKick'
  | 'memberPrune'
  | 'memberUpdate'
  | 'serverUpdate'
  | 'serverEventCreate'
  | 'serverEventDelete'
  | 'serverEventUpdate'
  | 'roleCreate'
  | 'roleDelete'
  | 'roleUpdate'
  | 'channelCreate'
  | 'channelDelete'
  | 'channelUpdate'
  | 'voiceJoin'
  | 'voiceLeave'
  | 'voiceSwitch'
  | 'emojiCreate'
  | 'emojiDelete'
  | 'emojiUpdate'
  | 'stickerCreate'
  | 'stickerDelete'
  | 'stickerUpdate'
  | 'discordAutomodRuleCreate'
  | 'discordAutomodRuleDelete'
  | 'discordAutomodRuleUpdate'
  | 'discordAutomodActionExecution'
  | 'inviteCreate'
  | 'inviteDelete';

export interface LoggingEventConfig {
  enabled: boolean;
  channelId?: string;
  colorMode?: 'default' | 'specific' | 'random';
  embedColor?: string;
  compactEmoji?: string;
  ignoredChannels?: string[];
  ignoredRoles?: string[];
  disabledSubEvents?: string[];
}

export interface PrivateChannelLogRule {
  id: string;
  logChannelId: string;
  privateChannels: string[];
}

export interface LoggingConfig {
  defaultChannelId?: string;
  mode: 'embed' | 'compact';
  separateEvents: boolean;
  ignoredChannels: string[];
  ignoredRoles: string[];
  pluralKitGraceMs: number;
  events: Partial<Record<LoggingEventKey, LoggingEventConfig>>;
  privateChannelLogs: PrivateChannelLogRule[];
}

export interface StarboardConfig {
  channelId?: string;
  emoji: string;
  requiredReactions: number;
  superReactionValue: number;
  colorChoice: 'specific' | 'user_role' | 'bot_role' | 'random';
  embedColor: string;
  ignoredChannels: string[];
  ignoredRoles: string[];
  allowSelfStar: boolean;
  showAttachments: boolean;
  showReplyContext: boolean;
  showNickname: boolean;
}

/** How an Image Card looks. Shared by every Plugin that draws one. */
export interface ImageCardStyle {
  backgroundColor: string;
  /** An uploaded picture (docs/adr/0004). It covers the background color. */
  backgroundId?: string | null;
  accentColor: string;
  textColor: string;
}

export interface WelcomeCard {
  enabled: boolean;
  title: string;
  subtitle: string;
  style: ImageCardStyle;
}

export interface LevelReward {
  id: string;
  level: number;
  roleId: string;
}

export interface LevelsConfig {
  textXp: { enabled: boolean; min: number; max: number; cooldownSec: number };
  voiceXp: { enabled: boolean; perMinute: number };
  ignoredChannels: string[];
  ignoredRoles: string[];
  rewards: LevelReward[];
  announce: {
    where: 'off' | 'same' | 'channel' | 'dm';
    channelId?: string | null;
    message: MessagePayload;
    showCard: boolean;
  };
  card: ImageCardStyle;
  webLeaderboard: boolean;
}

export interface GiveawaysConfig {
  /** May run giveaways, besides moderators. */
  managerRoles: string[];
  dmWinners: boolean;
  color: string;
}

export interface BirthdaysConfig {
  channelId?: string;
  /** Given for 24 hours. */
  roleId?: string;
  /** When the day starts for the bot, on the clock of `timeZone`. */
  hour: number;
  timeZone: string;
  message: MessagePayload;
}

export interface InviteTrackerConfig {
  logChannelId?: string;
  /** Younger accounts count as fake. */
  minAccountDays: number;
}

export interface VoiceCreator {
  id: string;
  channelId?: string | null;
  /** Where the new channels go. Empty means next to the Creator Channel. */
  categoryId?: string | null;
  nameTemplate: string;
  /** 0 means no limit. */
  userLimit: number;
}

export interface VoiceCounter {
  id: string;
  channelId?: string | null;
  kind: 'members' | 'online' | 'voice' | 'boosts' | 'role';
  /** Only for the kind `role`. */
  roleId?: string | null;
  /** The name of the channel, with {count} where the number goes. */
  template: string;
}

export interface VoiceConfig {
  creators: VoiceCreator[];
  counters: VoiceCounter[];
}

export type SocialPlatform = 'youtube' | 'twitch' | 'kick';

/** One account a server follows. */
export interface SocialAccount {
  id: string;
  platform: SocialPlatform;
  /** The id of the account on that service. */
  accountId: string;
  name: string;
  url: string;
  channelId?: string | null;
  pingRoleId?: string | null;
  message: MessagePayload;
}

export interface SocialAlertsConfig {
  accounts: SocialAccount[];
}

export interface WelcomeMessageItem {
  id: string;
  type: 'join' | 'goodbye' | 'ban';
  channelId?: string;
  sendInDm?: boolean;
  deleteAfterMinutes?: number | null;
  skipOnRejoin?: boolean;
  message: MessagePayload;
  card?: WelcomeCard;
}

export interface WelcomeConfig {
  regularAutoroles: string[];
  ignoreBotsForRegularAutoroles: boolean;
  botAutoroles: string[];
  waitForMembershipScreening: boolean;
  messages: WelcomeMessageItem[];
}

export interface SuggestionsConfig {
  channelId?: string;
  managerRoles: string[];
  notifyRoles: string[];
  /** Also ping the manager roles on every new suggestion. */
  notifyManagers?: boolean;
  submissionStyle: 'slash' | 'modal';
  modalTitle: string;
  modalFields: Array<{
    id: string;
    type: 'short' | 'paragraph' | 'dropdown' | 'checkbox' | 'radio' | 'file_upload';
    label: string;
    placeholder?: string;
    required: boolean;
    allowMultiple?: boolean;
    options?: string[];
  }>;
  newSuggestionMessage: MessagePayload;
  allowMemberVoting: boolean;
  upvoteButton: { label: string; emoji?: string; style: Exclude<ButtonStyleName, 'link'> };
  downvoteButton: { label: string; emoji?: string; style: Exclude<ButtonStyleName, 'link'> };
  actions: Array<{
    id: string;
    name: string;
    newStatus?: string;
    askReason: boolean;
    messageMode: 'none' | 'edit_original' | 'send_original' | 'send_channel';
    targetChannelId?: string;
    message?: MessagePayload;
    removeButtonsAfter: boolean;
    /** Board column the card moves to. */
    moveToColumnId?: string;
  }>;
  reviewButtons: Array<{
    id: string;
    label: string;
    emoji?: string;
    style: ButtonStyleName;
    actionId?: string;
    linkUrl?: string;
    allowedRoles: string[];
  }>;
  exclusions: {
    ignoredChannels: string[];
    ignoredRoles: string[];
    ignoredUsers: string[];
    excludedPhrases: string[];
    showMatchedPhrases: boolean;
    filterAutomodBadWords: boolean;
  };
  defaultBoardColumnId?: string;
}

export interface ReportConfig {
  queueChannelId?: string;
  notifyRoles: string[];
  blockedRoles: string[];
  exemptRoles: string[];
  askReason: boolean;
  allowCustomMessageReason: boolean;
  messageReasons: string[];
  allowCustomUserReason: boolean;
  userReasons: string[];
  allowAnonymous: boolean;
  allowMultipleUsersOnSameMessage: boolean;
  requireMultipleReports: boolean;
  requiredReportCount: number;
  autoDeleteEnabled: boolean;
  autoDeleteThreshold: number;
  notifyReportersOnReview: boolean;
}

export interface RobloxBind {
  id: string;
  type: 'in_group' | 'group_ranks' | 'gamepass' | 'asset';
  targetId: string;
  ranks?: number[];
  roleId: string;
}

export interface RobloxConfig {
  verifiedRoleId?: string;
  unverifiedRoleId?: string;
  verificationChannelId?: string;
  verificationLogChannelId?: string;
  minAccountAgeDays: number;
  dontChangeNicknames: boolean;
  keepInSync: boolean;
  promptMessage: MessagePayload;
  promptButtonLabel: string;
  logSettings: {
    logVerified: boolean;
    logTooNew: boolean;
    logExcluded: boolean;
    excludedAction: 'alert' | 'ban';
    verifiedMessage: MessagePayload;
    tooNewMessage: MessagePayload;
    excludedMessage: MessagePayload;
  };
  binds: RobloxBind[];
}

export interface SecurityConfig {
  logChannelId?: string;
  /** Pinged with every alert. */
  alertRoles: string[];
  /** A Raid is `joins` accounts within `windowSec` seconds; it ends `quietMinutes` after the last such wave. */
  raid: { enabled: boolean; joins: number; windowSec: number; quietMinutes: number };
  honeypot: { enabled: boolean; channelId: string | null };
}

/** Stored apart from the rest of Security, because only the server owner may change it. */
export interface AntiNukeConfig {
  enabled: boolean;
  /** Destructive actions within `windowSec` seconds that lead to Quarantine. */
  limit: number;
  trustedLimit: number;
  windowSec: number;
  /** Trusted Staff, as user IDs. A role would let an admin add more people. */
  trustedUsers: string[];
}

/** One reason to open a Ticket, such as "Support" or "Buy a role". Each has its own button and staff. */
export interface TicketType {
  id: string;
  name: string;
  emoji?: string;
  style: Exclude<ButtonStyleName, 'link'>;
  /** The Discord category new Ticket channels go into. */
  categoryId?: string | null;
  /** Empty means the server's moderators. */
  staffRoles: string[];
  pingStaff: boolean;
  openingText: string;
  questions: SuggestionsConfig['modalFields'];
}

/** A message with one button for each of its ticket types. */
export interface TicketPanel {
  id: string;
  channelId?: string | null;
  typeIds: string[];
  message: MessagePayload;
}

export interface TicketsConfig {
  types: TicketType[];
  panels: TicketPanel[];
  transcriptChannelId?: string;
  sendTranscriptToMember: boolean;
  membersCanClose: boolean;
  blockedRoles: string[];
}

export interface JoinVerificationConfig {
  method: 'button' | 'website';
  channelId?: string;
  verifiedRoleId?: string;
  logChannelId?: string;
  promptMessage: MessagePayload;
  promptButtonLabel: string;
  kickUnverified: boolean;
  kickAfterHours: number;
}

export interface BanAppealQuestion {
  id: string;
  type:
    | 'short_answer'
    | 'long_answer'
    | 'dropdown'
    | 'multiple_choice'
    | 'checkboxes'
    | 'linear_scale'
    | 'info_box'
    | 'warning_box'
    | 'danger_box';
  title: string;
  description?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  options?: string[];
  allowMultiple?: boolean;
  scaleMin?: number;
  scaleMax?: number;
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
}

export interface BanAppealConfig {
  enabled: boolean;
  vanitySlug?: string;
  logChannelId?: string;
  turnaroundMode: 'manual' | 'automatic';
  turnaroundDays: number;
  alertRoles: string[];
  bannedReasonSnippets: string[];
  allowTempAppeals: boolean;
  minTempBanDays: number;
  allowMultipleAppeals: boolean;
  appealCooldownDays: number;
  appearance: {
    bannerUrl?: string;
    title?: string;
    description?: string;
    submitLabel?: string;
    accentColor?: string;
  };
  questions: BanAppealQuestion[];
}

export type FormValidationRule =
  | 'none'
  | 'discord_id'
  | 'whole_number'
  | 'decimal_number'
  | 'positive_number'
  | 'numbers_only'
  | 'letters_only'
  | 'letters_spaces_only'
  | 'letters_numbers_only'
  | 'no_letters'
  | 'no_numbers'
  | 'url'
  | 'contains_text'
  | 'not_contains_text'
  | 'starts_with'
  | 'ends_with'
  | 'exact_text';

export type RbacCheckResult = {
  allowed: boolean;
  pageKey: DashboardPageKey;
  action: RbacAction;
};

export interface ShopItem {
  id: string;
  roleId?: string | null;
  price: number;
  /** 0 sells the role for good. */
  hours: number;
}

export interface EconomyConfig {
  dailyAmount: number;
  chat: { enabled: boolean; min: number; max: number; cooldownSec: number };
  perLevel: number;
  transfers: boolean;
  minAccountDays: number;
  ignoredChannels: string[];
  ignoredRoles: string[];
  shop: ShopItem[];
}

export interface NightNewsConfig {
  /** Given to members who subscribe. Taking one away stops the DMs. */
  subscriberRoles: string[];
  /** An empty text means the built-in one, in the server's language. */
  button: { label: string; style: Exclude<ButtonStyleName, 'link'> };
  inviteText: string;
  confirmText: string;
  showIn: { welcome: boolean; joinVerification: boolean };
  speed: { mode: 'auto' | 'fixed'; perMinute: number };
}
