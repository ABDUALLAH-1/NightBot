export type Language = 'en' | 'ar';
export type TextVars = Record<string, string | number | null | undefined>;

const PLACEHOLDER = /\{(\w+)\}/g;

/** Replaces `{name}` with the given values. Placeholders without a value stay, e.g. message variables like {user}. */
export function fillText(template: string, vars: TextVars = {}): string {
  return template.replace(PLACEHOLDER, (whole, name: string) =>
    Object.hasOwn(vars, name) ? String(vars[name] ?? '') : whole
  );
}

function toPattern(template: string): { regex: RegExp; names: string[] } {
  const names: string[] = [];
  const source = template
    .split(PLACEHOLDER)
    .map((part, i) => {
      if (i % 2 === 0) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      names.push(part);
      return '(.+?)';
    })
    .join('');
  return { regex: new RegExp(`^${source}$`, 's'), names };
}

/**
 * Marks Latin pieces such as `n!`, /say or .exe as left-to-right. Without it, their first or last sign
 * jumps to the other side in an Arabic line. The marks are invisible and stay outside of code.
 */
const isolateLatin = (arabic: string): string =>
  arabic
    .replace(/(?<!`)`[^`\n]+`(?!`)/g, '\u2066$&\u2069')
    .replace(
      /(?<![\p{L}\p{N}<>}\]`\u2066\u200E/.:])(?:(?:[/#.]|--)[A-Za-z]|\/\{)[\w}-]*(?: [a-z]+\b)*/gu,
      '\u2066$&\u2069'
    )
    .replace(/\{\w*[^\w}\s.][^}\s]*\}/g, '\u2066$&\u2069');

/** Translates between English texts and one dictionary keyed by them (docs/adr/0002). */
export function createTranslator<Dictionary extends Record<string, string>>(dictionary: Dictionary) {
  type Text = keyof Dictionary & string;
  const arabic: Record<string, string> = Object.fromEntries(
    Object.entries(dictionary).map(([english, text]) => [english, isolateLatin(text)])
  );
  const lookup = (text: string): string | undefined => (Object.hasOwn(arabic, text) ? arabic[text] : undefined);

  let patterns: Array<{ regex: RegExp; names: string[]; key: string }> | null = null;
  const templatePatterns = () =>
    (patterns ??= Object.keys(arabic)
      .filter((key) => key.search(PLACEHOLDER) >= 0)
      // The template with the most fixed text is the most specific one.
      .sort((a, b) => b.replace(PLACEHOLDER, '').length - a.replace(PLACEHOLDER, '').length)
      .map((key) => ({ key, ...toPattern(key) })));

  return {
    translate(language: Language, text: Text, vars?: TextVars): string {
      return fillText(language === 'ar' ? (lookup(text) ?? text) : text, vars);
    },

    /**
     * For texts that arrive finished, such as an error from the server: finds the template they were
     * made from. A `{plugin}` value is a listed name too, so it is translated as well. Anything unknown is
     * returned as it is.
     */
    translateLoose(language: Language, text: string): string {
      if (language !== 'ar') return text;
      const exact = lookup(text);
      if (exact !== undefined) return exact;
      for (const { regex, names, key } of templatePatterns()) {
        const match = regex.exec(text);
        if (!match) continue;
        const vars = names.map((name, i) => {
          const value = match[i + 1]!;
          return [name, name === 'plugin' ? (lookup(value) ?? value) : value];
        });
        return fillText(arabic[key]!, Object.fromEntries(vars));
      }
      return text;
    },
  };
}
