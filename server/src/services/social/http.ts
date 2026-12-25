/** The only addresses Social Alerts ever contacts. */
const HOSTS = new Set(['www.youtube.com', 'id.twitch.tv', 'api.twitch.tv', 'id.kick.com', 'api.kick.com']);
const TIMEOUT_MS = 8_000;
const MAX_BYTES = 3 * 1024 * 1024;

export class ServiceError extends Error {
  constructor(
    message: string,
    readonly status = 0
  ) {
    super(message);
  }
}

/** Fetches text, with a time limit. Anything but a clean answer throws, so it is never read as "nothing new". */
export async function getText(url: string, init: RequestInit = {}): Promise<string> {
  const { hostname, protocol } = new URL(url);
  if (protocol !== 'https:' || !HOSTS.has(hostname)) throw new ServiceError(`Not an allowed address: ${hostname}`);
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new ServiceError(`${hostname} answered ${res.status}`, res.status);
  if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) throw new ServiceError('The answer is too large');
  return res.text();
}

export const getJson = async <T>(url: string, init?: RequestInit): Promise<T> =>
  JSON.parse(await getText(url, init)) as T;

/** An app token ("client credentials"), kept until shortly before it runs out. */
export function appToken(url: string, credentials: () => { id: string; secret: string }) {
  let cached: { token: string; until: number; id: string } | null = null;
  const get = async (now = Date.now()): Promise<string> => {
    const { id, secret } = credentials();
    if (!id || !secret) throw new ServiceError('No keys for this service');
    if (cached && cached.id === id && now < cached.until) return cached.token;
    const answer = await getJson<{ access_token?: string; expires_in?: number | string }>(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }).toString(),
    });
    if (!answer.access_token) throw new ServiceError('The service gave no token');
    const seconds = Number(answer.expires_in) || 3600;
    cached = { token: answer.access_token, until: now + Math.max(60, seconds - 300) * 1000, id };
    return cached.token;
  };
  /** After a 401: the token stopped working early. */
  const forget = () => {
    cached = null;
  };
  return { get, forget };
}
