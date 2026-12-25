# Stage 1B release notes: Arabic

## What will change by itself after the restart

| If a server already had this | It will now |
|---|---|
| Arabic words in Automod's blocked words | Act on them. Before, an Arabic word in that list never matched anything |
| Automod: Multi-User Spam | Also notice the same Arabic message sent by several members |
| Suggestions: "Also block Automod's bad words" | Include the Arabic ones |
| Moderation: Require a reason | Also ask for one on kick, ban and softban. Before, only warn and mute asked. Right-click Ban and Mute open a small form for it |

Servers stay in English until staff choose Arabic. Nothing else changes for them.

## New

- **Bot Language** in Core Settings, English or Arabic, one per server. It covers command replies, logs, direct messages,
  forms, buttons and cases. The default messages (suggestions, Roblox, ban appeals, board columns) switch with it.
  Messages that staff edited stay as they are.
- **The whole dashboard in Arabic**, including the docs, errors, the usage log and the public form and appeal pages.
  Each person picks their own language with the globe button.
- **Typed commands in Arabic**, such as `n!حظر`, `n!كتم` and `n!مسح`. They always work, next to the English names.
  A server's own custom command with the same name wins.
- **Arabic durations:** `n!كتم @member نصف ساعة`, `10 دقائق`, `يومين`, `3 أيام`.
- **Custom commands can have Arabic names.**

## How Arabic blocked words match

- Spelling differences (أ إ آ ا, ة ه, ى ي), vowel marks, stretched letters, hidden characters, and letters written apart
  are ignored.
- A word of up to three letters must stand on its own, with endings such as "ك" or "ها" allowed. A longer word also
  matches inside a bigger word.
- Arabic matching keeps the spaces between words. The English matching ignores them, which would flag many innocent
  Arabic sentences.

## Not translated

- Slash command names and their descriptions in Discord's menu. Discord has no Arabic for them.
- Anything staff or members wrote themselves.

## For developers

- Texts are written in English and wrapped in `tr(config, 'Text')` in the bot or `tx('Text')` on the dashboard. The Arabic
  is in `shared/src/i18n/ar.ts`, `server/src/i18n/ar.ts` and `web/src/i18n/ar-ui.ts`.
- Leaving out the Arabic does not compile, and the tests fail on text that skips the translator.
