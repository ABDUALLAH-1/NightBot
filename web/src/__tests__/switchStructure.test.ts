import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('..', import.meta.url));

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : tsxFiles(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

// HeroUI v3: only Switch.Content is clickable, so a Switch.Control outside it renders but never toggles.
describe('HeroUI switches', () => {
  it('nest every Switch.Control inside Switch.Content', () => {
    const misplaced: string[] = [];
    for (const file of tsxFiles(SRC)) {
      const source = readFileSync(file, 'utf8');
      let depth = 0;
      for (const match of source.matchAll(/<(\/?)Switch\.(Content|Control)\b/g)) {
        const [, closing, part] = match;
        if (part === 'Content') depth += closing ? -1 : 1;
        else if (!closing && depth === 0) misplaced.push(`${file.slice(SRC.length)} @${match.index}`);
      }
    }
    expect(misplaced).toEqual([]);
  });
});
