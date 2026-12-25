import {
  createTranslator,
  formatDurationHuman,
  SHARED_ARABIC,
  type GuildCoreSettings,
  type Language,
  type TextVars,
} from '@nightbot/shared';
import { BOT_ARABIC } from './ar.js';

const dictionary = { ...SHARED_ARABIC, ...BOT_ARABIC };
const { translate, translateLoose } = createTranslator(dictionary);

/** An English text that has an Arabic translation. */
export type BotText = keyof typeof dictionary;

/** A text built where the server's language is not known; `trText` turns it into words later. */
export interface Text {
  text: BotText;
  vars?: TextVars;
}

/** Anything that carries a server's settings. */
export type HasLanguage = { core?: Partial<Pick<GuildCoreSettings, 'language'>> };

export const languageOf = (config: HasLanguage): Language => (config.core?.language === 'ar' ? 'ar' : 'en');

/** One of the bot's own texts in the server's Bot Language. */
export function tr(config: HasLanguage, text: BotText, vars?: TextVars): string {
  return translate(languageOf(config), text, vars);
}

/** Names and descriptions from the shared lists (plugins, commands), whose translations a test checks. */
export const trListed = (config: HasLanguage, text: string): string => translateLoose(languageOf(config), text);

export const trText = (config: HasLanguage, { text, vars }: Text): string => tr(config, text, vars);

export const trDuration = (config: HasLanguage, ms: number): string => formatDurationHuman(ms, languageOf(config));

export const yesNo = (config: HasLanguage, value: unknown): string => tr(config, value ? 'Yes' : 'No');

const ACTIONS = [
  'WARN',
  'MUTE',
  'UNMUTE',
  'KICK',
  'SOFTBAN',
  'BAN',
  'UNBAN',
  'LOCK',
  'UNLOCK',
  'QUARANTINE',
  'UNQUARANTINE',
] as const;

/** The name of a moderation action as shown in cases, e.g. "SOFTBAN". */
export function trAction(config: HasLanguage, action: string): string {
  const known = ACTIONS.find((name) => name === action.toUpperCase());
  return known ? tr(config, known) : action.toUpperCase();
}
