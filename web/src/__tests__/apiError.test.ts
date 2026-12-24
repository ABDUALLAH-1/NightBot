import { describe, expect, it } from 'vitest';
import { apiErrorMessage } from '../lib/apiError.js';

describe('error messages shown to staff', () => {
  it("uses the server's own words when there are any", () => {
    expect(apiErrorMessage({ error: 'INVALID_CHANNEL', message: 'Pick a channel.' }, 400)).toBe('Pick a channel.');
  });
  it('names the field that is wrong instead of an error code', () => {
    const issues = [{ path: ['questions', 0, 'title'], code: 'too_small', origin: 'string', minimum: 1 }];
    expect(apiErrorMessage({ error: 'VALIDATION_ERROR', issues }, 400)).toBe(
      'Check "questions 1 title": it cannot be empty'
    );
  });
  it('falls back to the code or status', () => {
    expect(apiErrorMessage({ error: 'NOT_FOUND' }, 404)).toBe('This no longer exists. Please reload the page.');
    expect(apiErrorMessage({ error: 'SOMETHING_NEW' }, 400)).toBe('SOMETHING_NEW');
    expect(apiErrorMessage({}, 502)).toBe('HTTP 502');
  });
});
