/* eslint-disable @typescript-eslint/no-explicit-any -- a small in-memory Discord server */
import { ChannelType, Collection } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ cfg: null as any }));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => state.cfg }));
let counters: typeof import('../services/voiceCounters.js');

function setup(counter: any = {}) {
  state.cfg = {
    enabledPlugins: { voice: true },
    voice: {
      creators: [],
      counters: [{ id: 'a', channelId: 'c', kind: 'members', template: 'Members: {count}', ...counter }],
    },
  };
  const channel: any = {
    id: 'c',
    type: ChannelType.GuildVoice,
    name: 'old',
    setName: vi.fn(async (name: string) => void (channel.name = name)),
  };
  const guild: any = {
    id: 'g',
    available: true,
    memberCount: 1234,
    premiumSubscriptionCount: 3,
    channels: { cache: new Map([['c', channel]]) },
    fetch: async () => ({ approximatePresenceCount: 77 }),
    roles: { cache: new Map([['r', {}]]), fetchMemberCounts: async () => new Map([['r', 5]]) },
    voiceStates: {
      cache: new Collection<string, any>([
        ['1', { channelId: 'x', member: { user: { bot: false } } }],
        ['2', { channelId: 'x', member: { user: { bot: true } } }],
        ['3', { channelId: null, member: { user: { bot: false } } }],
      ]),
    },
  };
  return { channel, guild, client: { guilds: { cache: new Map([['g', guild]]) } } as any };
}
const MIN = 60_000;
const start = 1_000_000_000;

beforeEach(async () => {
  vi.resetModules();
  counters = await import('../services/voiceCounters.js');
});

describe('Live Counters', () => {
  it('show each kind of number', async () => {
    for (const [kind, name] of [
      ['members', 'N 1,234'],
      ['online', 'N 77'],
      ['voice', 'N 1'],
      ['boosts', 'N 3'],
      ['role', 'N 5'],
    ]) {
      vi.resetModules();
      counters = await import('../services/voiceCounters.js');
      const s = setup({ kind, roleId: 'r', template: 'N {count}' });
      await counters.updateCounters(s.client, start);
      expect(s.channel.name).toBe(name);
    }
  });

  it('change every 10 minutes at most, only when the number changed, and at once when staff change the text', async () => {
    const s = setup();
    await counters.updateCounters(s.client, start);
    s.guild.memberCount = 1235;
    await counters.updateCounters(s.client, start + 9 * MIN);
    expect(s.channel.name).toBe('Members: 1,234');
    state.cfg.voice.counters[0].template = 'People: {count}';
    await counters.updateCounters(s.client, start + 9.5 * MIN);
    expect(s.channel.name).toBe('People: 1,235');
    await counters.updateCounters(s.client, start + 20 * MIN);
    expect(s.channel.setName).toHaveBeenCalledTimes(2);
  });

  it('never rename more often than Discord allows, however often staff change the text', async () => {
    const s = setup();
    for (let i = 0; i < 10; i++) {
      state.cfg.voice.counters[0].template = `T${i} {count}`;
      await counters.updateCounters(s.client, start + i * MIN);
    }
    expect(s.channel.setName).toHaveBeenCalledTimes(2);
    await counters.updateCounters(s.client, start + 11 * MIN);
    expect(s.channel.name).toBe('T9 1,234');
  });

  it('do not hold up other jobs while Discord holds back a rename', async () => {
    const s = setup();
    s.channel.setName.mockImplementation(() => new Promise(() => undefined));
    await counters.updateCounters(s.client, start);
    expect(s.channel.setName).toHaveBeenCalledTimes(1);
  });

  it('keep their name when the number is not known', async () => {
    const s = setup({ kind: 'online' });
    s.guild.fetch = async () => Promise.reject(new Error('down'));
    await counters.updateCounters(s.client, start);
    const gone = setup({ kind: 'role', roleId: 'deleted' });
    await counters.updateCounters(gone.client, start + 20 * MIN);
    expect([s.channel.name, gone.channel.name]).toEqual(['old', 'old']);
  });
});
