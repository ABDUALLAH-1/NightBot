import { tx, txListed, type UiText } from '../i18n/tx.js';

interface Issue {
  code?: string;
  path?: Array<string | number>;
  message?: string;
  origin?: string;
  minimum?: number;
  maximum?: number;
}

interface ErrorBody {
  error?: string;
  message?: string;
  issues?: Issue[];
}

/** What to say when the server only sends a code. */
const CODES: Record<string, UiText> = {
  NOT_FOUND: 'This no longer exists. Please reload the page.',
  APPEAL_NOT_FOUND: 'This no longer exists. Please reload the page.',
  FORM_NOT_FOUND: 'This form does not exist.',
  PLUGIN_NOT_FOUND: 'This no longer exists. Please reload the page.',
  COMMAND_NOT_FOUND: 'This no longer exists. Please reload the page.',
  EXPORT_NOT_FOUND: 'This share code does not exist.',
  MISSING_CODE: 'Enter a share code first.',
  APPEAL_PORTAL_DISABLED: 'This server does not accept ban appeals here.',
  GUILD_UNAVAILABLE: 'NightBot is not in this server.',
  LOGIN_REQUIRED: 'Login with Discord required.',
  NOT_BANNED: 'You are not currently banned from this server.',
  TEST_NOT_ALLOWED: 'You cannot test this form.',
  INVALID_CHANNEL: 'Choose a channel NightBot can send messages in.',
  MISSING_USERNAME: 'Enter a Roblox username first.',
  ROBLOX_USER_NOT_FOUND: 'This Roblox account was not found.',
  TRY_AGAIN_LATER: 'Please wait a few minutes and try again.',
  CODE_NOT_FOUND_IN_BIO: 'The code is not in your Roblox About text yet.',
  NO_PENDING_VERIFICATION: 'Your code has expired. Please start again.',
  TOO_MANY_RBAC_ENTRIES: 'You can add up to 50 entries.',
};

function problemOf(issue: Issue): string {
  const unit = issue.origin === 'string' ? 'text' : issue.origin === 'array' ? 'list' : 'number';
  if (issue.code === 'too_small') {
    if (unit !== 'number' && issue.minimum === 1) return tx('it cannot be empty');
    if (unit === 'text') return tx('use at least {count} characters', { count: issue.minimum });
    if (unit === 'list') return tx('add at least {count}', { count: issue.minimum });
    return tx('it must be at least {count}', { count: issue.minimum });
  }
  if (issue.code === 'too_big') {
    if (unit === 'text') return tx('use at most {count} characters', { count: issue.maximum });
    if (unit === 'list') return tx('keep at most {count}', { count: issue.maximum });
    return tx('it must be at most {count}', { count: issue.maximum });
  }
  if (issue.code === 'invalid_type') return tx('it is missing or is not the right kind of value');
  if (issue.code === 'invalid_format') return tx('it has characters that are not allowed here');
  if (issue.code === 'invalid_value') return tx('pick one of the choices');
  return txListed(issue.message ?? '');
}

/** The text to show for a failed request. */
export function apiErrorMessage(body: ErrorBody, status: number): string {
  if (body.message) return txListed(body.message);
  const issue = body.issues?.[0];
  if (issue) {
    // List positions are counted from 1 for people.
    const field = (issue.path ?? []).map((part) => (typeof part === 'number' ? part + 1 : part)).join(' ');
    return field ? tx('Check "{field}": {problem}', { field, problem: problemOf(issue) }) : problemOf(issue);
  }
  const known = CODES[body.error ?? ''];
  return known ? tx(known) : body.error || `HTTP ${status}`;
}
