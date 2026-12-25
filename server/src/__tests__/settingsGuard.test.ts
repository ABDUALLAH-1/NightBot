import { describe, expect, it } from 'vitest';
import { findUnusedSettings } from '../../../scripts/settings-audit.mjs';

/**
 * Every plugin setting must be used by the bot or the API, otherwise it is a switch that does nothing.
 * A name may only be added here with the reason why that is fine. (The dashboard half is in web/.)
 */
const NOT_READ_BY_THE_SERVER: Record<string, string> = {
  'AutoPunishRule.id': 'only identifies the row in the editor',
  'LevelReward.id': 'only identifies the row in the editor',
  'PrivateChannelLogRule.id': 'only identifies the row in the editor',
  'RobloxBind.id': 'only identifies the row in the editor',
  'ShopItem.id': 'only identifies the row in the editor',
  'AutoPurgeRule.id': 'only identifies the row in the editor',
  'VoiceCounter.id': 'only identifies the row in the editor',
  'VoiceCreator.id': 'only identifies the row in the editor',
  'WelcomeMessageItem.id': 'only identifies the row in the editor',
  'BanAppealConfig.appearance.accentColor': 'used by the public appeal page in the browser',
  'BanAppealConfig.appearance.bannerUrl': 'used by the public appeal page in the browser',
  'BanAppealConfig.appearance.submitLabel': 'used by the public appeal page in the browser',
  'BanAppealConfig.vanitySlug': 'looked up with a database query by name (appeals.ts)',
  'SuggestionsConfig.downvoteButton.emoji': 'read through the same type as the upvote button',
  'SuggestionsConfig.downvoteButton.label': 'read through the same type as the upvote button',
  'SuggestionsConfig.downvoteButton.style': 'read through the same type as the upvote button',
};

describe('plugin settings', () => {
  it('every setting is used by the bot or the API', { timeout: 60_000 }, () => {
    expect(findUnusedSettings('server')).toEqual(Object.keys(NOT_READ_BY_THE_SERVER).sort());
  });
});
