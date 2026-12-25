import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  cfg: {} as Record<string, unknown>,
  usage: [] as Array<Record<string, unknown>>,
  reports: [] as unknown[],
}));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => state.cfg }));
vi.mock('../services/usageLogService.js', () => ({
  recordUsageLog: async (u: Record<string, unknown>) => void state.usage.push(u),
}));
vi.mock('../db/models/Community.js', async (orig) => ({
  ...(await orig<object>()),
  ReportModel: {
    findOne: async () => null,
    create: async (d: { reporters: unknown[] }) => {
      state.reports.push(d);
      return { ...d, _id: 'r1', save: async () => null };
    },
  },
}));

const { routeInteraction } = await import('../bot/interactionRouter.js');

const USER = '333333333333333333';
const TARGET = '222222222222222222';
const logged: string[] = [];

function configure(report: object, suggestions: object = {}) {
  state.cfg = {
    core: { ignoredChannels: [], ignoredRoles: [], restrictToMods: false, respondWithEmbeds: false },
    commands: {},
    moderation: { moderatorRoles: [] },
    enabledPlugins: { report: true, suggestions: true, logging: true },
    logging: {
      mode: 'embed',
      defaultChannelId: 'log',
      ignoredChannels: [],
      ignoredRoles: [],
      privateChannelLogs: [],
      events: { commandLogs: { enabled: true } },
    },
    report: {
      notifyRoles: [],
      blockedRoles: [],
      exemptRoles: [],
      messageReasons: [],
      userReasons: [],
      askReason: false,
      allowAnonymous: false,
      ...report,
    },
    suggestions: { submissionStyle: 'slash', modalTitle: 'Idea', modalFields: [], ...suggestions },
  };
}

function interaction(kind: string, over: object = {}) {
  const calls: string[] = [];
  const is = (k: string) => () => k === kind;
  const member = {
    id: USER,
    permissions: { has: () => false },
    roles: { cache: new Map() },
    guild: { ownerId: 'x' },
  };
  return {
    calls,
    interaction: {
      isChatInputCommand: is('slash'),
      isAutocomplete: is('autocomplete'),
      isButton: is('button'),
      isModalSubmit: is('modal'),
      isUserSelectMenu: is('user list'),
      isStringSelectMenu: is('string list'),
      isMessageContextMenuCommand: is('message'),
      isUserContextMenuCommand: is('user'),
      user: { id: USER, username: 'sam' },
      member: {},
      channelId: 'chat',
      targetId: '444444444444444444',
      guildId: '111111111111111111',
      guild: {
        id: '111111111111111111',
        ownerId: 'x',
        members: { fetch: async () => member },
        channels: {
          fetch: async () => ({
            isTextBased: () => true,
            isDMBased: () => false,
            permissionsFor: () => null,
            send: async (p: { embeds: Array<{ data: { description: string } }> }) =>
              void logged.push(p.embeds[0]!.data.description),
          }),
        },
      },
      showModal: async (m: { toJSON: () => { custom_id: string } }) => void calls.push(`form ${m.toJSON().custom_id}`),
      deferReply: async (o: { flags?: number }) => void calls.push(o?.flags ? 'private' : 'public'),
      editReply: async (p: { content?: string }) => void calls.push(`reply ${p.content}`),
      deleteReply: async () => null,
      followUp: async () => null,
      deferred: true,
      ...over,
    } as never,
  };
}

beforeEach(() => {
  state.usage = [];
  state.reports = [];
  logged.length = 0;
});

describe('right-click Report Message', () => {
  it('opens the form when staff ask for a reason', async () => {
    configure({ askReason: true });
    const { interaction: i, calls } = interaction('message');
    await routeInteraction(i);
    expect(calls).toEqual(['form nb_rep_form:message:444444444444444444:chat']);
  });

  it('reports straight away otherwise, visible only to the reporter', async () => {
    configure({});
    const { interaction: i, calls } = interaction('message');
    await routeInteraction(i);
    expect(calls[0]).toBe('private');
  });
});

describe('an anonymous report', () => {
  const options = {
    getSubcommand: () => 'user',
    get: (name: string) => ({ value: { user: TARGET, reason: 'scam', anonymous: true }[name] }),
  };

  it('is answered privately and leaves no name in any log', async () => {
    configure({ allowAnonymous: true });
    const { interaction: i, calls } = interaction('slash', { commandName: 'report', options });
    await routeInteraction(i);
    expect(calls[0]).toBe('private');
    expect(state.reports).toHaveLength(1);
    const everything = JSON.stringify(state.usage) + logged.join();
    expect(everything).not.toContain(USER);
    expect(everything).not.toContain('sam');
    expect(everything).not.toContain('scam');
  });
});

describe('/suggest', () => {
  const options = { getSubcommand: () => null, get: () => ({ value: 'music night' }) };
  const modalFields = [{ id: 'f1', type: 'paragraph', label: 'Idea', required: true }];

  it('opens the form when the server uses forms', async () => {
    configure({}, { submissionStyle: 'modal', modalFields });
    const { interaction: i, calls } = interaction('slash', { commandName: 'suggest', options });
    await routeInteraction(i);
    expect(calls).toEqual(['form nb_sug_form']);
  });

  it('answers right away when it does not', async () => {
    configure({}, { modalFields });
    const { interaction: i, calls } = interaction('slash', { commandName: 'suggest', options });
    await routeInteraction(i);
    expect(calls[0]).toBe('public');
  });
});
