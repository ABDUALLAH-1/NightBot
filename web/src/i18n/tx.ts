import { Fragment, createElement, type ReactNode } from 'react';
import { createTranslator, SHARED_ARABIC, type Language, type TextVars } from '@nightbot/shared';
import i18n from './index.js';
import { UI_ARABIC } from './ar-ui.js';

const { translate, translateLoose } = createTranslator({ ...SHARED_ARABIC, ...UI_ARABIC });

/** An English text of the dashboard that has an Arabic translation. */
export type UiText = keyof typeof SHARED_ARABIC | keyof typeof UI_ARABIC;

const language = (): Language => (i18n.language === 'ar' ? 'ar' : 'en');

/**
 * One of the dashboard's own texts in the person's language. Call it while rendering or in an event,
 * never at the top of a file: that text would not change with the language.
 */
export const tx = (text: UiText, vars?: TextVars): string => translate(language(), text, vars);

/** A text from a list (plugins, commands, options) or from the server. Unknown text is shown as it is. */
export const txListed = (text: string): string => translateLoose(language(), text);

/** A stored value such as "pending" or "delete_warn", written for people. */
export const txWord = (value: string): string =>
  txListed(value.charAt(0).toUpperCase() + value.slice(1).replace(/[-_]/g, ' '));

/** A date and time as people write it, with the digits the rest of the dashboard uses. */
export const txDate = (date: string | number | Date): string =>
  new Intl.DateTimeFormat(language() === 'ar' ? 'ar-u-nu-latn' : undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(date));

/** The options of a select, with their labels translated. */
export const txOptions = <T extends string>(options: ReadonlyArray<readonly [value: T, label: string]>) =>
  options.map(([value, label]) => [value, txListed(label)] as const);

/** A sentence with elements inside, such as a link: `txNodes('Read the {link}.', { link: <a …/> })`. */
export function txNodes(text: UiText, nodes: Record<string, ReactNode>): ReactNode[] {
  return tx(text)
    .split(/\{(\w+)\}/g)
    .map((part, i) => (i % 2 === 0 ? part : createElement(Fragment, { key: i }, nodes[part])));
}
