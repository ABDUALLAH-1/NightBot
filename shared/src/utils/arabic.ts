/** Western digits for Arabic-Indic (٠-٩) and Persian (۰-۹) ones. */
export const latinDigits = (text: string): string =>
  text.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 0xf));

/**
 * Arabic with its common spelling variants removed, so "أيام" and "ايام" or "ساعة" and "ساعه" compare equal.
 * Drops short vowels and the tatweel stretch mark. Other text is left as it is.
 */
export function normalizeArabic(text: string): string {
  return latinDigits(text)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ک]/g, 'ك')
    .replace(/[ی]/g, 'ي');
}
