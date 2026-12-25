/* eslint-disable @typescript-eslint/no-explicit-any -- a small in-memory Discord server and database */
import { ChannelType, PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ tickets: [] as any[], number: 0, cfg: null as any, updates: [] as any[] }));

const matches = (doc: any, filter: any): boolean =>
  Object.entries(filter).every(([key, want]: [string, any]) => {
    const value = doc[key];
    if (want && typeof want === 'object' && !(want instanceof Date)) {
      if ('$gt' in want) return value > want.$gt;
      if ('$in' in want) return want.$in.includes(value);
    }
    return value === want;
  });
const query = (value: any) => ({ lean: async () => structuredClone(value), select: () => query(value) });

vi.mock('../db/models/Tickets.js', () => ({
  TicketModel: {
    create: async (doc: any) => {
      const same = { guildId: doc.guildId, openerId: doc.openerId, typeId: doc.typeId, active: true };
      if (db.tickets.some((t) => matches(t, same))) throw Object.assign(new Error('duplicate'), { code: 11000 });
      const full = {
        _id: `t${db.tickets.length + 1}`,
        channelId: null,
        messageId: null,
        active: true,
        closingAt: null,
        claimedBy: null,
        createdAt: new Date(),
        ...doc,
      };
      db.tickets.push(full);
      return full;
    },
    findOne: (f: any) => query(db.tickets.find((t) => matches(t, f)) ?? null),
    find: (f: any) => query(db.tickets.filter((t) => matches(t, f))),
    countDocuments: async (f: any) => db.tickets.filter((t) => matches(t, f)).length,
    updateOne: async (f: any, u: any) => {
      const doc = db.tickets.find((t) => matches(t, f));
      if (doc) Object.assign(doc, u.$set);
    },
    findOneAndUpdate: (f: any, u: any) => {
      const doc = db.tickets.find((t) => matches(t, f));
      if (doc) Object.assign(doc, u.$set);
      return query(doc ?? null);
    },
    deleteOne: async (f: any) => void (db.tickets = db.tickets.filter((t) => !matches(t, f))),
  },
}));
vi.mock('../db/models/GuildConfig.js', () => ({ allocateTicketNumber: async () => ++db.number }));
vi.mock('../services/guildConfigCache.js', () => ({
  getGuildConfig: async () => db.cfg,
  updateGuildConfig: async (_id: string, u: any) => {
    db.updates.push(u.$set);
    for (const [key, value] of Object.entries(u.$set)) {
      const [section, id] = key.split('.');
      db.cfg[section!][id!] = value;
    }
  },
}));

import { executeTicketCommand } from '../bot/commands/tickets.js';
import { handleTicketInteraction, postTicketPanel } from '../bot/plugins/tickets.js';
import {
  closeTicket,
  endTicketOfChannel,
  noteOpenerLeft,
  openTicket,
  openTicketChannelIds,
  reconcileTickets,
  ticketChannelName,
} from '../services/ticketService.js';

const GUILD = '100000000000000000';
const OWNER = '200000000000000000';
const SARA = '200000000000000001';
const STAFF = '200000000000000002';
const OTHER = '200000000000000003';
const BOT = '888888888888888888';
const STAFF_ROLE = '300000000000000001';
const MOD_ROLE = '300000000000000002';
const BLOCKED = '300000000000000003';
const CATEGORY = '400000000000000001';
const LOG = '400000000000000002';

const type = (over: any = {}) => ({
  id: 'support',
  name: 'Support',
  style: 'blurple',
  staffRoles: [STAFF_ROLE],
  pingStaff: true,
  openingText: 'Hello {user}, welcome to {server.name}.',
  questions: [],
  ...over,
});

function setup(over: any = {}, types: any[] = [type()]) {
  db.cfg = {
    core: { language: 'en' },
    enabledPlugins: { tickets: true },
    moderation: { moderatorRoles: [] },
    tickets: {
      types,
      panels: [],
      transcriptChannelId: LOG,
      sendTranscriptToMember: true,
      membersCanClose: true,
      blockedRoles: [BLOCKED],
      ...over,
    },
    ticketPanelPosts: {},
  };
  const dms: any[] = [];
  const channels = new Map<string, any>();
  const roles = new Map<string, any>();
  const members = new Map<string, any>();
  let nextId = 500000000000000000n;
  const newId = () => String(++nextId);

  const addChannel = (o: any) => {
    const history: any[] = [];
    const c: any = {
      id: newId(),
      type: ChannelType.GuildText,
      guild,
      sent: [] as any[],
      edits: [] as any[],
      deleted: false,
      isTextBased: () => c.type === ChannelType.GuildText,
      isDMBased: () => false,
      send: vi.fn(async (body: any) => {
        const m = {
          id: newId(),
          url: `https://discord.com/x/${c.id}`,
          ...(typeof body === 'string' ? { content: body } : body),
        };
        c.sent.push(m);
        history.push({
          id: m.id,
          author: { id: BOT, username: 'NightBot', bot: true },
          member: null,
          createdTimestamp: Date.now(),
          editedTimestamp: null,
          content: m.content ?? '',
          embeds: [],
          attachments: new Map(),
          stickers: new Map(),
          components: [],
        });
        return m;
      }),
      write: (author: string, content: string) =>
        history.push({
          id: newId(),
          author: { id: author, username: author === SARA ? 'sara' : 'x', bot: false },
          member: null,
          createdTimestamp: Date.now(),
          editedTimestamp: null,
          content,
          embeds: [],
          attachments: new Map(),
          stickers: new Map(),
          components: [],
        }),
      messages: {
        fetch: async () => new Map([...history].reverse().map((m) => [m.id, m])),
        edit: vi.fn(async (id: string, body: any) => {
          if (!c.sent.some((m: any) => m.id === id)) throw new Error('Unknown Message');
          c.edits.push({ id, ...body });
          return { id };
        }),
        delete: vi.fn(async (id: string) => void (c.sent = c.sent.filter((m: any) => m.id !== id))),
      },
      delete: vi.fn(async () => {
        c.deleted = true;
        channels.delete(c.id);
      }),
      ...o,
      permissionOverwrites: { edit: vi.fn(async () => null), delete: vi.fn(async () => null) },
    };
    channels.set(c.id, c);
    return c;
  };
  const addRole = (id: string, name: string, bits = 0n, managed = false) =>
    roles.set(id, { id, name, managed, permissions: new PermissionsBitField(bits) });
  const addMember = (id: string, username: string, roleIds: string[] = []) => {
    const m: any = {
      id,
      guild,
      displayName: username,
      nickname: null,
      user: { id, username, globalName: null },
      roles: { cache: new Map(roleIds.map((r) => [r, roles.get(r)])) },
      permissions: { has: (bit: bigint) => roleIds.some((r) => roles.get(r)?.permissions.has(bit)) },
    };
    members.set(id, m);
    return m;
  };

  const guild: any = {
    id: GUILD,
    name: 'Night Town',
    memberCount: 5,
    ownerId: OWNER,
    available: true,
    client: {
      user: { id: BOT },
      users: { fetch: async (id: string) => ({ send: async (body: any) => void dms.push({ to: id, ...body }) }) },
    },
    roles: { cache: roles },
    channels: {
      cache: channels,
      fetch: async (id: string) => channels.get(id) ?? Promise.reject(new Error('Unknown Channel')),
      create: vi.fn(async (o: any) => addChannel(o)),
    },
    members: {
      me: { permissions: new PermissionsBitField(P.Administrator) },
      cache: members,
      fetch: async (id: string) => members.get(id) ?? Promise.reject(new Error('Unknown Member')),
    },
  };
  addRole(GUILD, '@everyone');
  addRole(STAFF_ROLE, 'Helper');
  addRole(MOD_ROLE, 'Mod', P.BanMembers);
  addRole(BLOCKED, 'Blocked');
  addChannel({ id: CATEGORY, type: ChannelType.GuildCategory, name: 'Tickets' });
  const log = addChannel({ id: LOG, name: 'transcripts' });
  const sara = addMember(SARA, 'sara');
  const staff = addMember(STAFF, 'helper', [STAFF_ROLE]);
  const other = addMember(OTHER, 'other');
  addMember(OWNER, 'owner');

  const interact = (kind: 'button' | 'form', customId: string, userId: string, extra: any = {}) => {
    const replies: any[] = [];
    const modals: any[] = [];
    const i: any = {
      guild,
      customId,
      user: { id: userId },
      isButton: () => kind === 'button',
      isModalSubmit: () => kind === 'form',
      reply: async (body: any) => void replies.push(body),
      deferReply: async () => null,
      editReply: async (body: any) => void replies.push({ content: body }),
      showModal: async (modal: any) => void modals.push(modal.toJSON()),
      fields: { getTextInputValue: () => '' },
      ...extra,
    };
    return handleTicketInteraction(i).then(() => ({ text: replies.map((r) => r.content).join('|'), replies, modals }));
  };
  const open = (userId = SARA, typeId = 'support') => interact('button', `nb_tk_open:${typeId}`, userId);
  const command = async (channel: any, member: any, text: string) => {
    const replies: string[] = [];
    await executeTicketCommand({
      commandName: 'ticket',
      guild,
      member,
      channelId: channel.id,
      config: db.cfg,
      args: text.split(' ').filter(Boolean),
      reply: async (r: any) => void replies.push(typeof r === 'string' ? r : r.content),
    } as any);
    return replies.join('|');
  };
  const ticketChannel = () => channels.get(db.tickets.at(-1)?.channelId);
  return {
    guild,
    log,
    sara,
    staff,
    other,
    dms,
    channels,
    addChannel,
    addMember,
    interact,
    open,
    command,
    ticketChannel,
  };
}

beforeEach(() => {
  db.tickets = [];
  db.number = 0;
  db.updates = [];
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('opening a Ticket', () => {
  it('makes a channel only the member, the staff, and NightBot can see', async () => {
    const s = setup({}, [type({ categoryId: CATEGORY })]);
    const { text } = await s.open();
    const channel = s.ticketChannel();
    expect(text).toBe(`Your ticket is ready: <#${channel.id}>`);
    expect(channel).toMatchObject({ name: 'support-1', parent: CATEGORY });
    const [options] = s.guild.channels.create.mock.calls[0];
    const seen = options.permissionOverwrites
      .filter((o: any) => o.allow?.includes(P.ViewChannel))
      .map((o: any) => o.id);
    expect(seen).toEqual([BOT, SARA, STAFF_ROLE]);
    expect(options.permissionOverwrites[0]).toMatchObject({ id: GUILD, deny: [P.ViewChannel] });
  });

  it('greets the member, pings the staff once, and has the buttons', async () => {
    const s = setup();
    await s.open();
    const [first] = s.ticketChannel().sent;
    expect(first.content).toBe(`<@${SARA}> <@&${STAFF_ROLE}>`);
    expect(first.allowedMentions).toEqual({ users: [SARA], roles: [STAFF_ROLE] });
    expect(first.embeds[0].toJSON().description).toBe(`Hello <@${SARA}>, welcome to Night Town.`);
    expect(first.components[0].toJSON().components.map((b: any) => b.label)).toEqual(['Claim', 'Close the ticket']);
    expect(db.tickets[0]).toMatchObject({ messageId: first.id, openerName: 'sara', typeName: 'Support' });
  });

  it('lets the moderators in when no staff role is set, without pinging them', async () => {
    const s = setup({}, [type({ staffRoles: [] })]);
    await s.open();
    const [options] = s.guild.channels.create.mock.calls[0];
    expect(options.permissionOverwrites.map((o: any) => o.id)).toEqual([GUILD, BOT, SARA, MOD_ROLE]);
    expect(s.ticketChannel().sent[0].content).toBe(`<@${SARA}>`);
  });

  it('allows one open Ticket per type, also when the button is pressed twice at once', async () => {
    const s = setup({}, [type(), type({ id: 'other', name: 'Other' })]);
    const texts = (await Promise.all([s.open(), s.open()])).map((r) => r.text).sort();
    expect(texts[0]).toMatch(/being opened|already have/);
    expect(texts[1]).toMatch(/ready/);
    expect(s.guild.channels.create).toHaveBeenCalledTimes(1);
    expect((await s.open()).text).toBe(`You already have an open ticket: <#${db.tickets[0].channelId}>`);
    expect((await s.open(SARA, 'other')).text).toMatch(/ready/);
  });

  it('asks the questions first and shows the answers', async () => {
    const questions = [{ id: 'q1', type: 'short', label: 'Your order?', required: true }];
    const s = setup({}, [type({ questions })]);
    const { modals, text } = await s.open();
    expect(text).toBe('');
    expect(modals[0]).toMatchObject({ custom_id: 'nb_tk_form:support', title: 'Support' });
    expect(db.tickets).toEqual([]);
    await s.interact('form', 'nb_tk_form:support', SARA, { fields: { getTextInputValue: () => '@everyone #55' } });
    const [first] = s.ticketChannel().sent;
    expect(first.embeds[1].toJSON().description).toBe('**Your order?**\n@everyone #55');
    expect(first.content).not.toContain('everyone');
  });

  it('posts very long answers one by one, so Discord does not refuse the message', async () => {
    const questions = [1, 2, 3, 4, 5].map((n) => ({ id: `q${n}`, type: 'paragraph', label: `Q${n}`, required: true }));
    const s = setup({}, [type({ questions })]);
    await s.interact('form', 'nb_tk_form:support', SARA, { fields: { getTextInputValue: () => 'x'.repeat(2000) } });
    expect(s.ticketChannel().sent).toHaveLength(6);
    for (const m of s.ticketChannel().sent) {
      const size = m.embeds.reduce((sum: number, e: any) => sum + JSON.stringify(e.toJSON()).length, 0);
      expect(size).toBeLessThan(6000);
    }
  });

  it('says so when staff changed the questions meanwhile', async () => {
    const s = setup({}, [type({ questions: [{ id: 'new', type: 'short', label: 'New', required: true }] })]);
    const fields = {
      getTextInputValue: () => {
        throw new Error('no such field');
      },
    };
    const { text } = await s.interact('form', 'nb_tk_form:support', SARA, { fields });
    expect(text).toBe('The questions have changed. Please press the button again.');
    expect(db.tickets).toEqual([]);
  });

  it('refuses blocked roles, an off plugin, deleted types, and too many Tickets', async () => {
    const s = setup();
    s.addMember('200000000000000009', 'bad', [BLOCKED]);
    expect((await s.open('200000000000000009')).text).toBe('You cannot open tickets in this server.');
    expect((await s.open(SARA, 'gone')).text).toBe('This kind of ticket does not exist any more.');
    db.cfg.enabledPlugins.tickets = false;
    expect((await s.open()).text).toBe('Tickets are off in this server.');
    db.cfg.enabledPlugins.tickets = true;
    const old = (over: any) => ({
      guildId: GUILD,
      openerId: SARA,
      typeId: 'x',
      active: false,
      createdAt: new Date(),
      ...over,
    });
    db.tickets = Array.from({ length: 5 }, () => old({}));
    expect((await s.open()).text).toMatch(/several tickets in the last hour/);
    db.tickets = Array.from({ length: 100 }, (_, i) => old({ openerId: `o${i}`, active: true }));
    expect((await s.open()).text).toMatch(/too many open tickets/);
    expect(s.guild.channels.create).not.toHaveBeenCalled();
  });

  it('goes outside a full category instead of failing', async () => {
    const s = setup({}, [type({ categoryId: CATEGORY })]);
    s.guild.channels.create.mockImplementationOnce(async () => Promise.reject(new Error('Maximum number of channels')));
    expect((await s.open()).text).toMatch(/ready/);
    expect(s.guild.channels.create.mock.calls[1][0].parent).toBeNull();
  });

  it('leaves nothing behind when Discord refuses, so the member can try again', async () => {
    const s = setup();
    s.guild.channels.create.mockImplementationOnce(async () => Promise.reject(new Error('Missing Permissions')));
    expect((await s.open()).text).toMatch(/could not make the ticket/);
    expect(db.tickets).toEqual([]);
    s.guild.channels.create.mockImplementationOnce(async (o: any) => {
      const c = s.addChannel(o);
      c.send = async () => Promise.reject(new Error('Missing Access'));
      return c;
    });
    const before = s.channels.size;
    expect((await s.open()).text).toMatch(/could not make the ticket/);
    expect(s.channels.size).toBe(before);
    expect((await s.open()).text).toMatch(/ready/);
  });

  it('names channels in any language', () => {
    expect(ticketChannelName('Buy a Role!', 12)).toBe('buy-a-role-12');
    expect(ticketChannelName('الدعم الفني', 3)).toBe('الدعم-الفني-3');
    expect(ticketChannelName('🎫', 4)).toBe('ticket-4');
  });
});

describe('claiming', () => {
  it('is for staff, shows on the button, and can be undone', async () => {
    const s = setup();
    await s.open();
    const channel = s.ticketChannel();
    const press = (userId: string) => s.interact('button', 'nb_tk_claim', userId, { channel });
    expect((await press(SARA)).text).toBe('Only staff can claim a ticket.');
    expect((await press(STAFF)).text).toBe(`<@${STAFF}> now handles this ticket.`);
    expect(channel.edits.at(-1).components[0].toJSON().components[0].label).toBe('Handled by helper');
    s.addMember('200000000000000008', 'second', [STAFF_ROLE]);
    expect((await press('200000000000000008')).text).toBe(`<@${STAFF}> already handles this ticket.`);
    expect((await press(OWNER)).text).toBe(`<@${OWNER}> now handles this ticket.`);
    expect((await press(OWNER)).text).toMatch(/no longer handles/);
    expect(db.tickets[0].claimedBy).toBeNull();
  });
});

describe('closing', () => {
  const close = (s: ReturnType<typeof setup>, userId: string, channel: any, reason = '') =>
    s.interact('form', 'nb_tk_close_form', userId, { channel, fields: { getTextInputValue: () => reason } });

  it('asks for a reason, saves the conversation for staff and member, then deletes the channel', async () => {
    const s = setup();
    await s.open();
    const channel = s.ticketChannel();
    channel.write(SARA, 'my secret problem');
    expect((await s.interact('button', 'nb_tk_close', SARA, { channel })).modals).toHaveLength(1);
    expect(channel.deleted).toBe(false);
    await close(s, STAFF, channel, 'solved');
    const [record] = s.log.sent;
    expect(record.files[0].name).toBe('ticket-1.html');
    expect(record.files[0].attachment.toString()).toContain('my secret problem');
    expect(record.embeds[0].toJSON().description).toContain('**Reason:** solved');
    expect(s.dms[0]).toMatchObject({ to: SARA });
    expect(s.dms[0].content).toContain('solved');
    expect(channel.deleted).toBe(true);
    expect(db.tickets[0]).toMatchObject({ active: false, closedBy: STAFF, closeReason: 'solved', messageCount: 2 });
    expect(JSON.stringify(db.tickets)).not.toContain('secret');
  });

  it('never deletes the channel when the conversation could not be saved', async () => {
    const s = setup();
    await s.open();
    const channel = s.ticketChannel();
    s.log.send = async () => Promise.reject(new Error('Missing Access'));
    expect((await close(s, STAFF, channel)).text).toMatch(/could not save the conversation/);
    s.channels.delete(LOG);
    expect((await close(s, STAFF, channel)).text).toMatch(/could not save the conversation/);
    expect(channel.deleted).toBe(false);
    expect(db.tickets[0]).toMatchObject({ active: true, closingAt: null });
    s.channels.set(LOG, s.addChannel({ id: LOG }));
    await close(s, STAFF, channel);
    expect(channel.deleted).toBe(true);
  });

  it('closes even when the member does not accept DMs', async () => {
    const s = setup();
    s.guild.client.users.fetch = async () => ({ send: async () => Promise.reject(new Error('Cannot send')) });
    await s.open();
    const channel = s.ticketChannel();
    await close(s, STAFF, channel);
    expect(channel.deleted).toBe(true);
  });

  it('happens once, with one Transcript, when two people close at the same time', async () => {
    const s = setup();
    await s.open();
    const channel = s.ticketChannel();
    const texts = await Promise.all([close(s, STAFF, channel), close(s, SARA, channel)]);
    expect(s.log.sent).toHaveLength(1);
    expect(texts.map((t) => t.text).join('')).toBe('This ticket is already being closed.');
  });

  it('is not for strangers, and only for the member when staff allow it', async () => {
    const s = setup({ membersCanClose: false });
    await s.open();
    const channel = s.ticketChannel();
    for (const who of [SARA, OTHER]) {
      expect((await s.interact('button', 'nb_tk_close', who, { channel })).text).toBe(
        'Only staff can close this ticket.'
      );
      expect((await close(s, who, channel)).text).toBe('Only staff can close this ticket.');
    }
    expect(channel.deleted).toBe(false);
  });

  it('works while the plugin is off, so open Tickets can be finished', async () => {
    const s = setup();
    await s.open();
    const channel = s.ticketChannel();
    db.cfg.enabledPlugins.tickets = false;
    await close(s, STAFF, channel);
    expect(channel.deleted).toBe(true);
  });

  it('says so when the channel cannot be deleted', async () => {
    const s = setup({ transcriptChannelId: undefined, sendTranscriptToMember: false });
    await s.open();
    const channel = s.ticketChannel();
    channel.delete = async () => Promise.reject(new Error('Missing Permissions'));
    expect((await close(s, STAFF, channel)).text).toMatch(/Please delete it yourself/);
    expect(s.dms).toEqual([]);
  });
});

describe('/ticket', () => {
  it('adds and removes people, for staff only', async () => {
    const s = setup();
    await s.open();
    const channel = s.ticketChannel();
    expect(await s.command(channel, s.sara, `add ${OTHER}`)).toBe('Only the staff of this ticket can do that.');
    expect(channel.permissionOverwrites.edit).not.toHaveBeenCalled();
    expect(await s.command(channel, s.staff, `add <@${OTHER}>`)).toBe(`<@${OTHER}> can now see this ticket.`);
    const [who, bits] = channel.permissionOverwrites.edit.mock.calls[0];
    expect(who).toBe(OTHER);
    expect(bits).toEqual({
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true,
      AttachFiles: true,
      EmbedLinks: true,
    });
    expect(await s.command(channel, s.staff, `remove ${OTHER}`)).toBe(`<@${OTHER}> can no longer see this ticket.`);
    expect(await s.command(channel, s.staff, `remove ${SARA}`)).toBe('This is their ticket. Close it instead.');
    expect(await s.command(channel, s.staff, `remove ${STAFF}`)).toMatch(/They are staff here/);
    expect(await s.command(channel, s.staff, 'add 299999999999999999')).toMatch(/^Usage/);
  });

  it('claims and closes, and only works inside a Ticket', async () => {
    const s = setup();
    await s.open();
    const channel = s.ticketChannel();
    expect(await s.command(s.log, s.staff, 'close')).toBe('Use this command inside a ticket.');
    expect(await s.command(channel, s.staff, '')).toMatch(/^Usage/);
    expect(await s.command(channel, s.staff, 'claim')).toBe(`<@${STAFF}> now handles this ticket.`);
    expect(await s.command(channel, s.other, 'close')).toBe('Only staff can close this ticket.');
    expect(await s.command(channel, s.sara, 'close all good now')).toBe('');
    expect(channel.deleted).toBe(true);
    expect(db.tickets[0].closeReason).toBe('all good now');
  });
});

describe('Tickets that end in another way', () => {
  it('a channel deleted by hand frees the member', async () => {
    const s = setup();
    await s.open();
    const { id } = s.ticketChannel();
    await endTicketOfChannel(GUILD, id, db.cfg);
    expect(db.tickets[0]).toMatchObject({ active: false, closeReason: 'The channel was deleted' });
    s.channels.delete(id);
    expect((await s.open()).text).toMatch(/ready/);
  });

  it('works the same when NightBot was offline, and after a crash while closing or opening', async () => {
    const s = setup({}, [type(), type({ id: 'b' }), type({ id: 'c' })]);
    await s.open();
    await s.open(SARA, 'b');
    s.channels.delete(db.tickets[0].channelId);
    db.tickets[1].closingAt = new Date();
    db.tickets.push({ ...db.tickets[1], _id: 'half', typeId: 'c', channelId: null });
    const guilds: any = new Map([[GUILD, s.guild]]);
    guilds.filter = () => guilds;
    await reconcileTickets({ guilds: { cache: guilds } } as any, async () => db.cfg);
    expect(db.tickets.map((t) => [t.active, t.closingAt])).toEqual([
      [false, null],
      [true, null],
      [false, null],
    ]);
  });

  it('tells staff when the member leaves', async () => {
    const s = setup();
    await s.open();
    await noteOpenerLeft(s.guild, SARA, 'sara', db.cfg);
    expect(s.ticketChannel().sent.at(-1).content).toContain('**sara** left the server');
  });

  it('is known to Server Backup while it is open', async () => {
    const s = setup();
    await s.open();
    const channel = s.ticketChannel();
    expect([...(await openTicketChannelIds(GUILD))]).toEqual([channel.id]);
    await closeTicket({ cfg: db.cfg, ticket: db.tickets[0], channel, closer: s.staff, reason: '' });
    expect((await openTicketChannelIds(GUILD)).size).toBe(0);
  });

  it('can be opened directly too, with the same rules', async () => {
    const s = setup();
    const t = db.cfg.tickets.types[0];
    expect(await openTicket({ member: s.sara, cfg: db.cfg, type: t })).toHaveProperty('channelId');
    expect(await openTicket({ member: s.sara, cfg: db.cfg, type: t })).toMatchObject({ error: 'already' });
  });
});

describe('ticket panels', () => {
  const panel = (over: any = {}) => ({
    id: 'main',
    typeIds: ['support', 'gone', 'other'],
    message: { mode: 'embed', embed: { title: 'Need help?' }, allowMentions: false },
    ...over,
  });

  it('have a button for each type that exists, and are updated in place', async () => {
    const s = setup({}, [type({ emoji: '🎫' }), type({ id: 'other', name: 'Other', style: 'red' })]);
    const channel = s.addChannel({ name: 'help' });
    expect(await postTicketPanel(s.guild, channel, db.cfg, panel())).toBe('posted');
    const buttons = channel.sent[0].components[0].toJSON().components;
    expect(buttons.map((b: any) => b.custom_id)).toEqual(['nb_tk_open:support', 'nb_tk_open:other']);
    expect(await postTicketPanel(s.guild, channel, db.cfg, panel())).toBe('updated');
    expect(channel.sent).toHaveLength(1);
  });

  it('move to another channel without leaving the old one behind', async () => {
    const s = setup();
    const a = s.addChannel({ name: 'a' });
    const b = s.addChannel({ name: 'b' });
    await postTicketPanel(s.guild, a, db.cfg, panel());
    expect(await postTicketPanel(s.guild, b, db.cfg, panel())).toBe('posted');
    expect(a.sent).toEqual([]);
    expect(b.sent).toHaveLength(1);
  });

  it('are not posted without any type', async () => {
    const s = setup();
    const channel = s.addChannel({ name: 'help' });
    expect(await postTicketPanel(s.guild, channel, db.cfg, panel({ typeIds: ['gone'] }))).toBe('no_types');
    expect(channel.sent).toEqual([]);
  });
});
