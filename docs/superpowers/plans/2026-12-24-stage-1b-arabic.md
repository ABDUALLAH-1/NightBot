# Stage 1B: Arabic. Implementation plan

> **For agentic workers:** use superpowers:executing-plans, task by task. Steps use checkbox syntax.

**Goal:** the dashboard and the bot's own messages are fully available in Arabic, and Automod works on Arabic text.

**Architecture:** the English text is the key ([ADR 0002](../../adr/0002-english-text-is-the-translation-key.md)). `shared/src/i18n` has the core and the Arabic for the shared lists. The bot uses the server's Bot Language, the dashboard each person's Dashboard Language. Scanner tests fail on text that is not translated.

**Spec:** `docs/superpowers/specs/2026-12-24-all-in-one-design.md` (Stage 1B)

## Global constraints

- Bot Language is per server and English by default. Existing servers do not change.
- Slash command names, options and descriptions stay English: Discord has no Arabic for them.
- Simple Standard Arabic, neutral towards men and women, with Latin digits. Words already used: سيرفر, رتبة, قناة, مشرف, إضافة.
- What staff and members write is never translated.

## Review focus

1. Text typed by staff that happens to equal an interface text must stay as typed.
2. Arabic with digits, IDs, links and command names in one line must read correctly from right to left.
3. Arabic spelling variants (أ إ آ ا, ة ه, ى ي, marks) must match in bad words and command names.
4. Switching Bot Language must not overwrite a message staff edited.
5. Switching Dashboard Language must not lose unsaved changes.

## Tasks

- [x] **1. Core.** `fillText`, `createTranslator` (typed, plus template matching for texts that arrive finished, such as API errors), Arabic for the shared lists.
- [x] **2. Bot.** `core.language`, `tr(config, text, vars)`, every reply, log, DM, form and button; durations in Arabic.
- [x] **3. Arabic input.** Bad words, spam and excluded phrases; typed command names; typed durations.
- [x] **4. Default messages** follow the Bot Language until staff edit them.
- [x] **5. Dashboard.** `tx(text, vars)` on every page, right-to-left check.
- [x] **6. API errors and usage logs** in the reader's language.
- [x] **7. Guards.** `scripts/text-audit.mjs`: text outside the translator, texts without Arabic, different placeholders and unused entries all fail.
- [x] **8. Verify** in a real browser in Arabic, release notes, word list for review.
