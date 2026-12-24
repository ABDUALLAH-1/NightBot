import { describe, expect, it } from 'vitest';
import { apiErrorMessage } from '../lib/apiError.js';

describe('error messages shown to staff', () => {
  it("uses the server's own words when there are any", () => {
    expect(apiErrorMessage({ error: 'INVALID_CHANNEL', message: 'Pick a channel.' }, 400)).toBe('Pick a channel.');
  });
  it('names the field that is wrong instead of an error code', () => {
    const issues = [{ path: ['questions', 0, 'title'], message: 'Too small: expected string to have >=1 characters' }];
    expect(apiErrorMessage({ error: 'VALIDATION_ERROR', issues }, 400)).toBe(
      'Check "questions 1 title": Too small: expected string to have >=1 characters'
    );
  });
  it('falls back to the code or status', () => {
    expect(apiErrorMessage({ error: 'NOT_FOUND' }, 404)).toBe('NOT_FOUND');
    expect(apiErrorMessage({}, 502)).toBe('HTTP 502');
  });
});
