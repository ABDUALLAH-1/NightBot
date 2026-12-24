import { RobloxLinkModel } from '../db/models/Community.js';
import {
  bioContainsVerificationCode,
  generateVerificationCode,
  lookupRobloxUserByUsername,
  type RobloxPublicProfile,
} from './robloxService.js';

/** A member proving they own a Roblox account, started from Discord or from the website. */
export interface PendingVerification {
  code: string;
  robloxUserId: number;
  robloxUsername: string;
  issuedAt: number;
}

export interface RobloxLinkRecord {
  discordUserId: string;
  robloxUserId: number;
  robloxUsername: string;
  robloxCreatedAtMs: number | null;
  verifiedAt: Date;
}

export const VERIFICATION_TTL_MS = 15 * 60_000;
const MAX_PENDING = 5_000;
const pending = new Map<string, PendingVerification>();

const sweep = setInterval(() => {
  for (const userId of [...pending.keys()]) getPendingVerification(userId);
}, 5 * 60_000);
sweep.unref?.();

export function getPendingVerification(userId: string): PendingVerification | undefined {
  const entry = pending.get(userId);
  if (entry && Date.now() - entry.issuedAt > VERIFICATION_TTL_MS) {
    pending.delete(userId);
    return undefined;
  }
  return entry;
}

export function cancelVerification(userId: string): void {
  pending.delete(userId);
}

export async function startVerification(
  userId: string,
  username: string
): Promise<{ ok: true; code: string; profile: RobloxPublicProfile } | { ok: false; error: 'NOT_FOUND' | 'BUSY' }> {
  const profile = await lookupRobloxUserByUsername(username.trim());
  if (!profile) return { ok: false, error: 'NOT_FOUND' };
  if (pending.size >= MAX_PENDING && !pending.has(userId)) return { ok: false, error: 'BUSY' };
  const code = generateVerificationCode();
  pending.set(userId, { code, robloxUserId: profile.id, robloxUsername: profile.name, issuedAt: Date.now() });
  return { ok: true, code, profile };
}

/** Stores the Roblox Link. Used after a finished verification and by the admin bypass. */
export async function saveRobloxLink(discordUserId: string, profile: RobloxPublicProfile): Promise<RobloxLinkRecord> {
  const link: RobloxLinkRecord = {
    discordUserId,
    robloxUserId: profile.id,
    robloxUsername: profile.name,
    robloxCreatedAtMs: Date.parse(profile.created) || null,
    verifiedAt: new Date(),
  };
  await RobloxLinkModel.findOneAndUpdate({ discordUserId }, link, { upsert: true, returnDocument: 'after' }).lean();
  return link;
}

export async function confirmVerification(
  userId: string
): Promise<
  | { ok: true; link: RobloxLinkRecord }
  | { ok: false; error: 'NOTHING_PENDING' }
  | { ok: false; error: 'CODE_NOT_FOUND'; code: string }
> {
  const entry = getPendingVerification(userId);
  if (!entry) return { ok: false, error: 'NOTHING_PENDING' };
  const profile = await lookupRobloxUserByUsername(entry.robloxUsername);
  // The name could have moved to another account since the code was given out.
  if (!profile || profile.id !== entry.robloxUserId || !bioContainsVerificationCode(profile.description, entry.code)) {
    return { ok: false, error: 'CODE_NOT_FOUND', code: entry.code };
  }
  pending.delete(userId);
  return { ok: true, link: await saveRobloxLink(userId, profile) };
}
