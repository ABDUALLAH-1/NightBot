export type PaletteSearchMode = 'all' | 'servers' | 'actions' | 'plugins' | 'settings' | 'docs';

export interface ParsedPaletteQuery {
  mode: PaletteSearchMode;
  query: string;
}

export function parsePaletteQuery(rawInput: string): ParsedPaletteQuery {
  const trimmed = rawInput.trimStart();
  const prefix = trimmed[0];

  if (prefix === '*') return { mode: 'servers', query: trimmed.slice(1).trim() };
  if (prefix === '>') return { mode: 'actions', query: trimmed.slice(1).trim() };
  if (prefix === '/') return { mode: 'plugins', query: trimmed.slice(1).trim() };
  if (prefix === '#') return { mode: 'settings', query: trimmed.slice(1).trim() };
  if (prefix === '?') return { mode: 'docs', query: trimmed.slice(1).trim() };

  return { mode: 'all', query: trimmed.trim() };
}
