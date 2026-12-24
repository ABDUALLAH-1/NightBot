import type { UnifiedCommandContext } from './helpers.js';
import { tr, type BotText } from '../../i18n/index.js';

const CAT_FACTS: BotText[] = [
  'Cats spend roughly 70% of their lives sleeping.',
  'A group of cats is called a clowder.',
  'Cats have 32 muscles in each ear.',
];

const DOG_FACTS: BotText[] = [
  'Dogs have a sense of smell roughly 40 times more sensitive than humans.',
  'A dog’s nose print is unique, much like a human fingerprint.',
  'Basenji dogs don’t bark — they yodel!',
];

const JOKES: BotText[] = [
  'Why do programmers prefer dark mode? Because light attracts bugs.',
  'Why was the JavaScript developer sad? Because they did not Node how to Express themselves.',
  'How many moderators does it take to read rules? Just one — if users read pins.',
];

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export async function executeFunCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  switch (ctx.commandName) {
    case 'catfact':
      await ctx.reply(`🐱 ${tr(ctx.config, pickRandom(CAT_FACTS))}`);
      return true;
    case 'dogfact':
      await ctx.reply(`🐶 ${tr(ctx.config, pickRandom(DOG_FACTS))}`);
      return true;
    case 'joke':
    case 'dadjoke':
    case 'yomama':
      await ctx.reply(`😄 ${tr(ctx.config, pickRandom(JOKES))}`);
      return true;
    case 'animal':
    case 'bird':
    case 'dog':
    case 'panda': {
      const emojiMap: Record<string, string> = {
        animal: '🐾',
        bird: '🦜',
        dog: '🐕',
        panda: '🐼',
      };
      await ctx.reply(`${emojiMap[ctx.commandName] ?? '🐾'} ${tr(ctx.config, 'NightBot says hello!')}`);
      return true;
    }
    default:
      return false;
  }
}
