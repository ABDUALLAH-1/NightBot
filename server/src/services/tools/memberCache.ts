/** Keeps one server's rows in memory, so a message never costs a database read. */
export function perGuild<V>(load: (guildId: string) => Promise<Array<[string, V]>>) {
  const cache = new Map<string, Promise<Map<string, V>>>();
  const get = (guildId: string): Promise<Map<string, V>> => {
    let found = cache.get(guildId);
    if (!found) {
      found = load(guildId).then((rows) => new Map(rows));
      // A failed read is not remembered as "nothing".
      found.catch(() => cache.delete(guildId));
      cache.set(guildId, found);
    }
    return found;
  };
  return { get, forget: (guildId: string) => cache.delete(guildId) };
}
