import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/caseService.js', () => ({ createModCase: vi.fn(async () => ({ caseNumber: 1 })) }));
vi.mock('../db/models/Moderation.js', () => ({
  AutomodInfractionModel: { create: vi.fn(async () => null), countDocuments: vi.fn(async () => 0) },
}));

const { enforceAutomodHit } = await import('../bot/plugins/automodActions.js');

const GUILD = '111111111111111111';
type Sent = { channel: string; text: string; mentions?: unknown };
let sent: Sent[];

function setup(filter: object, automod: object = {}, logging: object | null = null) {
  sent = [];
  const channel = (id: string) => ({
    id,
    isTextBased: () => true,
    isDMBased: () => false,
    send: async (p: {
      content?: string;
      embeds?: Array<{ data: { description?: string } }>;
      allowedMentions?: unknown;
    }) => {
      sent.push({ channel: id, text: p.content ?? p.embeds?.[0]?.data.description ?? '', mentions: p.allowedMentions });
      return { delete: async () => null };
    },
  });
  const dms: string[] = [];
  const guild = { id: GUILD, name: 'Test', memberCount: 1, channels: { fetch: async (id: string) => channel(id) } };
  const message = {
    id: 'm1',
    guild,
    channel: channel('chat'),
    deletable: true,
    delete: vi.fn(async () => null),
    client: { user: { id: '888888888888888888' } },
    author: { id: '222222222222222222', username: 'sam', send: async (t: string) => void dms.push(t) },
  };
  const cfg = {
    enabledPlugins: { automod: true, logging: Boolean(logging) },
    automod: { dmOnWarn: false, repeatOffender: { enabled: false }, filters: { badWords: filter }, ...automod },
    logging: { mode: 'embed', events: {}, ignoredChannels: [], ignoredRoles: [], privateChannelLogs: [], ...logging },
  };
  const run = (action = 'delete_warn') =>
    enforceAutomodHit(
      message as never,
      cfg as never,
      { filterKey: 'badWords', action, reason: { text: 'Blocked word detected' } } as never
    );
  return { run, message, dms };
}

const LOG_ON = {
  separateEvents: true,
  events: { discordAutomodActionExecution: { enabled: true, channelId: 'logs' } },
};

beforeEach(() => vi.clearAllMocks());

describe('what happens after an Automod filter triggers', () => {
  it("uses the filter's own log channel first", async () => {
    await setup({ logChannelId: 'filter-log' }, { logChannelId: 'automod-log' }).run();
    expect(sent.map((s) => s.channel)).toEqual(['filter-log']);
  });

  it('falls back to the Automod log channel', async () => {
    await setup({}, { logChannelId: 'automod-log' }).run();
    expect(sent.map((s) => s.channel)).toEqual(['automod-log']);
    expect(sent[0]!.text).toContain('Blocked word');
  });

  it('also logs through Logging, but never twice in one channel', async () => {
    await setup({}, { logChannelId: 'automod-log' }, LOG_ON).run();
    expect(sent.map((s) => s.channel)).toEqual(['automod-log', 'logs']);
    await setup({}, { logChannelId: 'logs' }, LOG_ON).run();
    expect(sent.map((s) => s.channel)).toEqual(['logs']);
  });

  it('posts the custom warning in the channel and pings only the author', async () => {
    const { run } = setup({ customWarningMessage: 'Watch it {user}' });
    await run();
    expect(sent).toEqual([
      { channel: 'chat', text: 'Watch it <@222222222222222222>', mentions: { users: ['222222222222222222'] } },
    ]);
  });

  it('uses the custom warning in the DM too', async () => {
    const { run, dms } = setup({ customWarningMessage: 'Watch it' }, { dmOnWarn: true });
    await run();
    expect(dms).toEqual(['Watch it']);
  });

  it('a delete-only filter gives no warning', async () => {
    const { run, message } = setup({ customWarningMessage: 'Watch it' }, { dmOnWarn: true });
    expect(await run('delete')).toBe(true);
    expect(message.delete).toHaveBeenCalled();
    expect(sent).toEqual([]);
  });
});
