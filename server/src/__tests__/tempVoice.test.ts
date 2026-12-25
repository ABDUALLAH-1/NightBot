/* eslint-disable @typescript-eslint/no-explicit-any -- a small in-memory Discord server and database */
import { ChannelType, Collection, PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ docs: [] as any[], cfg: null as any }));
const matches = (doc: any, f: any) => Object.entries(f).every(([k, v]) => doc[k] === v);
vi.mock('../db/models/Voice.js', () => {
  const lean = (value: any) => ({ lean: async () => structuredClone(value), select: () => lean(value) });
  return {
    TempVoiceModel: {
      create: async (d: any) => (db.docs.push(structuredClone(d)), { toObject: () => structuredClone(d) }),
      findOne: (f: any) => lean(db.docs.find((d) => matches(d, f)) ?? null),
      find: (f: any) => lean(db.docs.filter((d) => matches(d, f))),
      exists: async (f: any) => db.docs.some((d) => matches(d, f)),
      countDocuments: async (f: any) => db.docs.filter((d) => matches(d, f)).length,
      updateOne: async (f: any, u: any) => {
        const doc = db.docs.find((d) => matches(d, f));
        if (doc) Object.assign(doc, u.$set);
      },
      deleteOne: async (f: any) => void (db.docs = db.docs.filter((d) => !matches(d, f))),
    },
  };
});
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => db.cfg }));

const G = '100000000000000000';
const BOT = '888888888888888888';
let voice: typeof import('../services/tempVoice.js');
let buttons: typeof import('../bot/plugins/tempVoice.js');

function setup(creator: any = {}) {
  db.cfg = {
    core: { language: 'en' },
    enabledPlugins: { voice: true, automod: true },
    moderation: { moderatorRoles: [] },
    automod: { filters: { badWords: { action: 'delete', words: ['rude'], antiBypass: true } } },
    voice: {
      creators: [{ id: 'c', channelId: 'lobby', nameTemplate: "{user.nick}'s channel", userLimit: 5, ...creator }],
      counters: [],
    },
  };
  const channels = new Map<string, any>();
  const members = new Map<string, any>();
  const fail = { create: 0, remove: false, access: false, move: false };
  let n = 0;
  const addChannel = (o: any) => {
    const c: any = {
      id: `ch${++n}`,
      guild,
      guildId: G,
      parentId: null,
      bitrate: 64000,
      isVoiceBased: () => c.type === ChannelType.GuildVoice,
      get members() {
        return new Collection([...members].filter(([, m]) => m.voice.channelId === c.id));
      },
      sent: [] as any[],
      edits: [] as any[],
      send: async (b: any) => (c.sent.push(b), { id: 'panel' }),
      messages: { edit: async (_i: string, b: any) => void c.edits.push(b) },
      setName: vi.fn(async (name: string) => void (c.name = name)),
      setUserLimit: vi.fn(async (l: number) => void (c.userLimit = l)),
      delete: vi.fn(async () => {
        if (fail.remove) throw new Error('Missing Permissions');
        channels.delete(c.id);
        for (const m of members.values()) if (m.voice.channelId === c.id) m.voice.channelId = null;
      }),
      ...o,
    };
    c.permissionOverwrites = {
      cache: new Map(),
      set: vi.fn(async (list: any[]) => {
        if (fail.access) throw new Error('Missing Permissions');
        c.access = list;
      }),
    };
    channels.set(c.id, c);
    return c;
  };
  const roles = new Map([['mod', { id: 'mod', managed: false, permissions: new PermissionsBitField(P.BanMembers) }]]);
  const guild: any = {
    id: G,
    name: 'Town',
    available: true,
    ownerId: 'boss',
    maximumBitrate: 96000,
    roles: { cache: roles },
    client: { user: { id: BOT } },
    channels: {
      cache: channels,
      create: vi.fn(async (o: any) => {
        if (fail.create > 0 && fail.create--) throw new Error('Maximum number of channels in category');
        return addChannel({ ...o, access: o.permissionOverwrites, parentId: o.parent });
      }),
    },
    members: {
      me: { permissions: new PermissionsBitField(P.Administrator) },
      fetch: async (id: string) => members.get(id) ?? Promise.reject(new Error('Unknown Member')),
    },
  };
  const lobby = addChannel({ id: 'lobby', name: 'Create', type: ChannelType.GuildVoice, parentId: 'cat' });
  addChannel({ id: 'cat', name: 'Voice', type: ChannelType.GuildCategory });
  const add = (id: string, bits = 0n, bot = false) => {
    const m: any = {
      id,
      guild,
      nickname: id,
      user: { id, username: id, bot },
      permissions: { has: (b: bigint) => new PermissionsBitField(bits).has(b) },
      roles: { cache: new Map() },
    };
    m.voice = {
      channelId: null,
      setChannel: vi.fn(async (c: any) => {
        if (fail.move) throw new Error('Missing Permissions');
        await move(m, c.id);
      }),
      disconnect: vi.fn(async () => move(m, null)),
    };
    members.set(id, m);
    return m;
  };
  /** Moves someone the way Discord reports it. */
  const move = async (m: any, to: string | null) => {
    const from = m.voice.channelId;
    m.voice.channelId = to;
    const side = (id: string | null) => ({ guild, member: m, channelId: id, channel: channels.get(id ?? '') ?? null });
    await voice.handleVoiceMove(side(from) as any, side(to) as any, db.cfg);
  };
  const press = async (m: any, channel: any, action: string, extra: any = {}) => {
    const replies: any[] = [];
    const kind = extra.kind ?? 'button';
    const prefix = { button: 'nb_vc:', form: 'nb_vc_form:', pick: 'nb_vc_pick:' }[kind as 'button'];
    await buttons.handleVoiceInteraction({
      guild,
      channelId: channel.id,
      customId: `${prefix}${action}`,
      user: { id: m.id },
      isButton: () => kind === 'button',
      isModalSubmit: () => kind === 'form',
      isUserSelectMenu: () => kind === 'pick',
      values: [extra.target?.id],
      fields: { getTextInputValue: () => extra.value },
      reply: async (b: any) => void replies.push(b),
      deferReply: async () => null,
      editReply: async (b: any) => void replies.push(b),
      showModal: async (b: any) => void replies.push({ modal: b.toJSON() }),
    } as any);
    return replies[0];
  };
  const own = () => [...channels.values()].filter((c) => /'s channel$|^New/.test(c.name));
  return { guild, channels, members, lobby, addChannel, add, move, press, own, fail };
}
const allows = (channel: any, id: string, bit: bigint) => {
  const o = channel.access.find((x: any) => x.id === id);
  return o ? (o.allow & bit ? true : o.deny & bit ? false : null) : null;
};

beforeEach(async () => {
  db.docs = [];
  vi.resetModules();
  vi.useRealTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  voice = await import('../services/tempVoice.js');
  buttons = await import('../bot/plugins/tempVoice.js');
});

describe('a Temporary Channel', () => {
  it('is made for whoever joins the Creator Channel, and goes when everyone has left', async () => {
    const s = setup();
    const [sara, omar, bot] = [s.add('sara'), s.add('omar'), s.add('dj', 0n, true)];
    await s.move(sara, 'lobby');
    const [channel] = s.own();
    expect(channel).toMatchObject({ name: "sara's channel", userLimit: 5, parentId: 'cat' });
    expect(sara.voice.channelId).toBe(channel.id);
    expect(channel.sent[0].allowedMentions).toEqual({ users: ['sara'] });
    await s.move(omar, channel.id);
    await s.move(bot, channel.id);
    await s.move(sara, null);
    expect(s.own()).toHaveLength(1);
    await s.move(omar, null);
    expect(s.own()).toEqual([]);
    expect(db.docs).toEqual([]);
  });

  it('is made next to the Creator Channel when the category is full', async () => {
    const s = setup({ categoryId: 'cat' });
    s.fail.create = 1;
    await s.move(s.add('sara'), 'lobby');
    expect(s.own()[0].parentId).toBeNull();
  });

  it('leaves nothing behind when the member cannot be moved or left already', async () => {
    const s = setup();
    s.fail.move = true;
    await s.move(s.add('sara'), 'lobby');
    expect(s.own()).toEqual([]);
    expect(db.docs).toEqual([]);
    s.fail.move = false;
    const omar = s.add('omar');
    const create = s.guild.channels.create.getMockImplementation()!;
    s.guild.channels.create.mockImplementationOnce(async (o: any) => {
      omar.voice.channelId = null;
      return create(o);
    });
    await s.move(omar, 'lobby');
    expect(s.own()).toEqual([]);
    expect(db.docs).toEqual([]);
  });

  it('is one per member: going back to the Creator Channel leads to the same one', async () => {
    const s = setup();
    const [sara, omar] = [s.add('sara'), s.add('omar')];
    await s.move(sara, 'lobby');
    const [channel] = s.own();
    await s.move(omar, channel.id);
    await s.move(sara, 'lobby');
    expect(s.own()).toHaveLength(1);
    expect(sara.voice.channelId).toBe(channel.id);
  });

  it('cannot be made over and over by hopping in and out', async () => {
    const s = setup();
    const sara = s.add('sara');
    await s.move(sara, 'lobby');
    vi.useFakeTimers();
    await s.move(sara, null);
    void s.move(sara, 'lobby');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(s.guild.channels.create).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(s.guild.channels.create).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('is not made for bots, while the plugin is off, or past the limit of the server', async () => {
    const s = setup();
    await s.move(s.add('dj', 0n, true), 'lobby');
    db.docs = Array.from({ length: 50 }, (_, i) => ({ guildId: G, channelId: `x${i}`, ownerId: `o${i}` }));
    await s.move(s.add('sara'), 'lobby');
    db.docs = [];
    db.cfg.enabledPlugins.voice = false;
    await s.move(s.add('omar'), 'lobby');
    expect(s.own()).toEqual([]);
  });

  it('is still deleted when the plugin was turned off meanwhile, and tried again when Discord refuses', async () => {
    const s = setup();
    const sara = s.add('sara');
    await s.move(sara, 'lobby');
    db.cfg.enabledPlugins.voice = false;
    s.fail.remove = true;
    await s.move(sara, null);
    expect(db.docs).toHaveLength(1);
    s.fail.remove = false;
    await voice.reconcileTempVoice({ guilds: { cache: new Map([[G, s.guild]]) } } as any);
    expect(s.own()).toEqual([]);
    expect(db.docs).toEqual([]);
  });

  it('is cleaned up after a restart, and people who wait get theirs', async () => {
    const s = setup();
    const left = s.addChannel({ name: "ghost's channel", type: ChannelType.GuildVoice });
    db.docs = [
      { guildId: G, channelId: left.id, ownerId: 'ghost' },
      { guildId: G, channelId: 'deleted by hand', ownerId: 'x' },
    ];
    s.add('sara').voice.channelId = 'lobby';
    await voice.reconcileTempVoice({ guilds: { cache: new Map([[G, s.guild]]) } } as any);
    await vi.waitFor(() => expect(s.own().map((c) => c.name)).toEqual(["sara's channel"]));
    await vi.waitFor(() => expect(db.docs.map((d) => d.ownerId)).toEqual(['sara']));
  });

  it('is known to the logs, also before Discord has answered', async () => {
    const s = setup();
    let during = false;
    const create = s.guild.channels.create.getMockImplementation()!;
    s.guild.channels.create.mockImplementationOnce(async (o: any) => {
      during = voice.isTemporaryVoice({ id: 'new', name: o.name, type: o.type, guildId: G });
      return create(o);
    });
    await s.move(s.add('sara'), 'lobby');
    expect(during).toBe(true);
    expect(voice.isTemporaryVoice(s.own()[0])).toBe(true);
    expect(voice.isTemporaryVoice(s.lobby)).toBe(false);
  });
});

describe('the buttons', () => {
  const start = async () => {
    const s = setup();
    const sara = s.add('sara');
    await s.move(sara, 'lobby');
    const [channel] = s.own();
    const omar = s.add('omar');
    await s.move(omar, channel.id);
    return { ...s, sara, omar, channel };
  };

  it('are for the owner and moderators, not for others', async () => {
    const s = await start();
    for (const action of ['rename', 'limit', 'lock', 'hide', 'letin', 'kick', 'handover']) {
      expect((await s.press(s.omar, s.channel, action)).content).toBe('Only the owner of this channel can do that.');
    }
    expect((await s.press(s.omar, s.channel, 'x', { kind: 'form', value: 'Hi' })).content).toMatch(/Only the owner/);
    expect((await s.press(s.add('mod', P.BanMembers), s.channel, 'lock')).content).toMatch(/^Locked/);
    expect((await s.press(s.sara, s.lobby, 'lock')).content).toBe('This is not a temporary channel any more.');
  });

  it('lock and hide, let someone in, and open again', async () => {
    const s = await start();
    await s.press(s.sara, s.channel, 'lock');
    await s.press(s.sara, s.channel, 'hide');
    expect(allows(s.channel, G, P.Connect | P.ViewChannel)).toBe(false);
    expect(allows(s.channel, 'mod', P.Connect)).toBe(true);
    expect(
      s.channel.edits
        .at(-1)
        .components[0].toJSON()
        .components.map((b: any) => b.label)
    ).toContain('Unlock');
    await s.press(s.sara, s.channel, 'letin', { kind: 'pick', target: s.add('friend') });
    expect(allows(s.channel, 'friend', P.Connect)).toBe(true);
    await s.press(s.sara, s.channel, 'lock');
    await s.press(s.sara, s.channel, 'hide');
    expect(allows(s.channel, G, P.Connect)).toBeNull();
  });

  it('say so and change nothing when Discord refuses', async () => {
    const s = await start();
    s.fail.access = true;
    expect((await s.press(s.sara, s.channel, 'lock')).content).toMatch(/^Discord refused/);
    expect(db.docs[0].locked).toBe(false);
  });

  it('rename, but not with blocked words, and only as often as Discord allows', async () => {
    const s = await start();
    expect((await s.press(s.sara, s.channel, 'rename')).modal.custom_id).toBe('nb_vc_form:rename');
    const to = (value: string) => s.press(s.sara, s.channel, 'rename', { kind: 'form', value }).then((r) => r.content);
    expect(await to('so r.u.d.e')).toMatch(/not allowed/);
    expect(await to('   ')).toBe('Write a name.');
    expect(await to('New 1')).toBe('Renamed.');
    expect(await to('New 2')).toBe('Renamed.');
    expect(await to('New 3')).toMatch(/two new names in 10 minutes/);
    expect(s.channel.name).toBe('New 2');
  });

  it('set a limit', async () => {
    const s = await start();
    const to = (value: string) => s.press(s.sara, s.channel, 'limit', { kind: 'form', value }).then((r) => r.content);
    expect(await to('3')).toBe('Up to 3 people can join now.');
    expect(await to('0')).toBe('There is no limit now.');
    for (const bad of ['100', '-1', 'two', '1.5']) expect(await to(bad)).toMatch(/^Write a number/);
  });

  it('kick someone for good, but never moderators or the owner', async () => {
    const s = await start();
    const pick = (target: any) => s.press(s.sara, s.channel, 'kick', { kind: 'pick', target }).then((r) => r.content);
    expect(await pick(s.omar)).toMatch(/cannot come back/);
    expect(s.omar.voice.channelId).toBeNull();
    expect(allows(s.channel, 'omar', P.Connect)).toBe(false);
    expect(await pick(s.add('mod', P.BanMembers))).toBe('Moderators cannot be kicked.');
    expect(await pick(s.sara)).toBe('The owner cannot be kicked.');
    await s.press(s.sara, s.channel, 'letin', { kind: 'pick', target: s.omar });
    expect(allows(s.channel, 'omar', P.Connect)).toBe(true);
  });

  it('hand over to someone in the channel, and let others take over only when the owner has left', async () => {
    const s = await start();
    expect((await s.press(s.omar, s.channel, 'claim')).content).toMatch(/still here/);
    const away = s.add('away');
    expect((await s.press(s.sara, s.channel, 'handover', { kind: 'pick', target: away })).content).toMatch(
      /Pick someone/
    );
    await s.press(s.sara, s.channel, 'handover', { kind: 'pick', target: s.omar });
    expect(db.docs[0].ownerId).toBe('omar');
    expect((await s.press(s.sara, s.channel, 'lock')).content).toMatch(/Only the owner/);
    await s.move(s.omar, null);
    expect((await s.press(away, s.channel, 'claim')).content).toBe('Join the channel first.');
    expect((await s.press(s.sara, s.channel, 'claim')).content).toMatch(/belongs to <@sara>/);
  });
});
