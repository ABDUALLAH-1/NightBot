# Stage 4: Levels and Image Cards. Implementation plan

> **For agentic workers:** use superpowers:executing-plans, task by task. Steps use checkbox syntax.

**Goal:** a new Plugin, Levels, off by default, and Image Cards for Levels and Welcome.

**Architecture:** level math is pure and shared with the dashboard. `levelStore.ts` is the only code that touches XP: it keeps active members in memory and saves absolute values every 30 seconds. `imageCard.ts` is the only code that touches the picture library: it loads on the first card, draws one card at a time, and returns null when it cannot, so every caller has a text answer ready.

**Tech stack:** `@napi-rs/canvas` (Skia, ready-made builds, no install scripts) and the Cairo font (`@fontsource/cairo`), the dashboard's Arabic font.

**Spec:** `docs/superpowers/specs/2026-12-24-all-in-one-design.md` (Stage 4), [ADR 0004](../../adr/0004-card-backgrounds-are-uploaded.md)

## Global constraints

- Every text in English and Arabic; the guard tests enforce it.
- Every setting is read by the server and has a control on the dashboard; the guard tests enforce it.
- The server has 400 MB of memory and 60% of a core. A card is a bonus: it may be missing, but it never delays or stops a message.
- Never load a picture from an address staff or members typed.

## Review focus

1. XP is right after bursts of messages, a failed save, a restart, a reset while a save is running, and deleting a server's data.
2. One person cannot farm: cooldown, commands, deleted messages, being alone, muted or deafened in voice, bots.
3. Level Rewards never give a role with Administrator or Manage Server, or one above NightBot. Moderators cannot give themselves XP.
4. A member's name cannot ping `@everyone`, break a card, or show boxes instead of letters.
5. A huge or broken picture cannot use up the memory of the server.
6. The web leaderboard shows nothing until staff turn it on, and nobody who left.
7. NightBot works when the picture library is missing or memory is short.

## Tasks

- [x] **1. Foundation.** Types, schema, defaults, plugin and command lists, level math, XP store.
- [x] **2. Image Cards.** Drawing, names, queue, memory guard, backgrounds.
- [x] **3. Levels in Discord.** Text and voice XP, rewards, announcements, rejoin, `/rank`, `/leaderboard`, `/xp`, Welcome cards.
- [x] **4. Dashboard.** API, Levels page, card editor with preview, web leaderboard.
- [x] **5. Verify.** Real browser and database, memory, regressions, release notes.
