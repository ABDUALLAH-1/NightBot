import { describe, expect, it } from 'vitest';
import { defaultSections, withDefaultSections, type GuildConfigDoc } from '../db/models/GuildConfig.js';

describe('default settings', () => {
  it('keep settings that start empty, so they can be shown and saved', () => {
    const { logging } = defaultSections() as unknown as GuildConfigDoc;
    expect(logging.events).toEqual({});
  });

  it('fill in what an older server does not have, without sharing it between servers', () => {
    const older = { _id: '1', welcome: { messages: ['mine'] } } as unknown as GuildConfigDoc;
    const [a, b] = [withDefaultSections(older), withDefaultSections(older)];
    expect(a.welcome).toEqual({ messages: ['mine'] });
    expect(a.voice).toEqual({ creators: [], counters: [] });
    a.voice.creators.push({ id: 'x', nameTemplate: 'x', userLimit: 0 });
    expect(b.voice.creators).toEqual([]);
  });
});
