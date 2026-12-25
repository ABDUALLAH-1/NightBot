import { ChannelType } from 'discord.js';
import {
  GIVEAWAY_LIMITS,
  MAX_XP,
  COMMAND_DURATION_BOUNDS,
  PLUGINS_REGISTRY,
  parseDuration,
  type AutomodFilterKey,
  type DurationBounds,
} from '@nightbot/shared';
import { tr, trDuration, trListed, trText, type HasLanguage, type Text } from '../../i18n/index.js';

type SlashOptionType = 'user' | 'channel' | 'role' | 'string' | 'integer' | 'boolean';

export interface SlashOption {
  name: string;
  description: string;
  type: SlashOptionType;
  required?: boolean;
  /** At most 25; Discord refuses all commands when one has more. Use `suggestions` for lists that grow. */
  choices?: ReadonlyArray<{ name: string; value: string }>;
  /** Offered while typing, by their English or translated name. Any other text still works. */
  suggestions?: ReadonlyArray<{ name: string; value: string }>;
  min?: number;
  max?: number;
  /** Offers common durations inside these bounds while typing. Any other valid duration still works. */
  duration?: DurationBounds;
}

/** What the member filled in: ids for users, channels and roles, plain values for the rest. */
export type SlashValues = Record<string, string | number | boolean | undefined>;

export interface SlashArgs {
  /** Same argument list a prefix command would produce. An entry may contain spaces. */
  args: string[];
  /** The duration option, kept apart so a reason such as "2 hours of spam" is never read as a duration. */
  duration?: string;
}

interface SlashAction {
  options?: readonly SlashOption[];
  /** Returns the arguments, or a message for the member when the combination makes no sense. */
  toArgs?: (values: SlashValues, channelId: string) => SlashArgs | Text;
}

export interface SlashCommandSpec extends SlashAction {
  subcommands?: Readonly<Record<string, SlashAction & { description: string }>>;
}

export const SERVER_CHANNEL_TYPES = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildVoice,
  ChannelType.GuildStageVoice,
  ChannelType.GuildForum,
  ChannelType.GuildMedia,
  ChannelType.PublicThread,
  ChannelType.PrivateThread,
  ChannelType.AnnouncementThread,
] as const;

// ---- option builders ----
const user = (description: string, required = true, name = 'user'): SlashOption => ({
  name,
  description,
  type: 'user',
  required,
});
const channel = (description: string): SlashOption => ({ name: 'channel', description, type: 'channel' });
const role = (description: string): SlashOption => ({ name: 'role', description, type: 'role', required: true });
const text = (name: string, description: string, required = false, max?: number): SlashOption => ({
  name,
  description,
  type: 'string',
  required,
  max,
});
const choice = (name: string, description: string, values: readonly string[], required = false): SlashOption => ({
  name,
  description,
  type: 'string',
  required,
  choices: values.map((value) => ({ name: value, value })),
});
const duration = (bounds: DurationBounds, description: string, required = false, name = 'duration'): SlashOption => ({
  name,
  description,
  type: 'string',
  required,
  duration: bounds,
});
const reason = text('reason', 'Reason, or a preset shortcut', false, 512);
const silent: SlashOption = {
  name: 'silent',
  description: 'Do not DM the member; only you see the confirmation',
  type: 'boolean',
};

/** Builds the argument list from option names, in order, skipping the ones left empty. */
const pick =
  (...names: string[]) =>
  (values: SlashValues): SlashArgs => ({
    args: names.flatMap((name) => {
      const value = values[name];
      if (value === undefined || value === false) return [];
      return [value === true ? `--${name}` : String(value)];
    }),
    duration: values.duration === undefined ? undefined : String(values.duration),
  });

// `satisfies` keeps this list complete: a new filter that is missing here fails the type check.
const AUTOMOD_FILTERS = Object.keys({
  antiSpam: 1,
  multiUserSpam: 1,
  scamPatterns: 1,
  badWords: 1,
  imageSpam: 1,
  stickers: 1,
  inviteLinks: 1,
  excessiveCaps: 1,
  duplicatedText: 1,
  emojiSpam: 1,
  antiMention: 1,
  links: 1,
  files: 1,
  newlines: 1,
  massMentions: 1,
  noHeaders: 1,
  maxLength: 1,
  ghostMentions: 1,
} satisfies Record<AutomodFilterKey, 1>);

const PURGE_TEXT_FILTERS = ['contains', 'excludes', 'startswith', 'endswith'];
const PURGE_FILTERS = [
  'bots',
  'notbots',
  'embeds',
  'gifs',
  'uploads',
  'voice-notes',
  'polls',
  'stickers',
  'system',
  'reactions',
  ...PURGE_TEXT_FILTERS,
];
const CASE_ACTIONS = [
  'warn',
  'mute',
  'unmute',
  'kick',
  'softban',
  'ban',
  'unban',
  'lock',
  'unlock',
  'quarantine',
  'unquarantine',
];
const caseNumber: SlashOption = {
  name: 'case',
  description: 'Case number (empty = latest case)',
  type: 'integer',
  min: 1,
};

const giveawayNumber: SlashOption = {
  name: 'number',
  description: 'The number at the bottom of the giveaway',
  type: 'integer',
  required: true,
  min: 1,
};

const xpEdit = (action: string, description: string) => ({
  description,
  options: [
    user('Which member'),
    { name: 'amount', description: 'How much XP', type: 'integer', required: true, min: 0, max: MAX_XP } as SlashOption,
  ],
  toArgs: (v: SlashValues) => ({ args: [action, String(v.user), String(v.amount)] }),
});

/**
 * Typed options per slash command. Only what the command handlers really support is listed;
 * commands that take no input are left out.
 */
const anonymous: SlashOption = {
  name: 'anonymous',
  type: 'boolean',
  description: 'Hide your name from the staff (if this server allows it)',
};

export const SLASH_COMMANDS: Readonly<Record<string, SlashCommandSpec>> = {
  // Information
  docs: { options: [text('query', 'What to look for')], toArgs: pick('query') },
  help: { options: [text('command', 'A command, a category, or "custom"')], toArgs: pick('command') },
  plugins: { options: [choice('filter', 'Only show these plugins', ['enabled', 'disabled'])], toArgs: pick('filter') },

  // Moderation
  ban: {
    options: [
      user('Member or user ID to ban'),
      duration(COMMAND_DURATION_BOUNDS.ban, 'Leave empty for the server default (e.g. 7d)'),
      reason,
      silent,
    ],
    toArgs: pick('user', 'reason', 'silent'),
  },
  case: { options: [caseNumber], toArgs: (v) => ({ args: [String(v.case ?? 'last')] }) },
  clean: {
    options: [
      { name: 'count', description: 'How many NightBot messages (default 25)', type: 'integer', min: 1, max: 100 },
    ],
    toArgs: pick('count'),
  },
  editcase: {
    options: [text('reason', 'The new reason', true, 512), caseNumber],
    toArgs: (v) => ({ args: [String(v.case ?? 'last'), String(v.reason)] }),
  },
  inviteinfo: { options: [text('invite', 'Invite link or code', true)], toArgs: pick('invite') },
  kick: { options: [user('Member to kick'), reason, silent], toArgs: pick('user', 'reason', 'silent') },
  lock: {
    options: [
      channel('Channel to lock (default: this one)'),
      duration(COMMAND_DURATION_BOUNDS.lock, 'Unlock automatically after (e.g. 30m)'),
      reason,
    ],
    // The channel always comes first, so a channel mentioned in the reason is not locked by accident.
    toArgs: (v, channelId) => pick('channel', 'reason')({ ...v, channel: v.channel ?? channelId }),
  },
  modlogs: { options: [user('Whose history to show (default: you)', false)], toArgs: pick('user') },
  modstats: { options: [user('Only this moderator', false, 'moderator')], toArgs: pick('moderator') },
  mute: {
    options: [
      user('Member to mute'),
      duration(COMMAND_DURATION_BOUNDS.mute, 'Leave empty for the server default (e.g. 1h)'),
      reason,
      silent,
    ],
    toArgs: pick('user', 'reason', 'silent'),
  },
  afk: { options: [text('reason', 'Why you are away', false, 150)], toArgs: pick('reason') },
  highlight: {
    subcommands: {
      add: {
        description: 'Get a DM when this word is said',
        options: [text('word', 'The word', true, 30)],
        toArgs: (v) => ({ args: ['add', String(v.word)] }),
      },
      remove: {
        description: 'Stop watching a word',
        options: [text('word', 'The word', true, 30)],
        toArgs: (v) => ({ args: ['remove', String(v.word)] }),
      },
      list: { description: 'Show your words', toArgs: () => ({ args: ['list'] }) },
      clear: { description: 'Remove all your words', toArgs: () => ({ args: ['clear'] }) },
    },
  },
  note: {
    subcommands: {
      add: {
        description: 'Add a private note to a member',
        options: [user('Member'), text('text', 'The note', true, 1000)],
        toArgs: pick('user', 'text'),
      },
      edit: {
        description: 'Change an existing note',
        options: [
          user('Member'),
          text('text', 'The new text', true, 1000),
          text('note', 'Note ID (empty = latest note)'),
        ],
        toArgs: (v) => ({ args: ['edit', String(v.user), String(v.note ?? 'last'), String(v.text)] }),
      },
      remove: {
        description: 'Remove a note',
        options: [user('Member'), text('note', 'Note ID, "last" or "all"', true)],
        toArgs: (v) => ({ args: ['remove', String(v.user), String(v.note)] }),
      },
    },
  },
  notes: { options: [user('Member whose notes to show')], toArgs: pick('user') },
  points: { options: [user('Whose points to show (default: you)', false)], toArgs: pick('user') },
  presets: { options: [text('query', 'Search the preset reasons')], toArgs: pick('query') },
  quarantine: {
    subcommands: {
      add: {
        description: 'Take away a member’s roles and time them out until staff release them',
        options: [user('Member to quarantine'), reason],
        toArgs: (v) => ({ args: ['add', String(v.user), ...(v.reason ? [String(v.reason)] : [])] }),
      },
      release: {
        description: 'Give a member their roles back',
        options: [user('Member to release')],
        toArgs: (v) => ({ args: ['release', String(v.user)] }),
      },
      list: { description: 'Show everyone who is in quarantine', toArgs: () => ({ args: ['list'] }) },
    },
  },
  purge: {
    options: [
      { name: 'count', description: 'How many messages (1-100)', type: 'integer', min: 1, max: 100 },
      duration(COMMAND_DURATION_BOUNDS.purge, 'Only messages from the last ... (e.g. 10m)', false, 'within'),
      choice('filter', 'Only delete messages of this kind', PURGE_FILTERS),
      text('text', 'Text for contains, excludes, startswith and endswith'),
    ],
    toArgs: (v) => {
      if (v.count === undefined && v.within === undefined) return { text: 'Set `count`, `within`, or both.' };
      const filter = v.filter === undefined && v.text !== undefined ? 'contains' : v.filter;
      const needsText = PURGE_TEXT_FILTERS.includes(String(filter));
      if (needsText && !String(v.text ?? '').trim())
        return { text: 'The `{filter}` filter needs `text`.', vars: { filter: String(filter) } };
      if (!needsText && v.text !== undefined)
        return { text: 'The `{filter}` filter does not use `text`.', vars: { filter: String(filter) } };
      return {
        args: [filter, v.count ?? 100, v.text].filter((x) => x !== undefined).map(String),
        duration: v.within === undefined ? undefined : String(v.within),
      };
    },
  },
  slowmode: {
    options: [
      channel('Channel (default: this one)'),
      duration(COMMAND_DURATION_BOUNDS.slowmode, 'e.g. 10s or 5m, "off" to disable, empty to view'),
    ],
    toArgs: pick('channel'),
  },
  softban: { options: [user('Member to softban'), reason, silent], toArgs: pick('user', 'reason', 'silent') },
  transfermodlogs: {
    options: [user('Move the cases of this user', true, 'from'), user('to this user', true, 'to')],
    toArgs: pick('from', 'to'),
  },
  unban: { options: [user('User or user ID to unban'), reason, silent], toArgs: pick('user', 'reason', 'silent') },
  unlock: {
    options: [channel('Channel to unlock (default: this one)'), reason],
    toArgs: (v, channelId) => pick('channel', 'reason')({ ...v, channel: v.channel ?? channelId }),
  },
  unmute: { options: [user('Member to unmute'), reason, silent], toArgs: pick('user', 'reason', 'silent') },
  void: {
    subcommands: {
      case: {
        description: 'Void one case',
        options: [{ name: 'number', description: 'Case number', type: 'integer', required: true, min: 1 }],
        toArgs: pick('number'),
      },
      user: {
        description: 'Void all cases of a user, or only one kind',
        options: [user('User'), choice('action', 'Only cases of this kind', CASE_ACTIONS)],
        toArgs: pick('user', 'action'),
      },
    },
  },
  warn: { options: [user('Member to warn'), reason, silent], toArgs: pick('user', 'reason', 'silent') },

  // Admin
  addrole: {
    options: [text('name', 'Role name', true, 100), text('color', 'Hex color, e.g. #3b82f6', false, 7)],
    toArgs: pick('name', 'color'),
  },
  dashboard: {
    options: [
      {
        name: 'plugin',
        description: 'Open this plugin directly',
        type: 'string',
        suggestions: PLUGINS_REGISTRY.map((p) => ({ name: p.defaultName, value: p.slug })),
      },
    ],
    toArgs: pick('plugin'),
  },
  delrole: { options: [role('Role to delete')], toArgs: pick('role') },
  editchannel: {
    options: [
      choice('property', 'What to change', ['name', 'topic', 'slowmode', 'nsfw'], true),
      text('value', 'New value (slowmode in seconds, nsfw true or false)', true, 1024),
      channel('Channel (default: this one)'),
    ],
    toArgs: pick('channel', 'property', 'value'),
  },
  editrole: {
    options: [
      choice('property', 'What to change', ['name', 'color', 'hoist', 'mentionable', 'position'], true),
      role('Role to change'),
      text('value', 'New value (color: #hex or "clear"; hoist and mentionable: true or false)', true, 100),
    ],
    toArgs: pick('property', 'role', 'value'),
  },
  members: { options: [role('Role whose members to list')], toArgs: pick('role') },
  nick: {
    options: [user('Member to rename'), text('nickname', 'New nickname (empty = reset)', false, 32)],
    toArgs: pick('user', 'nickname'),
  },
  prefix: {
    options: [text('new_prefix', 'New prefix (empty = show the current one)', false, 5)],
    toArgs: pick('new_prefix'),
  },
  role: {
    options: [
      user('Member'),
      role('Role'),
      choice('action', 'Default: add it, or remove it if they have it', ['add', 'remove']),
    ],
    toArgs: pick('action', 'user', 'role'),
  },
  roles: { options: [text('query', 'Filter by role name')], toArgs: pick('query') },
  say: {
    options: [
      text('message', 'What NightBot should say', true, 2000),
      channel('Where to send it (default: here)'),
      { name: 'embed', description: 'Send it as an embed', type: 'boolean' },
      text('color', 'Embed color, e.g. #3b82f6', false, 7),
    ],
    toArgs: (v, channelId) => ({
      args: [
        ...(v.embed || v.color ? ['-e'] : []),
        ...(v.color ? ['-c', String(v.color)] : []),
        String(v.channel ?? channelId),
        String(v.message),
      ],
    }),
  },
  testfilter: {
    options: [choice('filter', 'Automod filter', AUTOMOD_FILTERS, true), text('text', 'Sample message', true, 2000)],
    toArgs: pick('filter', 'text'),
  },

  // Roblox
  update: { options: [user('Member to update')], toArgs: pick('user') },
  verify: {
    options: [
      text('username', 'Your Roblox username (empty = check the code in your bio)', false, 20),
      user('Admins only: link this member without the bio check', false),
    ],
    toArgs: (v) => {
      if (v.user === undefined) return pick('username')(v);
      return v.username ? { args: ['bypass', String(v.user), String(v.username)] } : { text: 'Set `username` too.' };
    },
  },

  // Utility
  avatar: {
    options: [
      user('Whose avatar (default: yours)', false),
      { name: 'server', description: 'Show the server icon', type: 'boolean' },
    ],
    toArgs: (v) => (v.server ? { args: ['server'] } : pick('user')(v)),
  },
  emojis: { options: [text('query', 'Filter by emoji name')], toArgs: pick('query') },
  enlarge: {
    options: [text('emoji', 'A custom emoji'), { ...role('A role with an icon'), required: false }],
    toArgs: (v) => (v.emoji || v.role ? pick('emoji', 'role')(v) : { text: 'Set `emoji` or `role`.' }),
  },
  quote: { options: [text('message', 'Message link or ID', true)], toArgs: pick('message') },
  remindme: {
    subcommands: {
      set: {
        description: 'Set a reminder',
        options: [
          duration(COMMAND_DURATION_BOUNDS.remindme, 'When (e.g. 2h or 1d 6h)', true),
          text('text', 'What to remind you about', true, 1000),
        ],
        toArgs: pick('text'),
      },
      list: { description: 'Show your reminders', toArgs: () => ({ args: ['list'] }) },
      remove: {
        description: 'Remove a reminder',
        options: [text('id', 'The ID shown by /remindme list', true)],
        toArgs: (v) => ({ args: ['remove', String(v.id)] }),
      },
    },
  },
  report: {
    subcommands: {
      user: {
        description: 'Report a member to the moderators',
        options: [user('Member to report'), reason, anonymous],
        toArgs: (v) => ({ args: ['user', ...pick('user', 'reason')(v).args] }),
      },
      message: {
        description: 'Report a message to the moderators',
        options: [text('message', 'Message link or ID', true), reason, anonymous],
        toArgs: (v) => ({ args: ['message', ...pick('message', 'reason')(v).args] }),
      },
    },
  },
  roleinfo: { options: [role('Role to inspect')], toArgs: pick('role') },
  suggest: { options: [text('suggestion', 'Your suggestion', false, 2000)], toArgs: pick('suggestion') },
  nightnews: {
    subcommands: {
      subscribe: { description: 'Get NightNews in your DMs', toArgs: () => ({ args: ['subscribe'] }) },
      unsubscribe: { description: 'Stop getting NightNews', toArgs: () => ({ args: ['unsubscribe'] }) },
      status: { description: 'See whether you get NightNews', toArgs: () => ({ args: ['status'] }) },
    },
  },
  giveaway: {
    subcommands: {
      start: {
        description: 'Start a giveaway (more options on the dashboard)',
        options: [
          text('prize', 'What the winners get', true, GIVEAWAY_LIMITS.PRIZE),
          duration(COMMAND_DURATION_BOUNDS.giveaway, 'How long it runs (e.g. 1d or 12h)', true),
          { name: 'winners', description: 'How many winners (default 1)', type: 'integer', min: 1, max: 20 },
          channel('Where to post it (default: here)'),
          { name: 'role', description: 'Role to ping', type: 'role' },
        ],
        toArgs: (v) => ({
          duration: String(v.duration),
          args: [
            'start',
            String(v.winners ?? 1),
            ...(v.channel ? [`<#${v.channel}>`] : []),
            ...(v.role ? [`<@&${v.role}>`] : []),
            String(v.prize),
          ],
        }),
      },
      end: {
        description: 'End a giveaway now and draw the winners',
        options: [giveawayNumber],
        toArgs: (v) => ({ args: ['end', String(v.number)] }),
      },
      reroll: {
        description: 'Draw new winners',
        options: [giveawayNumber, user('Only replace this winner', false)],
        toArgs: (v) => ({ args: ['reroll', String(v.number), ...(v.user ? [String(v.user)] : [])] }),
      },
      list: { description: 'Show the running giveaways', toArgs: () => ({ args: ['list'] }) },
    },
  },
  poll: {
    options: [
      text('question', 'What to ask', true, 300),
      ...Array.from({ length: 10 }, (_, i) =>
        text(`answer${i + 1}`, 'An answer. It can start with an emoji', i < 2, 60)
      ),
      duration(COMMAND_DURATION_BOUNDS.poll, 'How long it runs, up to 32 days (default 1 day)'),
      { name: 'several', description: 'Let people pick several answers', type: 'boolean' },
    ],
    toArgs: (v) => ({
      duration: v.duration === undefined ? undefined : String(v.duration),
      args: [
        // A "|" inside an answer would look like the start of the next one.
        [v.question, ...Array.from({ length: 10 }, (_, i) => v[`answer${i + 1}`])]
          .filter((part) => part !== undefined)
          .map((part) => String(part).replaceAll('|', '/'))
          .join(' | '),
      ],
    }),
  },
  birthday: {
    subcommands: {
      set: {
        description: 'Share your birthday in this server, without the year',
        options: [
          { name: 'day', description: 'Day of the month', type: 'integer', required: true, min: 1, max: 31 },
          { name: 'month', description: 'Month as a number', type: 'integer', required: true, min: 1, max: 12 },
        ],
        toArgs: (v) => ({ args: ['set', String(v.day), String(v.month)] }),
      },
      remove: { description: 'Delete your birthday', toArgs: () => ({ args: ['remove'] }) },
      show: {
        description: 'Show the birthday of a member',
        options: [user('Whose birthday (default: you)', false)],
        toArgs: (v) => ({ args: ['show', ...(v.user ? [String(v.user)] : [])] }),
      },
      next: { description: 'Show the next birthdays', toArgs: () => ({ args: ['next'] }) },
    },
  },
  invites: {
    subcommands: {
      show: {
        description: 'Show how many people a member invited',
        options: [user('Whose invites (default: you)', false)],
        toArgs: (v) => ({ args: ['show', ...(v.user ? [String(v.user)] : [])] }),
      },
      top: { description: 'Show who invited the most people', toArgs: () => ({ args: ['top'] }) },
    },
  },
  rank: { options: [user('Whose level to show (default: you)', false)], toArgs: pick('user') },
  leaderboard: {
    options: [{ name: 'page', description: 'Which page to show', type: 'integer', min: 1, max: 10_000 }],
    toArgs: pick('page'),
  },
  xp: {
    subcommands: {
      give: xpEdit('give', 'Give XP to a member'),
      take: xpEdit('take', 'Take XP from a member'),
      set: xpEdit('set', 'Set the XP of a member'),
      reset: {
        description: 'Take away all XP of a member',
        options: [user('Whose XP to reset')],
        toArgs: (v) => ({ args: ['reset', String(v.user)] }),
      },
    },
  },
  coins: {
    subcommands: {
      balance: {
        description: 'See how many Coins someone has',
        options: [user('Member (default: you)', false)],
        toArgs: (v) => ({ args: ['balance', ...(v.user ? [String(v.user)] : [])] }),
      },
      send: {
        description: 'Send your Coins to someone',
        options: [user('Who to send to'), text('amount', 'How many Coins', true, 12)],
        toArgs: (v) => ({ args: ['send', String(v.user), String(v.amount)] }),
      },
      top: { description: 'See who has the most Coins', toArgs: () => ({ args: ['top'] }) },
    },
  },
  shop: {
    subcommands: {
      list: { description: 'See what you can buy', toArgs: () => ({ args: ['list'] }) },
      buy: {
        description: 'Buy a role',
        options: [text('number', 'The number in the shop list', true, 3)],
        toArgs: (v) => ({ args: ['buy', String(v.number)] }),
      },
    },
  },
  bank: {
    subcommands: {
      give: {
        description: 'Give Coins to a member',
        options: [user('Who gets them'), text('amount', 'How many Coins', true, 12)],
        toArgs: (v) => ({ args: ['give', String(v.user), String(v.amount)] }),
      },
      take: {
        description: 'Take Coins from a member',
        options: [user('From whom'), text('amount', 'How many Coins', true, 12)],
        toArgs: (v) => ({ args: ['take', String(v.user), String(v.amount)] }),
      },
      reset: {
        description: 'Take away all Coins of a member',
        options: [user('Whose Coins to reset')],
        toArgs: (v) => ({ args: ['reset', String(v.user)] }),
      },
    },
  },
  ticket: {
    subcommands: {
      close: {
        description: 'Save the conversation and close this ticket',
        options: [reason],
        toArgs: (v) => ({ args: ['close', ...(v.reason ? [String(v.reason)] : [])] }),
      },
      claim: {
        description: 'Show that you handle this ticket, or stop handling it',
        toArgs: () => ({ args: ['claim'] }),
      },
      add: {
        description: 'Let someone see and write in this ticket',
        options: [user('Who to add')],
        toArgs: (v) => ({ args: ['add', String(v.user)] }),
      },
      remove: {
        description: 'Take someone out of this ticket',
        options: [user('Who to remove')],
        toArgs: (v) => ({ args: ['remove', String(v.user)] }),
      },
    },
  },
  whois: { options: [user('Member (default: you)', false)], toArgs: pick('user') },
};

export function slashOptionsFor(commandName: string, subcommand?: string | null): readonly SlashOption[] {
  const spec = SLASH_COMMANDS[commandName];
  return (subcommand ? spec?.subcommands?.[subcommand]?.options : spec?.options) ?? [];
}

/** Turns filled-in options into the argument list the command handlers understand, or an error message. */
export function buildSlashArgs(
  commandName: string,
  subcommand: string | null,
  values: SlashValues,
  channelId: string,
  config: HasLanguage
): SlashArgs | string {
  const spec = SLASH_COMMANDS[commandName];
  const action = subcommand ? spec?.subcommands?.[subcommand] : spec;
  const result = action?.toArgs?.(values, channelId) ?? { args: [] };
  if ('text' in result) return trText(config, result);
  if (result.duration === undefined) return result;

  const bounds = slashOptionsFor(commandName, subcommand).find((o) => o.duration)?.duration;
  if (commandName === 'slowmode' && /^(off|0)$/i.test(result.duration.trim())) return result;
  const parsed = parseDuration(result.duration, bounds);
  if (!parsed || parsed.remainder) {
    return tr(config, '`{duration}` is not a duration. Try `10m`, `2h` or `7d`.', { duration: result.duration });
  }
  if (parsed.error && bounds) {
    return tr(config, 'Duration must be between {time} and {time2}.', {
      time: trDuration(config, bounds.minMs),
      time2: trDuration(config, bounds.maxMs),
    });
  }
  return result;
}

const COMMON_DURATIONS = [
  '5s',
  '10s',
  '30s',
  '1m',
  '5m',
  '10m',
  '30m',
  '1h',
  '2h',
  '6h',
  '12h',
  '1d',
  '3d',
  '7d',
  '14d',
  '30d',
  '90d',
  '1y',
];

/** Autocomplete for a duration option: what was typed (if valid) first, then common values. */
const MAX_SUGGESTIONS = 25;

export function suggestFrom(
  typed: string,
  list: NonNullable<SlashOption['suggestions']>,
  config: HasLanguage = {}
): Array<{ name: string; value: string }> {
  const query = typed.trim().toLowerCase();
  return list
    .map(({ name, value }) => ({ name: trListed(config, name).slice(0, 100), english: name, value }))
    .filter((item) => [item.name, item.english, item.value].some((text) => text.toLowerCase().includes(query)))
    .slice(0, MAX_SUGGESTIONS)
    .map(({ name, value }) => ({ name, value }));
}

export function suggestDurations(
  typed: string,
  bounds: DurationBounds,
  allowOff = false,
  config: HasLanguage = {}
): Array<{ name: string; value: string }> {
  const query = typed.trim().toLowerCase();
  const fits = (value: string) => {
    const parsed = parseDuration(value, bounds);
    return parsed && !parsed.error && !parsed.remainder ? parsed.durationMs : null;
  };
  const candidates = [
    ...(query && fits(query) !== null ? [query] : []),
    ...COMMON_DURATIONS.filter((d) => d.startsWith(query)),
  ];
  const suggestions = [...new Set(candidates)].flatMap((value) => {
    const ms = fits(value);
    return ms === null || value.length > 100
      ? []
      : [{ name: `${value} (${trDuration(config, ms)})`.slice(0, 100), value }];
  });
  if (allowOff && 'off'.startsWith(query)) suggestions.unshift({ name: 'off', value: 'off' });
  return suggestions.slice(0, MAX_SUGGESTIONS);
}
