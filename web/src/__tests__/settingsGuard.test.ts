import { describe, expect, it } from 'vitest';
import { findUnusedSettings } from '../../../scripts/settings-audit.mjs';

/**
 * Every plugin setting must have a control on the dashboard, otherwise staff can never change it.
 * A name may only be added here with the reason why that is fine. (The bot half is in server/.)
 */
const NO_CONTROL_NEEDED: Record<string, string> = {
  'SocialAccount.accountId': 'filled in by "Find and Add"',
  'SuggestionsConfig.actions.name': 'follows the text of its review button',
  'SuggestionsConfig.downvoteButton.emoji': 'edited through the same control as the upvote button',
  'SuggestionsConfig.downvoteButton.label': 'edited through the same control as the upvote button',
  'SuggestionsConfig.downvoteButton.style': 'edited through the same control as the upvote button',
};

describe('plugin settings', () => {
  it('every setting has a control on the dashboard', { timeout: 60_000 }, () => {
    expect(findUnusedSettings('web')).toEqual(Object.keys(NO_CONTROL_NEEDED).sort());
  });
});
