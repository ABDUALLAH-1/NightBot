import type { LoggingEventKey } from '../types/domain.js';

export type LogEventGroup =
  'message' | 'member' | 'voice' | 'server' | 'channel' | 'role' | 'emoji' | 'invite' | 'automod';

export interface LogEventMeta {
  key: LoggingEventKey;
  label: string;
  group: LogEventGroup;
  /** Kinds of change inside one event that staff can switch off one by one. */
  subEvents?: ReadonlyArray<{ id: string; label: string }>;
}

export const LOG_EVENT_GROUPS: ReadonlyArray<{ id: LogEventGroup; label: string }> = [
  { id: 'message', label: 'Messages' },
  { id: 'member', label: 'Members' },
  { id: 'voice', label: 'Voice' },
  { id: 'server', label: 'Server' },
  { id: 'channel', label: 'Channels' },
  { id: 'role', label: 'Roles' },
  { id: 'emoji', label: 'Emojis and Stickers' },
  { id: 'invite', label: 'Invites' },
  { id: 'automod', label: 'Automod' },
];

/** Every event NightBot can log. The dashboard and the bot both read this list. */
export const LOG_EVENTS: readonly LogEventMeta[] = [
  { key: 'messageDelete', label: 'Message Deleted', group: 'message' },
  { key: 'messageEdit', label: 'Message Edited', group: 'message' },
  { key: 'bulkMessageDelete', label: 'Bulk Message Delete (.txt transcript)', group: 'message' },
  { key: 'messagePublish', label: 'Announcement Published', group: 'message' },
  { key: 'commandLogs', label: 'Command Used', group: 'message' },
  { key: 'memberJoin', label: 'Member Joined', group: 'member' },
  { key: 'memberLeave', label: 'Member Left', group: 'member' },
  { key: 'memberKick', label: 'Member Kicked', group: 'member' },
  { key: 'memberBan', label: 'Member Banned', group: 'member' },
  { key: 'memberUnban', label: 'Member Unbanned', group: 'member' },
  { key: 'memberPrune', label: 'Members Pruned', group: 'member' },
  {
    key: 'memberUpdate',
    label: 'Member Updated',
    group: 'member',
    subEvents: [
      { id: 'nickname', label: 'Nickname' },
      { id: 'roles', label: 'Roles' },
      { id: 'timeout', label: 'Timeout' },
    ],
  },
  { key: 'voiceJoin', label: 'Voice Channel Joined', group: 'voice' },
  { key: 'voiceLeave', label: 'Voice Channel Left', group: 'voice' },
  { key: 'voiceSwitch', label: 'Voice Channel Switched', group: 'voice' },
  {
    key: 'serverUpdate',
    label: 'Server Updated',
    group: 'server',
    subEvents: [
      { id: 'name', label: 'Name' },
      { id: 'description', label: 'Description' },
      { id: 'icon', label: 'Icon' },
      { id: 'banner', label: 'Banner' },
      { id: 'owner', label: 'Owner' },
      { id: 'verification', label: 'Verification level' },
      { id: 'vanity', label: 'Vanity link' },
    ],
  },
  { key: 'serverEventCreate', label: 'Scheduled Event Created', group: 'server' },
  { key: 'serverEventUpdate', label: 'Scheduled Event Updated', group: 'server' },
  { key: 'serverEventDelete', label: 'Scheduled Event Deleted', group: 'server' },
  { key: 'channelCreate', label: 'Channel Created', group: 'channel' },
  { key: 'channelDelete', label: 'Channel Deleted', group: 'channel' },
  {
    key: 'channelUpdate',
    label: 'Channel Updated',
    group: 'channel',
    subEvents: [
      { id: 'name', label: 'Name' },
      { id: 'topic', label: 'Topic' },
      { id: 'category', label: 'Category' },
      { id: 'slowmode', label: 'Slowmode' },
      { id: 'nsfw', label: 'Age restriction' },
      { id: 'permissions', label: 'Permissions' },
      { id: 'bitrate', label: 'Bitrate' },
      { id: 'userLimit', label: 'User limit' },
    ],
  },
  { key: 'roleCreate', label: 'Role Created', group: 'role' },
  { key: 'roleDelete', label: 'Role Deleted', group: 'role' },
  {
    key: 'roleUpdate',
    label: 'Role Updated',
    group: 'role',
    subEvents: [
      { id: 'name', label: 'Name' },
      { id: 'color', label: 'Color' },
      { id: 'permissions', label: 'Permissions' },
      { id: 'hoist', label: 'Shown separately' },
      { id: 'mentionable', label: 'Mentionable' },
      { id: 'icon', label: 'Icon' },
    ],
  },
  { key: 'emojiCreate', label: 'Emoji Added', group: 'emoji' },
  { key: 'emojiDelete', label: 'Emoji Removed', group: 'emoji' },
  { key: 'emojiUpdate', label: 'Emoji Renamed', group: 'emoji' },
  { key: 'stickerCreate', label: 'Sticker Added', group: 'emoji' },
  { key: 'stickerDelete', label: 'Sticker Removed', group: 'emoji' },
  { key: 'stickerUpdate', label: 'Sticker Updated', group: 'emoji' },
  { key: 'inviteCreate', label: 'Invite Created', group: 'invite' },
  { key: 'inviteDelete', label: 'Invite Deleted', group: 'invite' },
  { key: 'discordAutomodActionExecution', label: 'Automod Triggered', group: 'automod' },
  { key: 'discordAutomodRuleCreate', label: 'Discord AutoMod Rule Created', group: 'automod' },
  { key: 'discordAutomodRuleUpdate', label: 'Discord AutoMod Rule Updated', group: 'automod' },
  { key: 'discordAutomodRuleDelete', label: 'Discord AutoMod Rule Deleted', group: 'automod' },
];
