interface ErrorBody {
  error?: string;
  message?: string;
  issues?: Array<{ path?: Array<string | number>; message?: string }>;
}

/** The text to show for a failed request. */
export function apiErrorMessage(body: ErrorBody, status: number): string {
  if (body.message) return body.message;
  const issue = body.issues?.[0];
  if (issue?.message) {
    // List positions are counted from 1 for people.
    const field = (issue.path ?? []).map((part) => (typeof part === 'number' ? part + 1 : part)).join(' ');
    return field ? `Check "${field}": ${issue.message}` : issue.message;
  }
  return body.error || `HTTP ${status}`;
}
