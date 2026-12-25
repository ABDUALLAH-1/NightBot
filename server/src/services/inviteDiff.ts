export interface KnownInvite {
  uses: number;
  /** 0 or null: no limit. */
  maxUses: number | null;
  inviterId: string | null;
  /** Set when it was just deleted. An invite on its last use is deleted by Discord as it is used. */
  deletedAt?: number;
}

export interface UsedInvite {
  code: string;
  inviterId: string | null;
}

const JUST_DELETED_MS = 10_000;

/**
 * Discord does not say which invite someone used, so the number of uses before and after is compared.
 * Several people may have joined in between; then an invite is listed once for each use.
 */
export function findUsedInvites(
  before: ReadonlyMap<string, KnownInvite>,
  after: ReadonlyMap<string, KnownInvite>,
  now = Date.now()
): UsedInvite[] {
  const used: UsedInvite[] = [];
  for (const [code, { uses, inviterId }] of after) {
    const more = uses - (before.get(code)?.uses ?? 0);
    for (let i = 0; i < more; i++) used.push({ code, inviterId });
  }
  for (const [code, { uses, maxUses, inviterId, deletedAt }] of before) {
    if (after.has(code) || !maxUses || uses !== maxUses - 1) continue;
    if (deletedAt === undefined || now - deletedAt < JUST_DELETED_MS) used.push({ code, inviterId });
  }
  return used;
}
