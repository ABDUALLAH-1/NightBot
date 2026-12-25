/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import { ChannelType, Collection, PermissionsBitField } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rows: {} as Record<string, any[]>, cfg: {} as any, commands: [] as any[] }));
const model = vi.hoisted(() => (name: string) => {
  const list = () => (db.rows[name] ??= []);
  const match = (d: any, f: any) =>
    Object.entries(f).every(([k, v]: [string, any]) => (v?.$nin ? !v.$nin.includes(d[k]) : d[k] === v));
  return {
    find: (f: any) => ({ lean: async () => list().filter((d) => match(d, f)) }),
    findOne: (f: any) => ({ lean: async () => list().find((d) => match(d, f)) ?? null }),
    updateOne: async (f: any, u: any, o?: any) => {
      let doc = list().find((d) => match(d, f));
      if (!doc && o?.upsert) list().push((doc = { ...f }));
      if (doc) Object.assign(doc, u.$set);
    },
    deleteOne: async (f: any) => void (db.rows[name] = list().filter((d) => !match(d, f))),
    deleteMany: async (f: any) => void (db.rows[name] = list().filter((d) => !match(d, f))),
  };
});
vi.mock('../db/models/Tools.js', () => ({
  AfkModel: model('afk'),
  HighlightModel: model('highlight'),
  AutoPurgeModel: model('purge'),
}));
vi.mock('../db/models/Automation.js', () => ({
  CustomCommandModel: { find: () => ({ lean: async () => db.commands }) },
}));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => db.cfg }));

const HOUR = 3_600_000;
const T0 = Date.parse('2026-12-25T12:00:00Z');
let afk: typeof import('../services/tools/afk.js');
let marks: typeof import('../services/tools/highlights.js');
let purge: typeof import('../services/tools/autoPurge.js');
let slash: typeof import('../services/tools/slashCustom.js');
const en = { core: { language: 'en' } };

beforeEach(async () => {
  db.rows = {};
  db.commands = [];
  vi.resetModules();
  afk = await import('../services/tools/afk.js');
  marks = await import('../services/tools/highlights.js');
  purge = await import('../services/tools/autoPurge.js');
  slash = await import('../services/tools/slashCustom.js');
});

const message = (author: string, content: string, mentions: string[] = []) => {
  const replies: any[] = [];
  return {
    replies,
    guild: { id: 'g' },
    channel: { id: 'c' },
    author: { id: author },
    content,
    mentions: { users: new Collection(mentions.map((id) => [id, { id, displayName: id }])) },
    reply: async (body: any) => (replies.push(body), { delete: async () => null }),
  } as any;
};

describe('AFK', () => {
  it('tells who mentions someone away, once a minute, and ends when they write', async () => {
    await afk.setAfk('g', 'sara', 'lunch @everyone', new Date(T0));
    const first = message('omar', 'hi', ['sara']);
    await afk.handleAfkMessage(first, en, T0);
    expect(first.replies[0].content).toContain('**sara** is AFK');
    expect(first.replies[0].allowedMentions).toEqual({ parse: [], repliedUser: false });
    const again = message('omar', 'hi', ['sara']);
    await afk.handleAfkMessage(again, en, T0 + 1000);
    expect(again.replies).toEqual([]);
    const back = message('sara', 'back');
    await afk.handleAfkMessage(back, en, T0 + 2000);
    expect(back.replies[0].content).toContain('Welcome back');
    expect(db.rows.afk).toEqual([]);
  });
});

describe('highlights', () => {
  it('match whole words only, also in Arabic', () => {
    expect(marks.saysWord('A Giveaway, now!', 'giveaway')).toBe(true);
    expect(marks.saysWord('giveaways', 'giveaway')).toBe(false);
    expect(marks.saysWord('فيه سَحْب اليوم', 'سحب')).toBe(true);
    expect(marks.saysWord('a.b', 'a+b')).toBe(false);
  });

  const setup = (canSee = true, type = ChannelType.GuildText) => {
    const dms: any[] = [];
    const member = { send: async (b: any) => void dms.push(b) };
    const say = (author: string, content: string) => {
      const m = message(author, content);
      m.guild = { id: 'g', name: 'Town', members: { fetch: async () => member } };
      m.channel = {
        id: 'c',
        type,
        isDMBased: () => false,
        permissionsFor: () => new PermissionsBitField(canSee ? ['ViewChannel', 'ReadMessageHistory'] : []),
      };
      m.url = 'https://discord.com/x';
      return m;
    };
    return { dms, say };
  };

  it('are sent by DM, not too often, and never while the person is talking there', async () => {
    const s = setup();
    await marks.saveWords('g', 'sara', ['night']);
    await marks.handleHighlights(s.say('omar', 'good night'), en, T0);
    await marks.handleHighlights(s.say('omar', 'night again'), en, T0 + 60_000);
    expect(s.dms).toHaveLength(1);
    expect(s.dms[0].allowedMentions).toEqual({ parse: [] });
    await marks.handleHighlights(s.say('sara', 'hi'), en, T0 + HOUR);
    await marks.handleHighlights(s.say('omar', 'night'), en, T0 + HOUR + 1000);
    expect(s.dms).toHaveLength(1);
  });

  it('never leave channels the person cannot see, or private threads', async () => {
    await marks.saveWords('g', 'sara', ['night']);
    for (const s of [setup(false), setup(true, ChannelType.PrivateThread)]) {
      await marks.handleHighlights(s.say('omar', 'night'), en, T0);
      expect(s.dms).toEqual([]);
    }
  });
});

describe('auto-purge', () => {
  it('waits a full period before the first time, keeps pinned and old messages, and remembers the run', async () => {
    const deleted: string[][] = [];
    const messages = new Collection(
      [
        { id: 'new', createdTimestamp: T0 + 5 * HOUR, pinned: false },
        { id: 'pin', createdTimestamp: T0 + 5 * HOUR, pinned: true },
        { id: 'old', createdTimestamp: T0 - 20 * 24 * HOUR, pinned: false },
      ].map((m) => [m.id, m])
    );
    const channel = {
      isTextBased: () => true,
      isDMBased: () => false,
      permissionsFor: () => new PermissionsBitField(['ViewChannel', 'ReadMessageHistory', 'ManageMessages']),
      messages: { fetch: async () => messages },
      bulkDelete: async (list: any[]) => void deleted.push(list.map((m) => m.id)),
    };
    const guild = { id: 'g', available: true, members: { me: {} }, channels: { fetch: async () => channel } };
    const client = { guilds: { cache: new Map([['g', guild]]) } } as any;
    db.cfg = {
      enabledPlugins: { moderation: true },
      moderation: { autoPurge: [{ id: 'a', channelId: 'c', everyHours: 6 }] },
    };
    await purge.runAutoPurge(client, T0);
    await purge.runAutoPurge(client, T0 + 5 * HOUR);
    expect(deleted).toEqual([]);
    await purge.runAutoPurge(client, T0 + 6 * HOUR);
    await purge.runAutoPurge(client, T0 + 7 * HOUR);
    expect(deleted).toEqual([['new']]);
    db.cfg.moderation.autoPurge = [];
    await purge.runAutoPurge(client, T0 + 8 * HOUR);
    expect(db.rows.purge).toEqual([]);
  });
});

describe('slash custom commands', () => {
  it('never take the name of a built-in command, and have a limit', () => {
    expect(slash.slashNameProblem('ban')).toContain('already');
    expect(slash.slashNameProblem('Rules')).toContain('small letters');
    expect(slash.slashNameProblem('قوانين')).toBeNull();
    const many = Array.from({ length: 70 }, (_, i) => ({ name: `c${i}` }));
    expect(slash.slashBody([...many, { name: 'ban' }])).toHaveLength(50);
  });

  it('are given to Discord only when something changed, and tried again after a failure', async () => {
    const set = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(null);
    const guild = { id: 'g', commands: { set, fetch: async () => new Collection() } } as any;
    db.cfg = { enabledPlugins: { 'custom-commands': true } };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await slash.syncSlashCommands(guild);
    expect(set).not.toHaveBeenCalled();
    db.commands = [{ name: 'rules' }];
    await slash.syncSlashCommands(guild);
    await slash.syncSlashCommands(guild);
    await slash.syncSlashCommands(guild);
    expect(set).toHaveBeenCalledTimes(2);
  });
});
