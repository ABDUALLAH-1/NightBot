/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord objects */
import { MessageFlags } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { offerNightNews } from '../services/nightNewsMessage.js';

const cfg = (welcome: boolean, on = true): any => ({
  core: { language: 'en' },
  enabledPlugins: { nightnews: on },
  nightNews: { button: { label: 'Get news', style: 'blurple' }, showIn: { welcome, joinVerification: false } },
});
const ids = (body: any) =>
  JSON.parse(JSON.stringify(body.components ?? [])).flatMap((r: any) =>
    (r.components ?? []).map((c: any) => c.custom_id)
  );

describe('the Subscribe button in other messages', () => {
  it('appears where staff turned it on', () => {
    expect(ids(offerNightNews({ content: 'Hi' }, 'welcome', cfg(true)))).toEqual(['nb_nn:on']);
    expect(ids(offerNightNews({ content: 'Hi' }, 'welcome', cfg(false)))).toEqual([]);
    expect(ids(offerNightNews({ content: 'Hi' }, 'joinVerification', cfg(true)))).toEqual([]);
    expect(ids(offerNightNews({ content: 'Hi' }, 'welcome', cfg(true, false)))).toEqual([]);
  });

  it('is left out when the message has no room, so the message itself still arrives', () => {
    const rows: any = Array.from({ length: 5 }, () => ({ type: 1, components: [] }));
    expect(offerNightNews({ content: 'Hi', components: rows }, 'welcome', cfg(true)).components).toHaveLength(5);
    const texts: any = [{ type: 17, components: Array.from({ length: 38 }, () => ({ type: 10, content: 'x' })) }];
    const v2: any = { flags: MessageFlags.IsComponentsV2, components: texts };
    expect(offerNightNews(v2, 'welcome', cfg(true)).components).toHaveLength(1);
  });
});
