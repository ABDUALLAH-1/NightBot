import { ACCOUNT_ID } from '@nightbot/shared';
import { getText, ServiceError } from './http.js';
import { nameFrom, type FoundAccount, type Video } from './types.js';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const decode = (text: string) =>
  text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, code: string) => {
    if (code[0] !== '#') return ENTITIES[code] ?? whole;
    const number = code[1] === 'x' ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return Number.isInteger(number) && number <= 0x10ffff ? String.fromCodePoint(number) : whole;
  });

const tag = (xml: string, name: string) => decode(new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? '').trim();

/** Reads a channel's public feed: its name and its latest videos, newest first. */
export function parseFeed(xml: string): { name: string; videos: Video[] } {
  if (!/<feed[\s>]/.test(xml)) throw new ServiceError('YouTube did not send a feed');
  const [head = '', ...entries] = xml.split('<entry>');
  const videos = entries.flatMap((entry) => {
    const id = tag(entry, 'yt:videoId');
    const publishedAt = Date.parse(tag(entry, 'published'));
    if (!/^[\w-]{11}$/.test(id) || Number.isNaN(publishedAt)) return [];
    return [{ id, title: tag(entry, 'title'), url: `https://www.youtube.com/watch?v=${id}`, publishedAt }];
  });
  return { name: tag(head, 'title'), videos };
}

export const readFeed = async (channelId: string) => {
  if (!ACCOUNT_ID.youtube.test(channelId)) throw new ServiceError('Not a YouTube channel id');
  return parseFeed(await getText(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`));
};

/** Accepts a channel id, an "@handle", or a link to the channel. */
export async function findChannel(input: string): Promise<FoundAccount | null> {
  const name = nameFrom(input, ['youtube.com']);
  if (!name) return null;
  let channelId: string | undefined = ACCOUNT_ID.youtube.test(name) ? name : undefined;
  if (!channelId) {
    if (!/^[\p{L}\p{N}_.·-]{1,60}$/u.test(name)) return null;
    // Without this cookie, servers in Europe are sent to a consent page instead.
    const page = await getText(`https://www.youtube.com/@${encodeURIComponent(name)}`, {
      headers: { Cookie: 'SOCS=CAI', 'Accept-Language': 'en' },
    }).catch((err) => {
      if (err instanceof ServiceError && err.status === 404) return '';
      throw err;
    });
    channelId = /(?:channel_id=|<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/)(UC[\w-]{22})/.exec(
      page
    )?.[1];
  }
  if (!channelId) return null;
  const feed = await readFeed(channelId);
  return { accountId: channelId, name: feed.name || name, url: `https://www.youtube.com/channel/${channelId}` };
}
