/* eslint-disable @typescript-eslint/no-explicit-any -- a small in-memory stand-in for a mongoose model */

const same = (a: any, b: any) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b);

export const matches = (doc: any, filter: any): boolean =>
  Object.entries(filter).every(([key, want]: [string, any]) => {
    const value = doc[key] ?? null;
    if (want && typeof want === 'object' && !(want instanceof Date) && !('toHexString' in want)) {
      return Object.entries<any>(want).every(([op, arg]) => {
        if (op === '$in') return arg.some((x: any) => same(x, value));
        if (op === '$nin') return !arg.some((x: any) => same(x, value));
        if (op === '$ne') return !same(value, arg);
        if (op === '$gt') return value !== null && value > arg;
        if (op === '$lte') return value !== null && value <= arg;
        throw new Error(`memoryModel does not know ${op}`);
      });
    }
    return same(value, want ?? null);
  });

const change = (doc: any, u: any) => {
  Object.assign(doc, structuredClone(u.$set ?? {}));
  for (const [key, by] of Object.entries<any>(u.$inc ?? {})) doc[key] = (doc[key] ?? 0) + by;
};

/** Keeps documents in `rows`. `unique` lists the fields that may not repeat together. */
export function memoryModel(rows: any[], defaults: () => any, unique: string[] = []) {
  let next = 1;
  const add = (doc: any) => {
    if (unique.length > 0 && rows.some((r) => unique.every((k) => same(r[k], doc[k])))) {
      throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
    }
    const made = { _id: String(next++).padStart(24, '0'), ...defaults(), ...structuredClone(doc) };
    rows.push(made);
    return made;
  };
  const query = (pick: () => any[], one = false): any => {
    let found = pick;
    const q: any = {
      sort: (by: Record<string, 1 | -1>) => {
        const before = found;
        found = () =>
          [...before()].sort((a, b) => {
            for (const [k, dir] of Object.entries(by)) if (a[k] !== b[k]) return (a[k] > b[k] ? 1 : -1) * dir;
            return 0;
          });
        return q;
      },
      skip: (n: number) => {
        const before = found;
        found = () => before().slice(n);
        return q;
      },
      limit: (n: number) => {
        const before = found;
        found = () => before().slice(0, n);
        return q;
      },
      select: () => q,
      lean: async () => structuredClone(one ? (found()[0] ?? null) : found()),
    };
    return q;
  };
  const updateMany = async (f: any, u: any) => {
    const hit = rows.filter((r) => matches(r, f));
    hit.forEach((r) => change(r, u));
    return { modifiedCount: hit.length, matchedCount: hit.length };
  };
  const remove = async (f: any, max = Infinity) => {
    const hit = rows.filter((r) => matches(r, f)).slice(0, max);
    for (const r of hit) rows.splice(rows.indexOf(r), 1);
    return { deletedCount: hit.length };
  };
  return {
    create: async (doc: any) => {
      const made = add(doc);
      return { toObject: () => structuredClone(made) };
    },
    insertMany: async (docs: any[]) => {
      let failed: any = null;
      for (const doc of docs) {
        try {
          add(doc);
        } catch (err) {
          failed = err;
        }
      }
      if (failed) throw failed;
    },
    find: (f: any) => query(() => rows.filter((r) => matches(r, f))),
    findOne: (f: any) => query(() => rows.filter((r) => matches(r, f)), true),
    findOneAndUpdate: (f: any, u: any) => {
      const hit = rows.find((r) => matches(r, f));
      if (hit) change(hit, u);
      return query(() => (hit ? [hit] : []), true);
    },
    findOneAndDelete: (f: any) => {
      const hit = rows.find((r) => matches(r, f));
      if (hit) rows.splice(rows.indexOf(hit), 1);
      return query(() => (hit ? [hit] : []), true);
    },
    updateOne: async (f: any, u: any, options: any = {}) => {
      const hit = rows.find((r) => matches(r, f));
      if (hit) change(hit, u);
      else if (options.upsert)
        return (add({ ...f, ...u.$setOnInsert, ...u.$set }), { upsertedCount: 1, modifiedCount: 0 });
      return { upsertedCount: 0, modifiedCount: hit ? 1 : 0, matchedCount: hit ? 1 : 0 };
    },
    updateMany,
    countDocuments: async (f: any) => rows.filter((r) => matches(r, f)).length,
    deleteOne: (f: any) => remove(f, 1),
    deleteMany: (f: any) => remove(f),
    /** Only counts by one field, which is all the services use. */
    aggregate: async ([{ $match }, { $group }]: any[]) => {
      const field = $group._id.slice(1);
      const counts = new Map<string, number>();
      for (const r of rows.filter((x) => matches(x, $match))) counts.set(r[field], (counts.get(r[field]) ?? 0) + 1);
      return [...counts].map(([_id, count]) => ({ _id, count }));
    },
  };
}
