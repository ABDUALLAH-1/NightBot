import crypto from 'node:crypto';
import { loadEnv } from '../config/env.js';
import { UserSessionModel } from '../db/models/System.js';

// Stored form: enc:v1:<iv>.<tag>.<ciphertext>, each part base64url.
const PREFIX = 'enc:v1:';
const IV_BYTES = 12;
const TAG_BYTES = 16;

let cachedKey: { secret: string; key: Buffer } | null = null;

function encryptionKey(): Buffer {
  const secret = loadEnv().sessionSecret;
  if (cachedKey?.secret !== secret) {
    const key = Buffer.from(crypto.hkdfSync('sha256', secret, 'nightbot', 'oauth-token-encryption:v1', 32));
    cachedKey = { secret, key };
  }
  return cachedKey.key;
}

export function isEncryptedToken(value: string): boolean {
  return value.startsWith(PREFIX);
}

/** Encrypts a Discord OAuth token. It can only be decrypted again for the same session id. */
export function encryptToken(plain: string, sessionId: string): string {
  if (!plain) return '';
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(sessionId));
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return PREFIX + [iv, cipher.getAuthTag(), body].map((part) => part.toString('base64url')).join('.');
}

/**
 * Returns the token, or null when it cannot be read (tampered, another session's, or SESSION_SECRET changed).
 * Values stored before encryption was added are returned as they are.
 */
export function decryptToken(stored: string, sessionId: string): string | null {
  if (!isEncryptedToken(stored)) return stored;
  try {
    const [iv, tag, body] = stored
      .slice(PREFIX.length)
      .split('.')
      .map((part) => Buffer.from(part, 'base64url'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(sessionId));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Encrypts tokens that were stored in plain text by earlier versions. Returns how many sessions changed. */
export async function encryptStoredSessionTokens(): Promise<number> {
  const plain = { $nin: ['', null], $not: /^enc:v1:/ };
  const sessions = await UserSessionModel.find({ $or: [{ accessToken: plain }, { refreshToken: plain }] })
    .select('accessToken refreshToken')
    .lean<Array<{ _id: string; accessToken: string; refreshToken?: string }>>();

  let changed = 0;
  for (const session of sessions) {
    const current: Record<string, string> = {};
    const encrypted: Record<string, string> = {};
    for (const field of ['accessToken', 'refreshToken'] as const) {
      const value = session[field];
      if (value && !isEncryptedToken(value)) {
        current[field] = value;
        encrypted[field] = encryptToken(value, session._id);
      }
    }
    if (Object.keys(encrypted).length === 0) continue;
    // Matching on the old values keeps a concurrent change safe; auto-rejoin sorts by updatedAt, so leave it alone.
    const res = await UserSessionModel.updateOne(
      { _id: session._id, ...current },
      { $set: encrypted },
      { timestamps: false }
    );
    changed += res.modifiedCount;
  }
  return changed;
}
