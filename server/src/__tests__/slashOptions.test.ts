import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILT_IN_COMMANDS, COMMAND_DURATION_BOUNDS, FUN_COMMANDS, PLUGINS_REGISTRY } from '@nightbot/shared';
import type { UnifiedCommandContext } from '../bot/commands/helpers.js';

const createModCase = vi.hoisted(() => vi.fn(async () => ({ caseNumber: 1 })));
vi.mock('../services/caseService.js', async (orig) => ({ ...(await orig<object>()), createModCase }));

const guildConfig = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('../services/guildConfigCache.js', () => ({
  getGuildConfig: async () => guildConfig.value,
  updateGuildConfig: vi.fn(),
}));
vi.mock('../services/usageLogService.js', () => ({ recordUsageLog: vi.fn() }));

const { buildSlashCommandPayloads } = await import('../bot/client.js');
const { SLASH_COMMANDS, buildSlashArgs, suggestDurations, suggestFrom } =
  await import('../bot/commands/slashOptions.js');
const { handleChatInputCommand } = await import('../bot/commands/dispatcher.js');
const { executeModerationCommand } = await import('../bot/commands/moderation.js');
const { executeRobloxCommand } = await import('../bot/commands/roblox.js');
const { ScheduledTaskModel } = await import('../db/models/System.js');

const HERE = '333333333333333333';
const OTHER = '444444444444444444';
const TARGET = '555555555555555555';
const MOD = '666666666666666666';

interface OptionJson {
  name: string;
  type: number;
  required?: boolean;
  options?: OptionJson[];
}

describe('lists that keep growing', () => {
  const plugins = PLUGINS_REGISTRY.map((p) => ({ name: p.defaultName, value: p.slug }));

  it('are suggestions, because Discord allows 25 fixed choices and there are more plugins', () => {
    expect(plugins.length).toBeGreaterThan(25);
    expect(suggestFrom('', plugins)).toHaveLength(25);
    expect(suggestFrom('give', plugins)).toEqual([{ name: 'Giveaways', value: 'giveaways' }]);
  });

  it('are found by their Arabic name too', () => {
    const ar = { core: { language: 'ar' as const } };
    expect(suggestFrom('السحو', plugins, ar)).toEqual([{ name: 'السحوبات', value: 'giveaways' }]);
    expect(suggestFrom('giveaways', plugins, ar)).toEqual([{ name: 'السحوبات', value: 'giveaways' }]);
  });
});

describe('slash command registration', () => {
  // The builders validate names, lengths and choice counts, so building at all is already a check.
  const payloads = buildSlashCommandPayloads() as unknown as Array<{
    name: string;
    type?: number;
    options?: OptionJson[];
  }>;

  it('only defines options for commands that exist', () => {
    const known = new Set([...BUILT_IN_COMMANDS, ...FUN_COMMANDS].map((c) => c.name));
    expect(Object.keys(SLASH_COMMANDS).filter((name) => !known.has(name))).toEqual([]);
  });

  it('replaced the free-text input option everywhere', () => {
    expect(JSON.stringify(payloads)).not.toContain('"input"');
  });

  it('lists required options before optional ones, as Discord demands', () => {
    for (const cmd of payloads) {
      const lists = [cmd.options ?? [], ...(cmd.options ?? []).map((o) => o.options ?? [])];
      for (const list of lists) {
        const flags = list.filter((o) => o.type > 2).map((o) => Boolean(o.required));
        expect(flags, cmd.name).toEqual([...flags].sort((a, b) => Number(b) - Number(a)));
      }
    }
  });
});

describe('buildSlashArgs', () => {
  const build = (name: string, values = {}, sub: string | null = null) => buildSlashArgs(name, sub, values, HERE, {});

  it('keeps the duration apart from the reason', () => {
    expect(build('mute', { user: TARGET, reason: '2 hours of spam', silent: true })).toEqual({
      args: [TARGET, '2 hours of spam', '--silent'],
      duration: undefined,
    });
    expect(build('ban', { user: TARGET, duration: '7d', reason: 'spam' })).toEqual({
      args: [TARGET, 'spam'],
      duration: '7d',
    });
  });

  it('rejects durations that are invalid or out of bounds', () => {
    expect(build('mute', { user: TARGET, duration: 'soon' })).toMatch(/not a duration/);
    expect(build('mute', { user: TARGET, duration: '1h please' })).toMatch(/not a duration/);
    expect(build('mute', { user: TARGET, duration: '5s' })).toMatch(/must be between/);
    expect(build('slowmode', { duration: 'off' })).toMatchObject({ duration: 'off' });
  });

  it('always names the channel for lock and say, so a channel in the text is not the target', () => {
    expect(build('lock', { reason: `<#${OTHER}> raid` })).toMatchObject({ args: [HERE, `<#${OTHER}> raid`] });
    expect(build('say', { message: `<#${OTHER}> is open\nsee you`, color: '#ff0000' })).toEqual({
      args: ['-e', '-c', '#ff0000', HERE, `<#${OTHER}> is open\nsee you`],
    });
  });

  it('refuses a purge that would delete more than intended', () => {
    expect(build('purge')).toMatch(/Set `count`/);
    expect(build('purge', { count: 5, filter: 'contains' })).toMatch(/needs `text`/);
    expect(build('purge', { count: 5, filter: 'contains', text: '  ' })).toMatch(/needs `text`/);
    expect(build('purge', { count: 5, filter: 'bots', text: 'x' })).toMatch(/does not use/);
    expect(build('purge', { count: 5, text: 'bad link' })).toMatchObject({ args: ['contains', '5', 'bad link'] });
    expect(build('purge', { within: '10m' })).toEqual({ args: ['100'], duration: '10m' });
  });

  it('builds subcommands and defaults', () => {
    expect(build('note', { user: TARGET, text: 'hi' }, 'edit')).toEqual({ args: ['edit', TARGET, 'last', 'hi'] });
    expect(build('case')).toEqual({ args: ['last'] });
    expect(build('remindme', { duration: '2h', text: '1 day left' }, 'set')).toEqual({
      args: ['1 day left'],
      duration: '2h',
    });
    expect(build('ping')).toEqual({ args: [] });
  });

  it('offers dashboard choices that each open their own plugin', () => {
    for (const plugin of PLUGINS_REGISTRY) {
      const found = PLUGINS_REGISTRY.find(
        (p) => p.slug.includes(plugin.slug) || p.defaultName.toLowerCase().includes(plugin.slug)
      );
      expect(found?.slug).toBe(plugin.slug);
    }
  });
});

describe('suggestDurations', () => {
  it('stays inside the bounds and offers what was typed first', () => {
    expect(suggestDurations('', COMMAND_DURATION_BOUNDS.mute).map((s) => s.value)).not.toContain('90d');
    expect(suggestDurations('45m', COMMAND_DURATION_BOUNDS.mute)[0]).toEqual({
      name: '45m (45 minutes)',
      value: '45m',
    });
    expect(suggestDurations('nonsense', COMMAND_DURATION_BOUNDS.mute)).toEqual([]);
    expect(suggestDurations('', COMMAND_DURATION_BOUNDS.slowmode, true)[0].value).toBe('off');
  });
});

describe('running slash commands', () => {
  const config = {
    core: { ignoredChannels: [], ignoredRoles: [] },
    commands: {},
    enabledPlugins: {},
    autoPunish: { pointValues: {} },
    moderation: {
      moderatorRoles: [],
      presetReasons: [],
      banDeleteDays: 0,
      defaultBanDurationMs: null,
      showCaseNumberOnConfirmation: true,
    },
  };
  const makeMember = (id: string, position: number, isAdmin = false) => ({
    id,
    bannable: true,
    permissions: { has: () => isAdmin },
    roles: { cache: new Map(), highest: { position } },
    displayAvatarURL: () => 'https://example.test/a.png',
    user: { username: id },
    guild: null as unknown,
  });
  let guild: Record<string, unknown>;
  let members: Record<string, ReturnType<typeof makeMember>>;
  const ban = vi.fn();
  const fetchMessages = vi.fn();
  const bulkDelete = vi.fn(async (list: unknown[]) => new Map(list.map((m, i) => [i, m])));

  function interaction(commandName: string, options: Record<string, unknown>) {
    return {
      guild,
      member: {},
      commandName,
      channelId: HERE,
      user: { id: MOD, username: 'mod' },
      options: {
        getSubcommand: () => null,
        get: (name: string) => (name in options ? { value: options[name] } : null),
      },
      deferred: false,
      replied: false,
      reply: vi.fn(async () => undefined),
      deferReply: vi.fn(async function (this: { deferred: boolean }) {
        this.deferred = true;
      }),
      editReply: vi.fn(async () => undefined),
      deleteReply: vi.fn(async () => undefined),
      followUp: vi.fn(async () => undefined),
      fetchReply: vi.fn(async () => ({ id: 'own-reply' })),
    };
  }

  beforeEach(() => {
    guildConfig.value = config;
    members = { [MOD]: makeMember(MOD, 10, true), [TARGET]: makeMember(TARGET, 1) };
    guild = {
      id: 'g',
      name: 'Guild',
      ownerId: 'owner',
      client: { user: { id: 'bot' }, users: { fetch: async () => null } },
      members: { fetch: async (id: string) => members[id] ?? null, me: { roles: { highest: { position: 50 } } }, ban },
      channels: {
        cache: new Map(),
        fetch: async () => ({
          isTextBased: () => true,
          isDMBased: () => false,
          bulkDelete,
          messages: { fetch: fetchMessages },
        }),
      },
      roles: { cache: new Map() },
    };
    for (const m of Object.values(members)) m.guild = guild;
    vi.spyOn(ScheduledTaskModel, 'create').mockResolvedValue({} as never);
  });
  afterEach(() => vi.clearAllMocks());

  it('bans for the chosen duration and keeps a reason that looks like one', async () => {
    const i = interaction('ban', { user: TARGET, duration: '7d', reason: '2 hours of spam' });
    await handleChatInputCommand(i as never);
    expect(createModCase).toHaveBeenCalledWith(
      expect.objectContaining({ targetId: TARGET, durationMs: 7 * 86_400_000, reason: '2 hours of spam' })
    );

    await handleChatInputCommand(interaction('ban', { user: TARGET, reason: '2 hours of spam' }) as never);
    expect(createModCase).toHaveBeenLastCalledWith(
      expect.objectContaining({ durationMs: null, reason: '2 hours of spam' })
    );
  });

  it('answers an invalid duration privately and does nothing', async () => {
    const i = interaction('ban', { user: TARGET, duration: 'forever' });
    await handleChatInputCommand(i as never);
    expect(i.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('not a duration') })
    );
    expect(ban).not.toHaveBeenCalled();
  });

  it('runs utility commands while the Roblox plugin is off', async () => {
    const i = interaction('avatar', {});
    await handleChatInputCommand(i as never);
    expect(i.editReply).toHaveBeenCalledWith(expect.objectContaining({ embeds: expect.any(Array) }));
  });

  const message = (id: string, ageMs: number) =>
    [
      id,
      { id, createdTimestamp: Date.now() - ageMs, pinned: false, content: id, author: { id: 'bot', bot: true } },
    ] as const;

  it('purges by count and age together, without deleting its own pending reply', async () => {
    fetchMessages.mockResolvedValue(
      new Map([message('own-reply', 0), message('new', 60_000), message('new2', 90_000), message('old', 3_600_000)])
    );
    const i = interaction('purge', { count: 5, within: '10m' });
    await handleChatInputCommand(i as never);
    expect((bulkDelete.mock.calls[0][0] as Array<{ id: string }>).map((m) => m.id)).toEqual(['new', 'new2']);
    expect(i.editReply).toHaveBeenCalledWith(expect.objectContaining({ content: 'Deleted **2** messages.' }));

    bulkDelete.mockClear();
    await handleChatInputCommand(interaction('clean', {}) as never);
    expect((bulkDelete.mock.calls[0][0] as Array<{ id: string }>).map((m) => m.id)).toEqual(['new', 'new2', 'old']);
  });

  const prefixCtx = (commandName: string, rawArgs: string, member = members[MOD]) => {
    const reply = vi.fn(async () => undefined);
    const ctx = {
      guild,
      member,
      channelId: HERE,
      authorId: member.id,
      authorTag: 'x',
      commandName,
      rawArgs,
      args: rawArgs.split(/\s+/).filter(Boolean),
      config: { ...config, enabledPlugins: { roblox: true } },
      repliedMessageAuthorId: null,
      reply,
    };
    return { ctx: ctx as unknown as UnifiedCommandContext, reply };
  };

  it('leaves prefix commands reading the duration from the text', async () => {
    await executeModerationCommand(prefixCtx('ban', `<@${TARGET}> 7d spam`).ctx);
    expect(createModCase).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 7 * 86_400_000, reason: 'spam' }));
  });

  it('does not purge anything when the amount is unreadable', async () => {
    const { ctx, reply } = prefixCtx('purge', 'bot 50');
    await executeModerationCommand(ctx);
    expect(bulkDelete).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalledWith(expect.stringContaining('Usage'));
  });

  it('only lets administrators bypass Roblox verification', async () => {
    const { ctx, reply } = prefixCtx('verify', `bypass ${TARGET} Builderman`, members[TARGET]);
    await executeRobloxCommand(ctx);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('administrators') }));
  });
});
