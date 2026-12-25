import { describe, expect, it } from 'vitest';
import {
  collectMessages,
  renderTranscript,
  saveMessage,
  type TranscriptInfo,
  type TranscriptMessage,
} from '../services/transcript.js';

const en = { core: { language: 'en' as const } };
const ar = { core: { language: 'ar' as const } };
const info: TranscriptInfo = {
  title: 'Ticket #7: Support',
  server: 'Night Town',
  facts: [['Opened by', 'sara']],
  names: new Map([
    ['222222222222222222', 'sara'],
    ['333333333333333333', 'general'],
    ['444444444444444444', 'Moderator'],
  ]),
};
const message = (over: Partial<TranscriptMessage> = {}): TranscriptMessage => ({
  authorId: '222222222222222222',
  authorName: 'sara',
  bot: false,
  at: Date.UTC(2026, 11, 25, 9, 30),
  edited: false,
  content: 'hello',
  extras: [],
  files: [],
  ...over,
});
const render = (messages: TranscriptMessage[], cfg: typeof en | typeof ar = en, over: Partial<TranscriptInfo> = {}) =>
  renderTranscript(cfg, { ...info, ...over }, messages).toString('utf8');

describe('the Transcript file', () => {
  it('shows who wrote what and when', () => {
    const html = render([message(), message({ authorName: 'NightBot', bot: true, content: 'Hi sara' })]);
    expect(html).toContain('Ticket #7: Support');
    expect(html).toContain('sara');
    expect(html).toContain('Hi sara');
    expect(html).toContain('2026-12-25 09:30');
  });

  it('never runs or loads anything a member wrote', () => {
    const attack = '<script>alert(1)</script><img src=x onerror=alert(1)>"\'&';
    const html = render([
      message({ content: attack, authorName: attack, extras: [attack], files: [{ name: attack, size: 10 }] }),
    ]);
    expect(html).not.toMatch(/<script|<img|onerror=alert\(1\)>(?!&)/i);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain(`default-src 'none'`);
    const title = render([], en, { title: '</title><script>x</script>', server: '<b>', facts: [['<i>', '<u>']] });
    expect(title).not.toMatch(/<script|<b>|<i>|<u>/);
  });

  it('shows bold text, which NightBot uses for the questions', () => {
    const html = render([message({ content: '**Which <role>?** a * b ** c' })]);
    expect(html).toContain('<b>Which &lt;role&gt;?</b> a * b ** c');
  });

  it('only links to real web addresses', () => {
    const html = render([message({ content: 'see https://example.com/a?b=1&c="x" or javascript:alert(1)' })]);
    expect(html).toContain('<a href="https://example.com/a?b=1&amp;c=" rel="noreferrer noopener">');
    expect(html).not.toContain('href="javascript');
  });

  it('writes names instead of Discord codes', () => {
    const html = render([
      message({
        content:
          '<@222222222222222222> <@!222222222222222222> <#333333333333333333> <@&444444444444444444> <:wave:555555555555555555> <@999999999999999999> <t:0:R>',
      }),
    ]);
    expect(html).toContain('@sara @sara #general @Moderator :wave: @999999999999999999 1970-01-01 00:00');
  });

  it('is written from right to left in Arabic, with every message in its own direction', () => {
    const html = render([message({ content: 'مرحبا' })], ar);
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain('dir="auto"');
    expect(html).toContain('مرحبا');
  });

  it('leaves out the oldest messages when the file would be too big for Discord, and says so', () => {
    const long = 'x'.repeat(2000);
    const messages = Array.from({ length: 5000 }, (_, i) => message({ content: `${i}-${long}` }));
    const file = renderTranscript(en, info, messages);
    expect(file.length).toBeLessThan(8 * 1024 * 1024);
    const html = file.toString('utf8');
    expect(html).toContain('4999-xxx');
    expect(html).not.toContain('>0-xxx');
    expect(html).toContain('older messages are missing');
  });
});

/** A message as discord.js gives it, with only what the Transcript reads. */
const discordMessage = (id: number, over: Record<string, unknown> = {}) => ({
  id: String(id),
  author: { id: '1', username: 'user', bot: false },
  member: { displayName: 'Nick' },
  createdTimestamp: id,
  editedTimestamp: null,
  content: `m${id}`,
  embeds: [],
  attachments: new Map(),
  stickers: new Map(),
  components: [],
  ...over,
});

describe('collecting the messages', () => {
  it('reads all pages, oldest first, without keeping them in memory twice', async () => {
    const all = Array.from({ length: 250 }, (_, i) => discordMessage(1000 + i));
    const calls: unknown[] = [];
    const channel = {
      messages: {
        fetch: async ({ limit, before, cache }: { limit: number; before?: string; cache: boolean }) => {
          calls.push(cache);
          const older = all.filter((m) => !before || Number(m.id) < Number(before)).reverse();
          return new Map(older.slice(0, limit).map((m) => [m.id, m]));
        },
      },
    };
    const { messages, complete } = await collectMessages(channel as never);
    expect(messages).toHaveLength(250);
    expect(messages[0]!.content).toBe('m1000');
    expect(messages.at(-1)!.content).toBe('m1249');
    expect(complete).toBe(true);
    expect(calls).toEqual([false, false, false]);
  });

  it('keeps embeds, files, stickers, and the text of newer message layouts', () => {
    const saved = saveMessage(
      discordMessage(1, {
        content: '',
        editedTimestamp: 5,
        embeds: [{ title: 'Order', description: 'Two items', fields: [{ name: 'Size', value: 'L' }] }],
        attachments: new Map([['a', { name: 'photo.png', size: 2048 }]]),
        stickers: new Map([['s', { name: 'Wave' }]]),
        components: [
          { toJSON: () => ({ type: 17, components: [{ type: 10, content: 'From a container' }, { type: 14 }] }) },
        ],
      }) as never
    );
    expect(saved).toMatchObject({ authorName: 'Nick', edited: true, files: [{ name: 'photo.png', size: 2048 }] });
    expect(saved.extras).toEqual(['Order\nTwo items\nSize: L', 'From a container', ':Wave:']);
  });
});
