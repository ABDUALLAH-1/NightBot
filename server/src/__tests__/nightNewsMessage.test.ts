/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord objects */
import { ButtonStyle, MessageFlags } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { buildChannelPost, buildDm } from '../services/nightNewsMessage.js';

const G = '100000000000000000';
const guild: any = { id: G, name: 'Night Town', memberCount: 5, iconURL: () => 'https://example.com/icon.png' };
const member: any = {
  id: '200000000000000001',
  guild,
  nickname: null,
  user: { username: 'sara', globalName: 'Sara' },
  displayAvatarURL: () => 'https://example.com/a.png',
};
const cfg = (language = 'en'): any => ({
  core: { language },
  nightNews: { button: { label: '', style: 'green' }, subscriberRoles: [] },
});
const text = { mode: 'text' as const, content: 'Hi {user.displayName}, news from {server}!', allowMentions: true };
const blocks = {
  mode: 'components_v2' as const,
  componentsV2: [{ type: 'text_display' as const, content: 'Hi {user}' }],
};
const plain = (rows: any) => JSON.parse(JSON.stringify(rows));

describe('a NightNews DM', () => {
  it('fills in the member, names the server and can be stopped', async () => {
    const dm = await buildDm(text, member, cfg());
    expect(dm.content).toBe('Hi Sara, news from Night Town!');
    expect(dm.allowedMentions).toEqual({ parse: [] });
    const [row] = plain(dm.components);
    expect(row.components).toMatchObject([
      { custom_id: `nb_nn:off:${G}`, label: 'Unsubscribe' },
      { label: 'From Night Town', disabled: true },
    ]);
  });

  it('does the same in the newer layout, in Arabic', async () => {
    const dm = await buildDm(blocks, member, cfg('ar'));
    expect(dm.flags).toBe(MessageFlags.IsComponentsV2);
    const [first, row] = plain(dm.components);
    expect(first.content).toBe(`Hi <@${member.id}>`);
    expect(row.components[0].custom_id).toBe(`nb_nn:off:${G}`);
    expect(row.components[0].label).toMatch(/[\u0621-\u064A]/);
  });

  it('shortens a long server name to what fits on a button', async () => {
    const long = { ...member, guild: { ...guild, name: 'N'.repeat(100) } };
    const [row] = plain((await buildDm(text, long, cfg())).components);
    expect(row.components[1].label.length).toBeLessThanOrEqual(80);
  });
});

describe('the channel post of an Issue', () => {
  const post = { enabled: true, channelId: '4', ping: 'none' as const, pingRoleId: null, subscribeButton: true };

  it('greets everyone instead of one member, and offers the Subscribe button', async () => {
    const body = await buildChannelPost(text, post, guild, cfg());
    expect(body.content).toBe('Hi everyone, news from Night Town!');
    expect(body.allowedMentions).toEqual({ parse: [] });
    expect(plain(body.components)[0].components).toMatchObject([
      { custom_id: 'nb_nn:on', label: 'Subscribe', style: ButtonStyle.Success },
    ]);
  });

  it('only pings what was chosen', async () => {
    const everyone = await buildChannelPost(text, { ...post, ping: 'everyone' }, guild, cfg());
    expect(everyone.content).toBe('@everyone\nHi everyone, news from Night Town!');
    expect(everyone.allowedMentions).toEqual({ parse: ['everyone'] });
    const role = await buildChannelPost(blocks, { ...post, ping: 'role', pingRoleId: '3' }, guild, cfg());
    expect(plain(role.components)[0].content).toBe('<@&3>');
    expect(role.allowedMentions).toEqual({ parse: [], roles: ['3'] });
  });

  it('can leave the button out', async () => {
    const body = await buildChannelPost(text, { ...post, subscribeButton: false }, guild, cfg());
    expect(body.components ?? []).toEqual([]);
  });

  it('uses the server picture where a member picture was asked for', async () => {
    const picture = { mode: 'embed' as const, embed: { title: 'Hi', description: '{user.avatar}' } };
    const body: any = await buildChannelPost(picture, post, guild, cfg());
    expect(plain(body.embeds)[0].description).toBe('https://example.com/icon.png');
  });
});
