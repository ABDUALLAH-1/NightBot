export interface CountedAction<Kind extends string> {
  kind: Kind;
  at: number;
  count: number;
}

/** Counts what each person did in the last moments. Kept in memory: it only matters while it happens. */
export class ActionLimiter<Kind extends string> {
  private readonly byPerson = new Map<string, Array<CountedAction<Kind>>>();

  /** Adds an action and returns everything this person did inside the window. */
  record(person: string, kind: Kind, count: number, windowMs: number, now = Date.now()): Array<CountedAction<Kind>> {
    const recent = (this.byPerson.get(person) ?? []).filter((a) => now - a.at < windowMs);
    recent.push({ kind, at: now, count });
    this.byPerson.set(person, recent);
    return recent;
  }

  forget(person: string): void {
    this.byPerson.delete(person);
  }

  /** Drops people who did nothing for a while. */
  prune(maxAgeMs: number, now = Date.now()): void {
    for (const [person, actions] of this.byPerson) {
      if (actions.every((a) => now - a.at >= maxAgeMs)) this.byPerson.delete(person);
    }
  }
}
