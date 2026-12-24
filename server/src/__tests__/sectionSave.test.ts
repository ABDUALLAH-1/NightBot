import { describe, expect, it } from 'vitest';
import { applySectionPatch, OPTIONAL_SECTION_FIELDS, validateSectionPatch } from '../api/validation.js';
import { GuildConfigModel } from '../db/models/GuildConfig.js';

const ID = '333333333333333333';
const defaults = new GuildConfigModel({ _id: 'defaults' }).toObject() as unknown as Record<
  string,
  Record<string, unknown>
>;

const PICKERS: Array<[string, string]> = [
  ['automod', 'logChannelId'],
  ['banAppeal', 'logChannelId'],
  ['logging', 'defaultChannelId'],
  ['moderation', 'modlogChannelId'],
  ['moderation', 'mutedRoleId'],
  ['report', 'queueChannelId'],
  ['roblox', 'unverifiedRoleId'],
  ['roblox', 'verificationChannelId'],
  ['roblox', 'verificationLogChannelId'],
  ['roblox', 'verifiedRoleId'],
  ['starboard', 'channelId'],
  ['suggestions', 'channelId'],
];

describe('saving plugin settings on a server that never set them', () => {
  it.each(PICKERS)('%s.%s can be set', (section, field) => {
    const shape = defaults[section];
    const optional = OPTIONAL_SECTION_FIELDS[section];
    expect(validateSectionPatch(shape, { ...shape, [field]: ID }, optional)).toBeNull();
  });

  it.each([
    ['banAppeal', 'vanitySlug', 'my-server'],
    ['suggestions', 'defaultBoardColumnId', '64b7f0c2a1b2c3d4e5f60718'],
  ])('%s.%s can be set', (section, field, value) => {
    expect(validateSectionPatch(defaults[section], { [field]: value }, OPTIONAL_SECTION_FIELDS[section])).toBeNull();
  });

  it('a picker only accepts a Discord ID', () => {
    const res = validateSectionPatch(defaults.starboard, { channelId: 'general' }, OPTIONAL_SECTION_FIELDS.starboard);
    expect(res).toMatchObject({ error: 'INVALID_FIELD_TYPE', field: 'channelId' });
  });

  it('settings that do not exist are still refused', () => {
    const res = validateSectionPatch(defaults.starboard, { nope: ID }, OPTIONAL_SECTION_FIELDS.starboard);
    expect(res).toMatchObject({ error: 'UNKNOWN_FIELD', field: 'nope' });
  });

  it('an emptied picker removes the stored channel and keeps everything else', () => {
    const existing = { channelId: ID, requiredReactions: 5 };
    expect(applySectionPatch(existing, { channelId: null }, OPTIONAL_SECTION_FIELDS.starboard)).toEqual({
      requiredReactions: 5,
    });
  });

  it('null is kept for settings where null means something', () => {
    const existing = { defaultMuteDurationMs: 60_000 };
    expect(applySectionPatch(existing, { defaultMuteDurationMs: null }, OPTIONAL_SECTION_FIELDS.moderation)).toEqual({
      defaultMuteDurationMs: null,
    });
  });
});
