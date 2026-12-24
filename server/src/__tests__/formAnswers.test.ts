import { describe, expect, it } from 'vitest';
import { sanitizeAnswers } from '../api/routes/forms.js';

const q = (over: object) => ({ id: 'q', type: 'short_answer', title: 'Question', ...over });
const check = (question: object, answer: unknown) => sanitizeAnswers([q(question)], { q: answer });

describe('form answers', () => {
  it('follow the rule staff set, with their own error text', () => {
    const rule = { validation: { rule: 'whole_number', errorMessage: 'Numbers please' } };
    expect(check(rule, '12')).toEqual({ answers: { q: '12' } });
    expect(check(rule, 'twelve')).toMatchObject({ error: 'VALIDATION_FAILED', message: 'Numbers please' });
    expect(check({ validation: { rule: 'starts_with', param: 'https' } }, 'http')).toHaveProperty('error');
  });

  it('respect the length limits', () => {
    expect(check({ minLength: 5 }, 'abc')).toMatchObject({ error: 'ANSWER_TOO_SHORT' });
    expect(check({ maxLength: 2 }, 'abc')).toMatchObject({ error: 'ANSWER_TOO_LONG' });
  });

  it.each(['dropdown', 'multiple_choice', 'checkboxes'])('%s only accepts the choices offered', (type) => {
    const question = { type, options: ['Red', 'Blue'] };
    expect(check(question, type === 'checkboxes' ? ['Red'] : 'Red')).toHaveProperty('answers');
    expect(check(question, type === 'checkboxes' ? ['Green'] : 'Green')).toMatchObject({ error: 'INVALID_CHOICE' });
  });

  it('several answers only where several are allowed', () => {
    const options = ['Red', 'Blue'];
    expect(check({ type: 'checkboxes', options }, ['Red', 'Blue'])).toHaveProperty('answers');
    expect(check({ type: 'multiple_choice', options }, ['Red', 'Blue'])).toMatchObject({ error: 'INVALID_CHOICE' });
  });

  it('scales, dates and times must be real ones', () => {
    const scale = { type: 'linear_scale', scaleMin: 1, scaleMax: 5 };
    expect(check(scale, '5')).toHaveProperty('answers');
    expect(check(scale, '6')).toHaveProperty('error');
    expect(check({ type: 'date' }, '2026-02-30')).toHaveProperty('error');
    expect(check({ type: 'date' }, '2026-02-28')).toHaveProperty('answers');
    expect(check({ type: 'time' }, '25:00')).toHaveProperty('error');
  });

  it('an optional question may stay empty whatever its type', () => {
    for (const type of ['dropdown', 'checkboxes', 'date', 'linear_scale']) {
      expect(check({ type, options: ['A'] }, type === 'checkboxes' ? [] : '')).toHaveProperty('answers');
    }
  });

  it('a missing required answer names the question', () => {
    expect(check({ required: true }, '')).toMatchObject({ message: 'Please answer "Question".' });
  });
});
