import { isTurnstileTestKey, loadEnv } from '../config/env.js';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 8_000;
/** Must match the action the page asks for, so a token from another form does not work here. */
export const TURNSTILE_ACTION = 'join';

export function isTurnstileReady(): boolean {
  const { turnstileSiteKey, turnstileSecretKey } = loadEnv();
  return Boolean(turnstileSiteKey && turnstileSecretKey);
}

/**
 * Asks Cloudflare whether a person solved the check. The visitor's IP address is not sent along.
 * 'unavailable' means Cloudflare could not be asked, so it says nothing about the visitor.
 */
export async function checkTurnstile(response: unknown): Promise<'passed' | 'failed' | 'unavailable'> {
  const { turnstileSecretKey: secret, publicUrl } = loadEnv();
  if (!secret) return 'unavailable';
  if (typeof response !== 'string' || !response || response.length > 2048) return 'failed';
  try {
    const res = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, response }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const result = (await res.json()) as { success?: boolean; hostname?: string; action?: string };
    if (!result.success) return 'failed';
    // Test keys always answer for example.com and without an action.
    if (isTurnstileTestKey(secret)) return 'passed';
    return result.hostname === new URL(publicUrl).hostname && result.action === TURNSTILE_ACTION ? 'passed' : 'failed';
  } catch {
    return 'unavailable';
  }
}
