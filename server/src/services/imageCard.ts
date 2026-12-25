import { createRequire } from 'node:module';
import { CARD_SIZE, type ImageCardStyle } from '@nightbot/shared';
import type { SKRSContext2D } from '@napi-rs/canvas';
import { loadEnv } from '../config/env.js';
import { CardBackgroundModel, type CardBackgroundDoc } from '../db/models/Levels.js';
import { languageOf, tr, type HasLanguage } from '../i18n/index.js';
import { directionOf, drawableText, isolate } from './cardText.js';

type Library = typeof import('@napi-rs/canvas');

const { WIDTH, HEIGHT } = CARD_SIZE;
/** More than this at once, for example when many members join, and the rest go out without a card. */
const MAX_WAITING = 10;
/** What the picture library needs in memory once it is loaded. */
const LIBRARY_MB = 100;
const AVATAR_TIMEOUT_MS = 3_000;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const DISCORD_PICTURES = 'https://cdn.discordapp.com/';
const FONT = 'CardLatin, CardLatinExt, CardArabic';

let library: Library | null = null;
let libraryLoad: Promise<Library | null> | null = null;

/** Loads on the first card, so servers that never use one never pay for it. */
function loadLibrary(): Promise<Library | null> {
  libraryLoad ??= import('@napi-rs/canvas')
    .then((canvas) => {
      const { resolve } = createRequire(import.meta.url);
      for (const [subset, family] of [
        ['latin', 'CardLatin'],
        ['latin-ext', 'CardLatinExt'],
        ['arabic', 'CardArabic'],
      ]) {
        for (const weight of [400, 700]) {
          const file = resolve(`@fontsource/cairo/files/cairo-${subset}-${weight}-normal.woff`);
          canvas.GlobalFonts.registerFromPath(file, family, { weight });
        }
      }
      library = canvas;
      return canvas;
    })
    .catch((err) => {
      console.warn('[NightBot] Image cards are off, the picture library does not work here:', err);
      return null;
    });
  return libraryLoad;
}

/** A card is a bonus. When memory is short, text is sent instead of risking the whole bot. */
function memoryIsShort(): boolean {
  const usedMb = process.memoryUsage.rss() / 1024 / 1024;
  return usedMb + (library ? 0 : LIBRARY_MB) > loadEnv().cardMemoryLimitMb;
}

let waiting = 0;
let last: Promise<unknown> = Promise.resolve();

/** Draws one card at a time. Returns null when it cannot; callers always have a text to send instead. */
async function inTurn(draw: (canvas: Library) => Promise<Buffer>): Promise<Buffer | null> {
  if (waiting >= MAX_WAITING || memoryIsShort()) return null;
  waiting++;
  const turn = last.then(async () => {
    const canvas = await loadLibrary();
    return canvas ? draw(canvas) : null;
  });
  last = turn.catch(() => undefined);
  try {
    return await turn;
  } catch (err) {
    console.warn('[NightBot] Could not draw an image card:', err instanceof Error ? err.message : err);
    return null;
  } finally {
    waiting--;
  }
}

/** Only from Discord: the address comes from discord.js, never from something a person typed. */
async function loadAvatar(url: string | null): Promise<Buffer | null> {
  if (!url?.startsWith(DISCORD_PICTURES)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(AVATAR_TIMEOUT_MS) });
    if (!res.ok || Number(res.headers.get('content-length') ?? 0) > MAX_AVATAR_BYTES) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
}

async function loadBackground(guildId: string, id: string | null | undefined): Promise<Buffer | null> {
  if (!id) return null;
  const doc = await CardBackgroundModel.findOne({ _id: id, guildId })
    .lean<CardBackgroundDoc | null>()
    .catch(() => null);
  if (!doc) return null;
  // A lean query returns MongoDB's own Binary type instead of a Buffer.
  return Buffer.isBuffer(doc.data) ? doc.data : Buffer.from((doc.data as { buffer: Uint8Array }).buffer);
}

const withAlpha = (hex: string, alpha: number) =>
  `${hex}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')}`;

/** Writes text that always fits: first smaller, then cut off. */
function writeFitting(
  ctx: SKRSContext2D,
  text: string,
  at: { x: number; y: number; width: number; size: number; minSize: number; weight: 400 | 700 }
): void {
  let { size } = at;
  // Only the order of the letters; which side the text starts on stays as it is.
  ctx.direction = directionOf(text);
  const setFont = () => (ctx.font = `${at.weight} ${size}px ${FONT}`);
  setFont();
  while (size > at.minSize && ctx.measureText(text).width > at.width) {
    size -= 2;
    setFont();
  }
  let shown = text;
  while (shown.length > 1 && ctx.measureText(shown).width > at.width) {
    shown = `${[...shown.replace(/…$/, '')].slice(0, -1).join('').trimEnd()}…`;
  }
  ctx.fillText(shown, at.x, at.y);
}

interface CardBase {
  guildId: string;
  cfg: HasLanguage;
  style: ImageCardStyle;
  /** Already drawable (see cardText.ts). Its first letter stands in for a missing picture. */
  name: string;
  avatarUrl: string | null;
}

/** Where things go. In Arabic everything is mirrored: the picture is on the right and text runs to the left. */
interface Layout {
  ctx: SKRSContext2D;
  style: ImageCardStyle;
  /** Turns a distance from the edge where reading starts into a position from the left. */
  fromStart: (distance: number) => number;
  startAlign: 'left' | 'right';
  endAlign: 'left' | 'right';
}

const TEXT_START = 262;
const TEXT_END = WIDTH - 60;
const TEXT_WIDTH = TEXT_END - TEXT_START;

async function drawCard(base: CardBase, content: (layout: Layout) => void): Promise<Buffer | null> {
  const { style, cfg } = base;
  // Loaded before waiting for a turn, so one slow picture does not hold up every other card.
  const [avatar, background] = await Promise.all([
    loadAvatar(base.avatarUrl),
    loadBackground(base.guildId, style.backgroundId),
  ]);

  return inTurn(async ({ createCanvas, loadImage }) => {
    const rtl = languageOf(cfg) === 'ar';
    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext('2d');
    ctx.direction = rtl ? 'rtl' : 'ltr';
    const fromStart = (distance: number) => (rtl ? WIDTH - distance : distance);

    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    const picture = background && (await loadImage(background).catch(() => null));
    if (picture) ctx.drawImage(picture, 0, 0, WIDTH, HEIGHT);
    // Dark over a picture, so text stays readable whatever the picture is.
    ctx.fillStyle = picture ? 'rgba(0, 0, 0, 0.55)' : withAlpha(style.textColor, 0.07);
    ctx.beginPath();
    ctx.roundRect(24, 24, WIDTH - 48, HEIGHT - 48, 24);
    ctx.fill();

    const [centerX, centerY, radius] = [fromStart(141), HEIGHT / 2, 80];
    ctx.fillStyle = style.accentColor;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius + 6, 0, Math.PI * 2);
    ctx.fill();
    const face = avatar && (await loadImage(avatar).catch(() => null));
    if (face) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(face, centerX - radius, centerY - radius, radius * 2, radius * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = style.textColor;
      ctx.textAlign = 'center';
      ctx.font = `700 84px ${FONT}`;
      ctx.fillText([...base.name][0]?.toUpperCase() ?? '?', centerX, centerY + 28);
    }

    content({
      ctx,
      style,
      fromStart,
      startAlign: rtl ? 'right' : 'left',
      endAlign: rtl ? 'left' : 'right',
    });
    return canvas.encode('png');
  });
}

const formatNumber = (n: number) => n.toLocaleString('en-US');

export function renderLevelCard(
  input: CardBase & { level: number; rank: number; into: number; needed: number }
): Promise<Buffer | null> {
  const { cfg, level, rank, into, needed } = input;
  return drawCard(input, ({ ctx, style, fromStart, startAlign, endAlign }) => {
    ctx.fillStyle = style.accentColor;
    ctx.textAlign = endAlign;
    ctx.font = `700 34px ${FONT}`;
    const facts = [
      tr(cfg, 'Rank {number}', { number: isolate(`#${formatNumber(rank)}`) }),
      tr(cfg, 'Level {number}', { number: isolate(formatNumber(level)) }),
    ];
    ctx.fillText(facts.join('   '), fromStart(TEXT_END), 88);

    ctx.fillStyle = withAlpha(style.textColor, 0.75);
    ctx.font = `400 24px ${FONT}`;
    const progress = isolate(`${formatNumber(into)} / ${formatNumber(needed)} XP`);
    ctx.fillText(progress, fromStart(TEXT_END), 158);
    const taken = ctx.measureText(progress).width + 24;

    ctx.fillStyle = style.textColor;
    ctx.textAlign = startAlign;
    writeFitting(ctx, input.name, {
      x: fromStart(TEXT_START),
      y: 158,
      width: TEXT_WIDTH - taken,
      size: 40,
      minSize: 24,
      weight: 700,
    });

    const [barY, barHeight] = [184, 30];
    const bar = (width: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(Math.min(fromStart(TEXT_START), fromStart(TEXT_START + width)), barY, width, barHeight, 15);
      ctx.fill();
    };
    bar(TEXT_WIDTH, withAlpha(style.textColor, 0.18));
    // Never shorter than it is high, or the round ends would look broken.
    if (into > 0) bar(Math.max(barHeight, TEXT_WIDTH * Math.min(1, into / needed)), style.accentColor);
  });
}

export function renderWelcomeCard(input: CardBase & { title: string; subtitle: string }): Promise<Buffer | null> {
  const title = drawableText(input.title);
  const subtitle = drawableText(input.subtitle);
  return drawCard(input, ({ ctx, style, fromStart, startAlign }) => {
    ctx.textAlign = startAlign;
    ctx.fillStyle = style.textColor;
    const line = { x: fromStart(TEXT_START), width: TEXT_WIDTH };
    writeFitting(ctx, title, { ...line, y: subtitle ? 138 : 156, size: 48, minSize: 26, weight: 700 });
    ctx.fillStyle = withAlpha(style.textColor, 0.8);
    writeFitting(ctx, subtitle, { ...line, y: 188, size: 28, minSize: 18, weight: 400 });
  });
}

/** Reads the size from a JPEG's header, without unpacking it: a tiny file can claim to be gigantic. */
export function jpegSize(data: Buffer): { width: number; height: number } | null {
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 9 < data.length) {
    if (data[at] !== 0xff) return null;
    const marker = data[at + 1]!;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
    at += 2 + data.readUInt16BE(at + 2);
  }
  return null;
}

/** Checks an uploaded background and writes it anew, which also drops hidden data such as where a photo was taken. */
export async function cleanBackground(data: Buffer): Promise<Buffer | 'not_a_card_picture' | null> {
  const size = jpegSize(data);
  if (size?.width !== WIDTH || size.height !== HEIGHT) return 'not_a_card_picture';
  return inTurn(async ({ createCanvas, loadImage }) => {
    const canvas = createCanvas(WIDTH, HEIGHT);
    canvas.getContext('2d').drawImage(await loadImage(data), 0, 0);
    return canvas.encode('jpeg', 82);
  });
}
