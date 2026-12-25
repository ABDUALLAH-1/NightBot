/** What the card font can draw: Latin and Arabic letters, digits, and common punctuation. */
const NOT_DRAWABLE = /[^\u0020-\u007e\u00a0-\u024f\u0600-\u06ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]/gu;
/** Letters or digits; a name with only punctuation left says nothing. */
const HAS_LETTERS = /[\p{L}\p{N}]/u;

const clean = (text: string) =>
  text.normalize('NFKC').replace(/\s+/g, ' ').replace(NOT_DRAWABLE, '').replace(/ +/g, ' ').trim();

/**
 * A name the way a card can show it. Fancy letters become normal ones, and emojis and other alphabets are
 * left out. When nothing readable is left, `fallback` is used: Discord usernames are always plain letters.
 */
export function drawableName(name: string, fallback: string): string {
  const plain = clean(name);
  return HAS_LETTERS.test(plain) ? plain : fallback;
}

/** Text staff wrote, with Discord's formatting marks taken out. */
export const drawableText = (text: string): string => clean(text.replace(/[*_~`|]{2,}/g, ''));

/** Keeps numbers such as "#3" and "340 / 1,220" in order inside Arabic text. */
export const isolate = (text: string): string => `\u2066${text}\u2069`;
