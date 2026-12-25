import type { GuildTextBasedChannel, Message } from 'discord.js';
import { languageOf, tr, type HasLanguage } from '../i18n/index.js';

export interface TranscriptMessage {
  authorId: string;
  authorName: string;
  bot: boolean;
  at: number;
  edited: boolean;
  content: string;
  /** Text outside the message itself: embeds, message layouts, stickers. */
  extras: string[];
  files: Array<{ name: string; size: number }>;
}

export interface TranscriptInfo {
  title: string;
  server: string;
  /** Lines at the top, such as "Opened by: sara". */
  facts: Array<[label: string, value: string]>;
  /** Names of members, channels and roles by id, to write instead of Discord's codes. */
  names: { get: (id: string) => string | undefined };
}

const PAGE = 100;
/** Far more than a normal Ticket. It keeps one Ticket from using up the memory of the bot. */
const MAX_MESSAGES = 5000;
/** Discord refuses files over 10 MB. */
const MAX_BYTES = 7 * 1024 * 1024;

interface RawComponent {
  type?: number;
  content?: string;
  components?: RawComponent[];
}
const TEXT_DISPLAY = 10;

/** The text in "Components V2" messages, which have no normal content. */
function layoutTexts(components: RawComponent[]): string[] {
  return components.flatMap((c) => [
    ...(c.type === TEXT_DISPLAY && c.content ? [c.content] : []),
    ...layoutTexts(c.components ?? []),
  ]);
}

const isEmpty = (m: TranscriptMessage) => !m.content && m.extras.length === 0 && m.files.length === 0;

export function saveMessage(message: Message): TranscriptMessage {
  const embeds = message.embeds.map((e) =>
    [e.title, e.description, ...e.fields.map((f) => `${f.name}: ${f.value}`)].filter(Boolean).join('\n')
  );
  const layouts = layoutTexts(message.components.map((c) => c.toJSON() as RawComponent));
  return {
    authorId: message.author.id,
    authorName: message.member?.displayName ?? message.author.username,
    bot: message.author.bot,
    at: message.createdTimestamp,
    edited: message.editedTimestamp !== null,
    content: message.content,
    extras: [...embeds, ...layouts, ...[...message.stickers.values()].map((s) => `:${s.name}:`)].filter(Boolean),
    files: [...message.attachments.values()].map((a) => ({ name: a.name, size: a.size })),
  };
}

/** Reads a channel from the newest message back. `complete` is false when it was too long to read to the start. */
export async function collectMessages(
  channel: GuildTextBasedChannel
): Promise<{ messages: TranscriptMessage[]; complete: boolean }> {
  const messages: TranscriptMessage[] = [];
  let before: string | undefined;
  while (messages.length < MAX_MESSAGES) {
    // Without `cache: false` discord.js would hold on to every one of them.
    const page = [...(await channel.messages.fetch({ limit: PAGE, before, cache: false })).values()];
    // Joins, pins and a reply that is still loading have no text.
    messages.push(...page.map(saveMessage).filter((m) => !isEmpty(m)));
    before = page.at(-1)?.id;
    if (page.length < PAGE) return { messages: messages.reverse(), complete: true };
  }
  return { messages: messages.reverse(), complete: false };
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

/** "2026-12-25 09:30", in UTC: the file is read by people in different places. */
const time = (at: number) => {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 16).replace('T', ' ');
};

const DISCORD_CODE = /<(?:(@!?|@&|#)(\d{17,21})|a?:(\w+):\d+|t:(-?\d{1,12})(?::\w)?)>/g;

function plainNames(text: string, names: TranscriptInfo['names']): string {
  return text.replace(DISCORD_CODE, (_code, kind?: string, id?: string, emoji?: string, seconds?: string) => {
    if (emoji) return `:${emoji}:`;
    if (seconds) return time(Number(seconds) * 1000);
    return `${kind === '#' ? '#' : '@'}${names.get(id!) ?? id}`;
  });
}

/** Everything is escaped first; the only HTML added afterwards is bold text and links to http and https addresses. */
function textToHtml(text: string, names: TranscriptInfo['names']): string {
  return plainNames(text, names)
    .split(/(https?:\/\/[^\s<>"']+)/g)
    .map((part, i) => {
      const safe = escapeHtml(part);
      if (i % 2 === 1) return `<a href="${safe}" rel="noreferrer noopener">${safe}</a>`;
      return safe.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
    })
    .join('');
}

const fileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const STYLE = `body{margin:0;background:#0b0b0d;color:#e4e4e7;font:15px/1.5 system-ui,sans-serif}
main{max-width:820px;margin:auto;padding:24px 16px}h1{font-size:22px;margin:0}header p,time,.note{color:#a1a1aa;font-size:13px}
dl{display:grid;grid-template-columns:auto 1fr;gap:2px 16px;font-size:14px}dt{color:#a1a1aa}dd{margin:0}
article{border-top:1px solid #27272a;padding:10px 0}.bot{color:#60a5fa}
.text{white-space:pre-wrap;overflow-wrap:anywhere}.extra{border-inline-start:3px solid #3b82f6;padding-inline-start:10px;margin-top:6px}
a{color:#60a5fa}bdi{unicode-bidi:isolate}`;

/**
 * One file that works on its own. Its content policy blocks scripts, pictures and everything else from
 * the internet, so opening it is safe and tells nobody that it was opened.
 */
export function renderTranscript(
  cfg: HasLanguage,
  info: TranscriptInfo,
  messages: TranscriptMessage[],
  complete = true
): Buffer {
  const { names } = info;
  const block = (message: TranscriptMessage) => {
    const parts = [
      message.content && `<div class="text" dir="auto">${textToHtml(message.content, names)}</div>`,
      ...message.extras.map((t) => `<div class="text extra" dir="auto">${textToHtml(t, names)}</div>`),
      ...message.files.map((f) => `<div class="note">📎 <bdi>${escapeHtml(f.name)}</bdi> (${fileSize(f.size)})</div>`),
    ];
    const edited = message.edited ? ` · ${escapeHtml(tr(cfg, 'edited'))}` : '';
    return `<article><b${message.bot ? ' class="bot"' : ''}><bdi>${escapeHtml(message.authorName)}</bdi></b> <time>${time(message.at)}${edited}</time>${parts.filter(Boolean).join('')}</article>`;
  };

  // From the newest back, so a file that gets too big loses the oldest part.
  const blocks: string[] = [];
  let bytes = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const html = block(messages[i]!);
    bytes += Buffer.byteLength(html);
    if (bytes > MAX_BYTES) break;
    blocks.push(html);
  }
  const cut = !complete || blocks.length < messages.length;

  const language = languageOf(cfg);
  const facts = info.facts.map(
    ([label, value]) => `<dt>${escapeHtml(label)}</dt><dd dir="auto">${escapeHtml(value)}</dd>`
  );
  const notes = [
    tr(cfg, 'All times are UTC. Files are listed by name only.'),
    ...(cut ? [tr(cfg, 'This conversation was very long, so the older messages are missing.')] : []),
  ];
  return Buffer.from(
    `<!doctype html><html lang="${language}" dir="${language === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">` +
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">` +
      `<meta name="viewport" content="width=device-width"><title>${escapeHtml(info.title)}</title><style>${STYLE}</style></head>` +
      `<body><main><header><h1 dir="auto">${escapeHtml(info.title)}</h1><p dir="auto">${escapeHtml(info.server)}</p><dl>${facts.join('')}</dl>` +
      `${notes.map((n) => `<p>${escapeHtml(n)}</p>`).join('')}</header>${blocks.reverse().join('\n')}</main></body></html>`
  );
}
