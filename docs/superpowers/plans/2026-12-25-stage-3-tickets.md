# Stage 3: Tickets. Implementation plan

> **For agentic workers:** use superpowers:executing-plans, task by task. Steps use checkbox syntax.

**Goal:** one new Plugin, off by default: Tickets. Members open a private channel with staff from a panel; the Transcript is kept when it closes.

**Architecture:** settings are the `tickets` section of the server config (types and panels are lists inside it). A small `Ticket` record per Ticket makes "one open per member per type" a database rule, not a check. `transcript.ts` turns messages into one self-contained HTML file and knows nothing about Tickets. `ticketService.ts` holds the rules; `plugins/tickets.ts` and `commands/tickets.ts` are thin.

**Spec:** `docs/superpowers/specs/2026-12-24-all-in-one-design.md` (Stage 3), [ADR 0001](../../adr/0001-ticket-transcripts-live-in-discord.md)

## Global constraints

- Every text in English and Arabic; the guard tests enforce it.
- Every setting is read by the server and has a control on the dashboard; the guard tests enforce it.
- Messages of a Ticket are never stored in the database.
- The Transcript file loads nothing from the internet and runs no code, whatever members wrote.

## Review focus

1. A channel is never deleted when its Transcript should have been saved but was not.
2. Two presses at the same moment open one Ticket, and close it once with one Transcript.
3. Only staff of that ticket type (and the member, if allowed) can close; only staff can claim, add or remove people.
4. Nobody else can see the channel. Without staff roles, the server's moderators can.
5. Text from members cannot run code in the Transcript, ping anyone, or break the opening message.
6. A member cannot flood a server with channels.
7. A crash or a channel deleted by hand never leaves a member unable to open a new Ticket.
8. A Server Backup does not bring closed Tickets back.

## Tasks

- [x] **1. Foundation.** Types, schema, defaults, plugin and command lists, `Ticket` record, default texts in both languages.
- [x] **2. Transcript.** Collect messages, write the file, size limits.
- [x] **3. Tickets in Discord.** Open with questions, claim, add, remove, close, member leaves, channel deleted, restart, backup.
- [x] **4. Dashboard.** API, page, publish a panel, list of Tickets.
- [x] **5. Verify.** Real browser and database, regressions, release notes.
