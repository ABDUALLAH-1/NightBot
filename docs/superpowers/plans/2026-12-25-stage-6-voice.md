# Stage 6: Voice. Implementation plan

> **For agentic workers:** use superpowers:executing-plans, task by task. Steps use checkbox syntax.

**Goal:** one new Plugin, off by default: Voice, with Temporary Channels and Live Counters.

**Architecture:** who may see and join a Temporary Channel is one pure function (`voiceAccess.ts`). It always starts from the permissions saved when the channel was made, so changes never add up. `tempVoice.ts` creates, changes and deletes; the buttons are thin. Renames go through `renameBudget.ts`, because Discord allows two in 10 minutes for each channel and a third would wait for minutes.

**Spec:** `docs/superpowers/specs/2026-12-24-all-in-one-design.md` (Stage 6)

## Global constraints

- Every text in English and Arabic; the guard tests enforce it.
- Every setting is read by the server and has a control on the dashboard; the guard tests enforce it.
- No background job ever waits for a rename.
- Moderators always see and can join every Temporary Channel.

## Review focus

1. No channel stays behind: not after a crash, a failed move, someone who left again at once, or the plugin being off.
2. A Temporary Channel is never open to more people than the Creator Channel it came from, whatever was pressed in which order.
3. Only the owner and moderators can control a channel, and nobody can kick a moderator.
4. One member cannot flood the server with channels.
5. NightBot can always reach the channels it made, also hidden ones.
6. Names chosen by members respect Automod's blocked words.
7. Logs, Server Backup and anti-nuke do not react to Temporary Channels and Live Counters.

## Tasks

- [x] **1. Foundation.** Types, schema, defaults, plugin list, record, access rules, rename budget.
- [x] **2. Temporary Channels.** Create, control, delete, restart.
- [x] **3. Live Counters.**
- [x] **4. Dashboard.** API and page.
- [ ] **5. Verify.** Real browser and database, regressions, release notes.
