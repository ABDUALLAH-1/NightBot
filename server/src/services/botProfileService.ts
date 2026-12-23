import dns from 'node:dns/promises';
import net from 'node:net';
import { Routes, type Client } from 'discord.js';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8_000;

/** True for loopback, private, link-local and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) return isPrivateAddress(lower.slice(7));
  return (
    lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')
  );
}

/**
 * Downloads an image from a public https URL and returns it as a data URI for the Discord API.
 * Refuses private/internal hosts (SSRF), non-images and files over 8 MB.
 */
export async function fetchImageAsDataUri(rawUrl: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('Image URL is not valid.');
  }
  if (url.protocol !== 'https:') throw new Error('Image URL must start with https://');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) {
    throw new Error('Image URL must be a public address.');
  }
  const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new Error('Image URL must be a public address.');
  }

  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Could not download image (HTTP ${res.status}).`);
  const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(type)) {
    throw new Error('Image must be PNG, JPEG, GIF or WebP.');
  }
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > MAX_IMAGE_BYTES) throw new Error('Image is larger than 8 MB.');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > MAX_IMAGE_BYTES) throw new Error('Image is larger than 8 MB.');
  return `data:${type};base64,${buf.toString('base64')}`;
}

/**
 * Sets NightBot's per-server avatar, banner and bio. `undefined` leaves a field unchanged,
 * an empty string resets it to the global profile. Failures are returned as warnings.
 */
export async function applyBotGuildProfile(
  client: Client,
  guildId: string,
  changes: { avatarUrl?: string; bannerUrl?: string; bio?: string }
): Promise<{ warnings: string[] }> {
  const warnings: string[] = [];
  const body: Record<string, string | null> = {};

  for (const [field, value] of [
    ['avatar', changes.avatarUrl],
    ['banner', changes.bannerUrl],
  ] as const) {
    if (value === undefined) continue;
    if (!value) {
      body[field] = null;
      continue;
    }
    try {
      body[field] = await fetchImageAsDataUri(value);
    } catch (err) {
      warnings.push(`Bot ${field}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (changes.bio !== undefined) body.bio = changes.bio ? changes.bio.slice(0, 190) : null;

  if (Object.keys(body).length === 0) return { warnings };
  try {
    await client.rest.patch(Routes.guildMember(guildId, '@me'), { body });
  } catch (err) {
    warnings.push(`Discord rejected the bot profile update: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { warnings };
}
