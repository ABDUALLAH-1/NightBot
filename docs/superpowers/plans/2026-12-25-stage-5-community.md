# Stage 5: Giveaways, polls, Birthdays, Invite Tracker. Implementation plan

> **For agentic workers:** use superpowers:executing-plans, task by task. Steps use checkbox syntax.

**Goal:** three new Plugins, off by default (Giveaways, Birthdays, Invite Tracker), and the `/poll` command.

**Architecture:** the parts that can be wrong without anyone noticing are pure functions with their own tests: the draw, the calendar, and comparing invite counts. Services store and act; commands, buttons and routes are thin. Background jobs in the scheduler run independently, so one that fails does not stop the others.

**Spec:** `docs/superpowers/specs/2026-12-24-all-in-one-design.md` (Stage 5)

## Global constraints

- Every text in English and Arabic; the guard tests enforce it.
- Every setting is read by the server and has a control on the dashboard; the guard tests enforce it.
- Birthdays store day and month, never the year, and are deleted when the member leaves.
- Nothing here gives a role with Administrator or Manage Server.

## Review focus

1. A draw is fair, happens once, and never says "nobody won" because Discord did not answer.
2. Winners who left are replaced. A reroll never picks someone who already won.
3. Requirements are checked on the server when someone enters, and entries survive a restart.
4. Nobody gets two birthday messages in a year, and a birthday role is always taken away again.
5. Birthdays are right in the server's time zone, on 29 February, and after NightBot was offline at the hour.
6. Raids, bots, people inviting themselves, and joining twice give no invite credit. Leaving takes it away.
7. Invite credit and the inviter's name wait for Join Verification.
8. No text from members or staff pings anyone it should not.

## Tasks

- [x] **1. Foundation.** Types, schemas, defaults, plugin and command lists, records, independent scheduler jobs.
- [x] **2. Giveaways and `/poll`.** Draw, enter and leave, start, end, reroll, cancel.
- [x] **3. Birthdays.** Calendar, command, daily run, role for the day.
- [x] **4. Invite Tracker.** Find the invite, credit, leaderboard, variables for Welcome.
- [x] **5. Dashboard.** Three pages and their routes.
- [x] **6. Verify.** Real browser and database, regressions, release notes.
