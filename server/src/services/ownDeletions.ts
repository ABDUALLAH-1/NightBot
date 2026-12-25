const REMEMBER_MS = 60_000;
const own = new Map<string, number>();

/** Call before NightBot deletes a member's message, so the deletion is not blamed on the member. */
export function markOwnDeletion(messageId: string, now = Date.now()): void {
  for (const [id, at] of own) if (now - at > REMEMBER_MS) own.delete(id);
  own.set(messageId, now);
}

export function isOwnDeletion(messageId: string, now = Date.now()): boolean {
  const at = own.get(messageId);
  return at !== undefined && now - at <= REMEMBER_MS;
}
