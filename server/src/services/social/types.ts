export interface Video {
  id: string;
  title: string;
  url: string;
  publishedAt: number;
}

export interface Stream {
  /** Differs from one stream to the next. */
  id: string;
  title: string;
  category: string;
  startedAt: number;
  thumbnailUrl: string | null;
}

export interface FoundAccount {
  accountId: string;
  name: string;
  url: string;
}

/** Live status by account id. An account that is missing from the map is not known, which is not "offline". */
export type LiveStatus = Map<string, Stream | null>;

export const chunks = <T>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** The name or id in what staff typed: a name, "@name", or a link to the profile. */
export function nameFrom(input: string, hosts: string[]): string | null {
  const text = input.trim().replace(/\/+$/, '');
  const link = /^(?:https?:\/\/)?(?:www\.|m\.)?([\w.-]+\.\w+)\/(.+)$/i.exec(text);
  if (!link) return /\s|\//.test(text) ? null : text.replace(/^@/, '') || null;
  if (!hosts.includes(link[1]!.toLowerCase())) return null;
  const parts = link[2]!.split(/[?#]/)[0]!.split('/');
  const part = parts[0] === 'channel' || parts[0] === 'c' || parts[0] === 'user' ? parts[1] : parts[0];
  return part?.replace(/^@/, '') || null;
}
