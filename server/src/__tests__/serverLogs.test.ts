import { EventEmitter } from 'node:events';
import { AuditLogEvent, Events, PermissionsBitField } from 'discord.js';
import { LOG_EVENTS, type LoggingEventKey } from '@nightbot/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ cfg: {} as Record<string, unknown> }));
vi.mock('../services/guildConfigCache.js', () => ({
  getGuildConfig: vi.fn(async () => state.cfg),
  invalidateGuildConfig: vi.fn(),
}));

const { wireServerLogs } = await import('../bot/plugins/serverLogs.js');
const { describeChannelChanges, describeMemberChanges, describeRoleChanges, describeServerChanges } =
  await import('../bot/plugins/logChanges.js');
const { emitGuildLog } = await import('../bot/plugins/logging.js');

const GUILD = '111111111111111111';
const posts: string[] = [];

const logChannel = {
  isTextBased: () => true,
  isDMBased: () => false,
  send: async (p: { embeds: Array<{ data: { title?: string; description?: string } }> }) => {
    posts.push(`${p.embeds[0]!.data.title}\n${p.embeds[0]!.data.description}`);
  },
};
const guild = {
  id: GUILD,
  name: 'Test',
  channels: { fetch: async () => logChannel },
  members: { me: { permissions: { has: () => false } } },
};

function configure(events: Record<string, object>, over: object = {}) {
  state.cfg = {
    enabledPlugins: { logging: true },
    logging: {
      mode: 'embed',
      defaultChannelId: 'log',
      ignoredChannels: [],
      ignoredRoles: [],
      privateChannelLogs: [],
      events,
      ...over,
    },
  };
}

function client() {
  const c = new EventEmitter() as EventEmitter & { guilds: unknown };
  c.guilds = { cache: new Map([[GUILD, guild]]) };
  wireServerLogs(c as never);
  return c;
}
const settle = () => new Promise((r) => setTimeout(r, 5));

const role = (over: object = {}) => ({
  id: 'r1',
  guild,
  name: 'Helper',
  hexColor: '#111111',
  hoist: false,
  mentionable: false,
  icon: null,
  permissions: new PermissionsBitField(0n),
  ...over,
});
const channel = (over: object = {}) => ({
  id: 'c1',
  guild,
  name: 'general',
  isDMBased: () => false,
  type: 0,
  topic: null,
  parentId: null,
  rateLimitPerUser: 0,
  nsfw: false,
  permissionOverwrites: { cache: new Map() },
  ...over,
});
const member = (roles: string[], over: object = {}) => ({
  id: 'u1',
  guild,
  nickname: null,
  communicationDisabledUntilTimestamp: null,
  roles: { cache: new Map(roles.map((r) => [r, { id: r }])) },
  ...over,
});
const emoji = (name: string) => ({ id: 'e1', guild, name, toString: () => `<:${name}:1>` });
const sticker = (name: string) => ({ id: 's1', guild, name, description: null, tags: 'x' });
const invite = { guild: { id: GUILD }, code: 'abc', channelId: 'c1', inviterId: 'u1', maxUses: 0, maxAge: 0 };
const scheduled = (name: string) => ({ id: 'ev', guild, guildId: GUILD, name, status: 1, scheduledStartTimestamp: 0 });
const rule = (name: string) => ({ id: 'ar', guild, name, enabled: true, creatorId: 'u1' });

/** One real Discord event for each log event handled in serverLogs. */
const TRIGGERS: Partial<Record<LoggingEventKey, [event: string, ...args: unknown[]]>> = {
  channelCreate: [Events.ChannelCreate, channel()],
  channelDelete: [Events.ChannelDelete, channel()],
  channelUpdate: [Events.ChannelUpdate, channel(), channel({ name: 'chat' })],
  roleCreate: [Events.GuildRoleCreate, role()],
  roleDelete: [Events.GuildRoleDelete, role()],
  roleUpdate: [Events.GuildRoleUpdate, role(), role({ name: 'Mod' })],
  memberUpdate: [Events.GuildMemberUpdate, member([]), member(['r1'])],
  memberKick: [
    Events.GuildAuditLogEntryCreate,
    { action: AuditLogEvent.MemberKick, targetId: 'u1', executorId: 'm1', reason: 'spam' },
    guild,
  ],
  memberPrune: [
    Events.GuildAuditLogEntryCreate,
    {
      action: AuditLogEvent.MemberPrune,
      targetId: null,
      executorId: 'm1',
      reason: null,
      extra: { removed: 4, days: 7 },
    },
    guild,
  ],
  serverUpdate: [Events.GuildUpdate, { ...guild, name: 'Old' }, { ...guild, name: 'New' }],
  serverEventCreate: [Events.GuildScheduledEventCreate, scheduled('Party')],
  serverEventUpdate: [Events.GuildScheduledEventUpdate, scheduled('Party'), scheduled('Big Party')],
  serverEventDelete: [Events.GuildScheduledEventDelete, scheduled('Party')],
  emojiCreate: [Events.GuildEmojiCreate, emoji('wave')],
  emojiDelete: [Events.GuildEmojiDelete, emoji('wave')],
  emojiUpdate: [Events.GuildEmojiUpdate, emoji('wave'), emoji('hello')],
  stickerCreate: [Events.GuildStickerCreate, sticker('cat')],
  stickerDelete: [Events.GuildStickerDelete, sticker('cat')],
  stickerUpdate: [Events.GuildStickerUpdate, sticker('cat'), sticker('dog')],
  inviteCreate: [Events.InviteCreate, invite],
  inviteDelete: [Events.InviteDelete, invite],
  discordAutomodRuleCreate: [Events.AutoModerationRuleCreate, rule('No links')],
  discordAutomodRuleUpdate: [Events.AutoModerationRuleUpdate, rule('No links'), rule('No ads')],
  discordAutomodRuleDelete: [Events.AutoModerationRuleDelete, rule('No links')],
  discordAutomodActionExecution: [
    Events.AutoModerationActionExecution,
    { guild, action: { type: 1 }, userId: 'u1', channelId: 'c1', matchedKeyword: 'ad', content: 'buy ad' },
  ],
};

beforeEach(() => {
  posts.length = 0;
});

describe('server logs', () => {
  it.each(Object.entries(TRIGGERS))('%s is posted when it happens', async (key, trigger) => {
    configure({ [key]: { enabled: true } });
    client().emit(...(trigger as [string, ...unknown[]]));
    await settle();
    expect(posts).toHaveLength(1);
  });

  it.each(Object.entries(TRIGGERS))('%s is silent when switched off', async (_key, trigger) => {
    configure({});
    client().emit(...(trigger as [string, ...unknown[]]));
    await settle();
    expect(posts).toEqual([]);
  });

  it('a kick names the moderator and the reason', async () => {
    configure({ memberKick: { enabled: true } });
    client().emit(...(TRIGGERS.memberKick as [string, ...unknown[]]));
    await settle();
    expect(posts[0]).toContain('<@u1>');
    expect(posts[0]).toContain('<@m1>');
    expect(posts[0]).toContain('spam');
  });

  it('an update with nothing worth logging posts nothing', async () => {
    configure({ channelUpdate: { enabled: true } });
    client().emit(Events.ChannelUpdate, channel(), channel({ position: 3 }));
    await settle();
    expect(posts).toEqual([]);
  });

  it('a switched-off kind of change is left out', async () => {
    configure({ channelUpdate: { enabled: true, disabledSubEvents: ['name'] } });
    const c = client();
    c.emit(Events.ChannelUpdate, channel(), channel({ name: 'chat' }));
    await settle();
    expect(posts).toEqual([]);
    c.emit(Events.ChannelUpdate, channel(), channel({ name: 'chat', topic: 'hi' }));
    await settle();
    expect(posts).toHaveLength(1);
    expect(posts[0]).not.toContain('chat');
  });

  it('members with an ignored role are not logged', async () => {
    configure({ memberUpdate: { enabled: true } }, { ignoredRoles: ['staff'] });
    client().emit(Events.GuildMemberUpdate, member(['staff']), member(['staff', 'r1']));
    await settle();
    expect(posts).toEqual([]);
  });

  it('only known kinds of change are listed, and each one the catalog offers can happen', () => {
    const offered = (key: LoggingEventKey) => LOG_EVENTS.find((e) => e.key === key)!.subEvents!.map((s) => s.id);
    const ids = (list: Array<{ id: string }>) => list.map((c) => c.id).sort();
    const overwrites = { cache: new Map([['r1', { id: 'r1', allow: { bitfield: 1n }, deny: { bitfield: 0n } }]]) };
    expect(
      ids(
        describeChannelChanges(
          {},
          channel({ bitrate: 1, userLimit: 0 }) as never,
          channel({
            name: 'b',
            topic: 't',
            parentId: 'p',
            rateLimitPerUser: 5,
            nsfw: true,
            bitrate: 2,
            userLimit: 3,
            permissionOverwrites: overwrites,
          }) as never
        )
      )
    ).toEqual(offered('channelUpdate').sort());
    expect(
      ids(
        describeRoleChanges(
          {},
          role() as never,
          role({
            name: 'b',
            hexColor: '#222222',
            hoist: true,
            mentionable: true,
            icon: 'x',
            permissions: new PermissionsBitField(8n),
          }) as never
        )
      )
    ).toEqual(offered('roleUpdate').sort());
    expect(
      ids(
        describeMemberChanges(
          {},
          member([]) as never,
          member(['r1'], { nickname: 'n', communicationDisabledUntilTimestamp: Date.now() + 60_000 }) as never
        )
      )
    ).toEqual(offered('memberUpdate').sort());
    const server = {
      name: 'a',
      description: null,
      icon: null,
      banner: null,
      ownerId: '1',
      verificationLevel: 0,
      vanityURLCode: null,
    };
    expect(
      ids(
        describeServerChanges(
          {},
          server as never,
          {
            name: 'b',
            description: 'd',
            icon: 'i',
            banner: 'b',
            ownerId: '2',
            verificationLevel: 1,
            vanityURLCode: 'v',
          } as never
        )
      )
    ).toEqual(offered('serverUpdate').sort());
  });
});

describe('log catalog', () => {
  it('lists every event once', () => {
    const keys = LOG_EVENTS.map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(37);
  });

  it('an event is not posted without its own switch', async () => {
    configure({});
    await emitGuildLog({
      guild: guild as never,
      cfg: state.cfg as never,
      eventKey: 'memberJoin',
      title: 't',
      description: 'd',
    });
    expect(posts).toEqual([]);
  });
});
