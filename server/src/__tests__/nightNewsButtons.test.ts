/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord objects and the database */
import { MessageFlags, PermissionsBitField } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryModel } from './memoryModel.js';

const db = vi.hoisted(() => ({ subs: [] as any[], rows: [] as any[], cfg: null as any, panel: null as any }));
vi.mock('../db/models/NightNews.js', () => ({
  SubscriberModel: memoryModel(db.subs, () => ({ dmChannelId: null }), ['guildId', 'userId']),
  DeliveryModel: memoryModel(db.rows, () => ({ state: 'waiting' })),
}));
vi.mock('../db/models/Automation.js', () => ({
  ReactionRolePanelModel: { findOne: () => ({ lean: async () => db.panel }) },
}));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => db.cfg }));
vi.mock('../services/quarantineService.js', () => ({ isQuarantined: async () => false }));

const { announceNightNews, handleNightNewsButton, handleNightNewsMenu, inviteMessage } =
  await import('../bot/plugins/nightNews.js');
const { executeNightNewsCommand } = await import('../bot/commands/nightNews.js');
const { handleReactionRoleButton, handleReactionRoleMenu, handleReactionRoleReaction } =
  await import('../bot/plugins/reactionRoles.js');

const G = '100000000000000000';
const NEWS = '300000000000000001';
const EVENTS = '300000000000000002';
const OTHER = '300000000000000003';
const json = (v: any) => JSON.parse(JSON.stringify(v ?? null));

let guild: any;
let member: any;
let replies: any[];

beforeEach(() => {
  db.subs.length = db.rows.length = 0;
  replies = [];
  db.cfg = {
    core: { language: 'en' },
    enabledPlugins: { nightnews: true, 'reaction-roles': true },
    nightNews: {
      subscriberRoles: [NEWS],
      button: { label: '', style: 'green' },
      inviteText: '',
      confirmText: '',
      showIn: { welcome: false, joinVerification: false },
    },
  };
  const role = (id: string, name: string) => [
    id,
    { id, name, position: 1, managed: false, permissions: new PermissionsBitField(0n) },
  ];
  guild = {
    id: G,
    name: 'Night Town',
    iconURL: () => null,
    roles: { cache: new Map([role(NEWS, 'News'), role(EVENTS, 'Events'), role(OTHER, 'Other')] as any) },
    members: { me: { roles: { highest: { position: 10 } } }, fetch: async () => member },
  };
  member = { id: '200000000000000001', guild, user: { username: 'sara' }, roles: { cache: new Map() }, send: vi.fn() };
  member.roles.add = vi.fn(
    async (ids: any) => ([ids].flat().forEach((r: string) => member.roles.cache.set(r, {})), member)
  );
  member.roles.remove = vi.fn(async (ids: any) => [ids].flat().forEach((r: string) => member.roles.cache.delete(r)));
});

const interaction = (customId: string, over: any = {}): any => ({
  customId,
  guild,
  user: { id: member.id },
  message: { id: 'm1', components: [] },
  client: { guilds: { cache: new Map([[G, guild]]) } },
  deferReply: async (o: any) => expect(o.flags).toBe(MessageFlags.Ephemeral),
  editReply: async (body: any) => replies.push(body),
  reply: async (body: any) => replies.push(body),
  update: async () => null,
  followUp: async (body: any) => replies.push(body),
  ...over,
});
const buttonIds = (body: any) =>
  json(body.components ?? []).flatMap((row: any) => row.components.map((c: any) => c.custom_id));

describe('the Subscribe button', () => {
  it('subscribes and shows how to stop', async () => {
    await handleNightNewsButton(interaction('nb_nn:on'));
    expect(db.subs).toHaveLength(1);
    expect(replies[0].content).toContain('Night Town');
    expect(buttonIds(replies[0])).toEqual([`nb_nn:off:${G}`]);
  });

  it('uses the text from the dashboard, and still says that DMs will come', async () => {
    db.cfg.nightNews.confirmText = 'Welcome aboard, {user.name}!';
    await handleNightNewsButton(interaction('nb_nn:on'));
    expect(replies[0].content).toContain('Welcome aboard, sara!');
    expect(replies[0].content).toContain('in your DMs');
  });

  it('lets people choose between several roles', async () => {
    db.cfg.nightNews.subscriberRoles = [NEWS, EVENTS];
    member.roles.cache.set(EVENTS, {});
    await handleNightNewsButton(interaction('nb_nn:on'));
    expect(db.subs).toEqual([]);
    const [menu] = json(replies[0].components)[0].components;
    expect(menu).toMatchObject({ custom_id: 'nb_nn:pick', min_values: 1, max_values: 2 });
    expect(menu.options.map((o: any) => o.label)).toEqual(['News', 'Events']);
    await handleNightNewsMenu(interaction('nb_nn:pick', { values: [NEWS] }));
    expect([...member.roles.cache.keys()]).toEqual([NEWS]);
    expect(db.subs).toHaveLength(1);
  });

  it('says so when the plugin is off', async () => {
    db.cfg.enabledPlugins.nightnews = false;
    await handleNightNewsButton(interaction('nb_nn:on'));
    expect(replies[0].content).toBe('NightNews is off in this server.');
  });
});

describe('the Unsubscribe button', () => {
  it('works inside a DM, also while the plugin is off', async () => {
    await handleNightNewsButton(interaction('nb_nn:on'));
    db.cfg.enabledPlugins.nightnews = false;
    await handleNightNewsButton(interaction(`nb_nn:off:${G}`, { guild: null }));
    expect(db.subs).toEqual([]);
    expect(replies[1].content).toContain('no more NightNews');
  });

  it('works after the bot left the server', async () => {
    db.subs.push({ guildId: G, userId: member.id });
    const gone = { guild: null, client: { guilds: { cache: new Map() } } };
    await handleNightNewsButton(interaction(`nb_nn:off:${G}`, gone));
    expect(db.subs).toEqual([]);
    expect(replies).toHaveLength(1);
  });
});

describe('/nightnews', () => {
  const run = (action?: string) =>
    executeNightNewsCommand({
      guild,
      member,
      commandName: 'nightnews',
      args: action ? [action] : [],
      config: db.cfg,
      reply: async (body: any) => replies.push(body),
    } as any);

  it('subscribes, tells the status and unsubscribes', async () => {
    await run('subscribe');
    await run('status');
    await run('unsubscribe');
    await run();
    expect(replies.every((r) => r.ephemeral)).toBe(true);
    expect(replies[1].content).toContain('You get NightNews');
    expect(replies[3].content).toContain('You do not get NightNews');
    expect(buttonIds(replies[3])).toEqual(['nb_nn:on']);
  });

  it('can always unsubscribe', async () => {
    await run('subscribe');
    db.cfg.enabledPlugins.nightnews = false;
    await run('unsubscribe');
    expect(db.subs).toEqual([]);
    await run('subscribe');
    expect(replies.at(-1).content).toBe('NightNews is off in this server.');
  });

  it('leaves other commands alone', async () => {
    expect(await executeNightNewsCommand({ commandName: 'shop' } as any)).toBe(false);
  });
});

describe('Subscriber Roles in Reaction Roles', () => {
  it('writes on the panel that the role sends DMs', () => {
    const body = announceNightNews({ content: 'Pick' }, guild, [NEWS, OTHER], db.cfg);
    expect(body.announced).toEqual([NEWS]);
    expect(body.message.content).toMatch(/^Pick\n.*News.*DMs/s);
    const none = announceNightNews({ content: 'Pick' }, guild, [OTHER], db.cfg);
    expect(none).toEqual({ announced: [], message: { content: 'Pick' } });
  });

  it('keeps long texts and the newer layout intact', () => {
    const long = announceNightNews({ content: 'x'.repeat(1990) }, guild, [NEWS], db.cfg);
    expect(long.message.content).toHaveLength(1990);
    expect(json(long.message.embeds)[0].description).toContain('DMs');
    const v2: any = { flags: MessageFlags.IsComponentsV2, components: [{ type: 10, content: 'Pick' }] };
    expect(json(announceNightNews(v2, guild, [NEWS], db.cfg).message.components)[1].content).toContain('DMs');
  });

  it('subscribes through a panel that said so', async () => {
    db.panel = { roles: [{ roleId: NEWS }], nightNewsRoles: [NEWS] };
    await handleReactionRoleButton(interaction(`nb_rr:${NEWS}:0`));
    expect(db.subs).toMatchObject([{ via: 'reaction_roles' }]);
    expect(replies[0].content).toContain('NightNews');
    await handleReactionRoleButton(interaction(`nb_rr:${NEWS}:0`));
    expect(db.subs).toEqual([]);
  });

  it('asks first when an older panel did not say so', async () => {
    db.panel = { roles: [{ roleId: NEWS }] };
    await handleReactionRoleButton(interaction(`nb_rr:${NEWS}:0`));
    expect(member.roles.cache.has(NEWS)).toBe(true);
    expect(db.subs).toEqual([]);
    expect(buttonIds(replies[0])).toEqual(['nb_nn:on']);
  });

  it('does not subscribe when the role could not be given', async () => {
    db.panel = { roles: [{ roleId: NEWS }], nightNewsRoles: [NEWS] };
    member.roles.add = async () => Promise.reject(new Error('Missing Permissions'));
    await handleReactionRoleButton(interaction(`nb_rr:${NEWS}:0`));
    expect(db.subs).toEqual([]);
    expect(replies[0].content).toContain('could not give you the role');
  });

  it('works with menus and emoji too', async () => {
    db.panel = { roles: [{ roleId: NEWS, emoji: '📰' }], nightNewsRoles: [NEWS] };
    await handleReactionRoleMenu(interaction('nb_rrs', { values: [NEWS] }));
    expect(db.subs).toHaveLength(1);
    expect(replies[0].content).toContain('NightNews');
    const reaction: any = { message: { id: 'm1', guild }, emoji: { id: null, name: '📰' } };
    await handleReactionRoleReaction(reaction, { id: member.id, bot: false } as any, false);
    expect(db.subs).toEqual([]);
    await handleReactionRoleReaction(reaction, { id: member.id, bot: false } as any, true);
    expect(db.subs).toHaveLength(1);
  });
});

describe('the invitation in a channel', () => {
  it('has the text from the dashboard, the button and what it does', async () => {
    db.cfg.nightNews.inviteText = 'News of {server}';
    const body = await inviteMessage(guild, db.cfg);
    expect(body.content).toContain('News of Night Town');
    expect(body.content).toContain('DMs');
    expect(buttonIds(body)).toEqual(['nb_nn:on']);
  });
});
