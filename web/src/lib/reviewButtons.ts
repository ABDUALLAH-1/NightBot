import type { SuggestionsConfig } from '@nightbot/shared';
import { tx } from '../i18n/tx.js';

type ReviewButton = SuggestionsConfig['reviewButtons'][number];
type ReviewAction = SuggestionsConfig['actions'][number];

/** On the dashboard a review button and what it does are one thing; they are stored as a button plus an action. */
export function addReviewButton(cfg: SuggestionsConfig, key: string): SuggestionsConfig {
  const label = tx('Approve');
  const action: ReviewAction = {
    id: `act_${key}`,
    name: label,
    newStatus: tx('Approved'),
    askReason: false,
    messageMode: 'none',
    removeButtonsAfter: true,
  };
  const button: ReviewButton = { id: `rb_${key}`, label, style: 'green', actionId: action.id, allowedRoles: [] };
  return { ...cfg, reviewButtons: [...cfg.reviewButtons, button], actions: [...cfg.actions, action] };
}

export function updateReviewAction(
  cfg: SuggestionsConfig,
  actionId: string,
  patch: Partial<ReviewAction>
): SuggestionsConfig {
  return { ...cfg, actions: cfg.actions.map((a) => (a.id === actionId ? { ...a, ...patch } : a)) };
}

export function updateReviewButton(
  cfg: SuggestionsConfig,
  buttonId: string,
  patch: Partial<ReviewButton>
): SuggestionsConfig {
  const button = cfg.reviewButtons.find((b) => b.id === buttonId);
  const next = {
    ...cfg,
    reviewButtons: cfg.reviewButtons.map((b) => (b.id === buttonId ? { ...b, ...patch } : b)),
  };
  return patch.label !== undefined && button?.actionId
    ? updateReviewAction(next, button.actionId, { name: patch.label })
    : next;
}

export function removeReviewButton(cfg: SuggestionsConfig, buttonId: string): SuggestionsConfig {
  const button = cfg.reviewButtons.find((b) => b.id === buttonId);
  return {
    ...cfg,
    reviewButtons: cfg.reviewButtons.filter((b) => b.id !== buttonId),
    actions: cfg.actions.filter((a) => a.id !== button?.actionId),
  };
}
