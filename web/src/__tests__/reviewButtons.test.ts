import { describe, expect, it } from 'vitest';
import type { SuggestionsConfig } from '@nightbot/shared';
import { addReviewButton, removeReviewButton, updateReviewAction, updateReviewButton } from '../lib/reviewButtons.js';

const empty = { reviewButtons: [], actions: [] } as unknown as SuggestionsConfig;

describe('review buttons', () => {
  it('a new button comes with the action it runs', () => {
    const cfg = addReviewButton(empty, '1');
    expect(cfg.reviewButtons[0]!.actionId).toBe(cfg.actions[0]!.id);
    expect(cfg.actions[0]!.name).toBe(cfg.reviewButtons[0]!.label);
  });
  it('renaming the button renames its action', () => {
    const cfg = updateReviewButton(addReviewButton(empty, '1'), 'rb_1', { label: 'Deny' });
    expect(cfg.actions[0]!.name).toBe('Deny');
  });
  it('removing the button removes its action and nothing else', () => {
    const two = addReviewButton(addReviewButton(empty, '1'), '2');
    const one = removeReviewButton(two, 'rb_1');
    expect(one.reviewButtons.map((b) => b.id)).toEqual(['rb_2']);
    expect(one.actions.map((a) => a.id)).toEqual(['act_2']);
  });
  it('an action can be changed on its own', () => {
    const cfg = updateReviewAction(addReviewButton(empty, '1'), 'act_1', { newStatus: 'Done' });
    expect(cfg.actions[0]!.newStatus).toBe('Done');
  });
});
