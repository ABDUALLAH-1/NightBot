# The English text is the translation key

New interface text is written in English where it is used, `tx('Save form')` on the dashboard and `tr(config, 'Muted {user}.')` in the bot, and the Arabic lives in one dictionary per side, keyed by that English text. The older `t('nav.home')` keys stay for the texts that already use them. We chose this over named keys because about 1,400 texts had to be converted: the code stays readable, and the dictionary's keys are a TypeScript type, so a text without Arabic does not compile.

## Consequences

- Changing an English text means changing its dictionary key too. The compiler points at it.
- The same English text always has the same Arabic. Where one word needs two translations, the English has to differ.
