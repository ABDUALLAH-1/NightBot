import crypto from 'node:crypto';
import { loadEnv } from '../config/env.js';

/** Long enough to finish the check, short enough that an old link is useless. */
export const LINK_VALID_MS = 15 * 60_000;

/** The web server refuses address parts over 100 characters, so everything here is written compactly. */
const pack = (id: string | number) => BigInt(id).toString(36);
const unpack = (part: string) => [...part].reduce((sum, c) => sum * 36n + BigInt(parseInt(c, 36)), 0n).toString();

const sign = (payload: string) =>
  crypto
    .createHmac('sha256', loadEnv().sessionSecret)
    .update(`join-verification:${payload}`)
    .digest()
    .subarray(0, 16)
    .toString('base64url');

/** A link only the member it was made for receives. It needs no login and nothing is stored. */
export function createVerificationToken(guildId: string, userId: string, now = Date.now()): string {
  const payload = [guildId, userId, now + LINK_VALID_MS].map(pack).join('.');
  return `${payload}.${sign(payload)}`;
}

export function readVerificationToken(token: string, now = Date.now()): { guildId: string; userId: string } | null {
  const match = /^((?:[0-9a-z]{1,16}\.){2}[0-9a-z]{1,16})\.([\w-]{22})$/.exec(token);
  if (!match) return null;
  const [, payload, signature] = match as unknown as [string, string, string];
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  const [guildId, userId, expiresAt] = payload.split('.').map(unpack) as [string, string, string];
  return Number(expiresAt) > now ? { guildId, userId } : null;
}
