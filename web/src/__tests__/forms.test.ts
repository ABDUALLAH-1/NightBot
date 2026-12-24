import {
  APPEAL_QUESTION_TYPES,
  BanAppealConfigSchema,
  FORM_QUESTION_TYPES,
  FORM_VALIDATION_RULES,
  FormSchema,
} from '@nightbot/shared';
import { describe, expect, it } from 'vitest';
import { readFormActions, writeFormActions } from '../lib/formActions.js';
import { newForm, newQuestion, withType } from '../lib/formDraft.js';

const problems = (form: object) => {
  const res = FormSchema.safeParse(form);
  return res.success ? [] : res.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('what the form editor sends can be saved', () => {
  it('a new form', () => {
    expect(problems(newForm())).toEqual([]);
  });

  it.each(FORM_QUESTION_TYPES.map((t) => t.type))('a %s question', (type) => {
    expect(problems({ ...newForm(), questions: [withType(newQuestion('q1'), type)] })).toEqual([]);
  });

  it.each(FORM_VALIDATION_RULES.map((r) => r.rule))('the answer rule %s', (rule) => {
    expect(problems({ ...newForm(), questions: [{ ...newQuestion('q1'), validation: { rule } }] })).toEqual([]);
  });

  it.each(APPEAL_QUESTION_TYPES.map((t) => t.type))('a %s ban appeal question', (type) => {
    const questions = [withType({ id: 'q1', type: 'long_answer', title: 'Why?' }, type)];
    expect(BanAppealConfigSchema.partial().safeParse({ questions }).success).toBe(true);
  });

  it('choice questions start with choices, and lose them when they become text', () => {
    const choice = withType(newQuestion('q1'), 'dropdown');
    expect(choice.options!.length).toBeGreaterThan(1);
    expect(withType(choice, 'paragraph').options).toBeUndefined();
  });
});

describe('approval and rejection actions', () => {
  const draft = { addRoles: ['1'], removeRoles: ['2'], dm: 'Welcome {user}', channelId: '3', channelMessage: 'Hi' };

  it('survive saving and loading', () => {
    const actions = writeFormActions(draft);
    expect(problems({ ...newForm(), approvalActions: actions, rejectionActions: actions })).toEqual([]);
    expect(readFormActions(actions)).toEqual(draft);
  });

  it('empty settings create no actions', () => {
    expect(writeFormActions(readFormActions([]))).toEqual([]);
    expect(writeFormActions({ ...readFormActions([]), channelMessage: 'no channel picked' })).toEqual([]);
  });
});
