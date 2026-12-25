/**
 * Body for saving a plugin's settings. JSON drops `undefined`, so a picker that was cleared would
 * silently keep its old channel. Cleared settings are sent as null instead.
 */
export function buildSectionPatch<T extends object>(saved: T, data: T): Record<string, unknown> {
  const patch = { ...data } as Record<string, unknown>;
  for (const [key, before] of Object.entries(saved)) {
    if (before !== undefined && patch[key] === undefined) patch[key] = null;
  }
  return patch;
}
