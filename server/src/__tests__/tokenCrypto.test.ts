import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserSessionModel } from '../db/models/System.js';
import { decryptToken, encryptStoredSessionTokens, encryptToken, isEncryptedToken } from '../services/tokenCrypto.js';
import { resolveOptionalAuthUser } from '../api/middleware/auth.js';

const SECRET_A = 'a'.repeat(48);
const SECRET_B = 'b'.repeat(48);

describe('OAuth token encryption', () => {
  beforeEach(() => {
    vi.stubEnv('SESSION_SECRET', SECRET_A);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('round-trips a token without leaking it, with a fresh IV each time', () => {
    const one = encryptToken('discord-token', 'sess-1');
    const two = encryptToken('discord-token', 'sess-1');
    expect(isEncryptedToken(one)).toBe(true);
    expect(one).not.toContain('discord-token');
    expect(one).not.toBe(two);
    expect(decryptToken(one, 'sess-1')).toBe('discord-token');
  });

  it('refuses a token copied to another session, tampered with, or encrypted under another secret', () => {
    const stored = encryptToken('discord-token', 'sess-1');
    expect(decryptToken(stored, 'sess-2')).toBeNull();
    const [head, tag, body] = stored.split('.');
    const flipped = Buffer.from(body, 'base64url');
    flipped[0] ^= 1;
    expect(decryptToken([head, tag, flipped.toString('base64url')].join('.'), 'sess-1')).toBeNull();
    expect(decryptToken('enc:v1:garbage', 'sess-1')).toBeNull();
    vi.stubEnv('SESSION_SECRET', SECRET_B);
    expect(decryptToken(stored, 'sess-1')).toBeNull();
  });

  it('refuses a truncated authentication tag', () => {
    const [head, tag, body] = encryptToken('discord-token', 'sess-1').split('.');
    const short = Buffer.from(tag, 'base64url').subarray(0, 4).toString('base64url');
    expect(decryptToken([head, short, body].join('.'), 'sess-1')).toBeNull();
  });

  it('still reads tokens stored before encryption, and keeps empty values empty', () => {
    expect(decryptToken('legacy-plain', 'sess-1')).toBe('legacy-plain');
    expect(encryptToken('', 'sess-1')).toBe('');
  });

  it('treats a session with an unreadable token as logged out', async () => {
    const session = { _id: 'sess-1', userId: 'u', username: 'n', expiresAt: new Date(Date.now() + 60_000) };
    const findById = vi.spyOn(UserSessionModel, 'findById');
    const req = { cookies: { nb_session: 'sess-1' }, headers: {} } as never;

    findById.mockReturnValue({
      lean: async () => ({ ...session, accessToken: encryptToken('tok', 'sess-1') }),
    } as never);
    expect((await resolveOptionalAuthUser(req))?.accessToken).toBe('tok');

    findById.mockReturnValue({
      lean: async () => ({ ...session, accessToken: encryptToken('tok', 'other') }),
    } as never);
    expect(await resolveOptionalAuthUser(req)).toBeUndefined();
  });

  it('upgrades stored plaintext tokens and leaves encrypted ones alone', async () => {
    const done = encryptToken('done', 's2');
    const rows = [
      { _id: 's1', accessToken: 'plain-access', refreshToken: 'plain-refresh' },
      { _id: 's2', accessToken: done, refreshToken: '' },
      { _id: 's3', accessToken: encryptToken('x', 's3'), refreshToken: 'plain-refresh-3' },
    ];
    vi.spyOn(UserSessionModel, 'find').mockReturnValue({ select: () => ({ lean: async () => rows }) } as never);
    const updateOne = vi.spyOn(UserSessionModel, 'updateOne').mockResolvedValue({ modifiedCount: 1 } as never);

    expect(await encryptStoredSessionTokens()).toBe(2);
    expect(updateOne).toHaveBeenCalledTimes(2);
    const [filter, update, options] = updateOne.mock.calls[0] as unknown as [
      Record<string, string>,
      { $set: Record<string, string> },
      { timestamps: boolean },
    ];
    expect(filter).toEqual({ _id: 's1', accessToken: 'plain-access', refreshToken: 'plain-refresh' });
    expect(decryptToken(update.$set.accessToken, 's1')).toBe('plain-access');
    expect(decryptToken(update.$set.refreshToken, 's1')).toBe('plain-refresh');
    expect(options.timestamps).toBe(false);
  });
});
