# Stage 2: Security, Join Verification, Server Backup. Implementation plan

> **For agentic workers:** use superpowers:executing-plans, task by task. Steps use checkbox syntax.

**Goal:** three new Plugins, off by default: Security (Raid, anti-nuke, Honeypot Channel, Quarantine), Join Verification, Server Backup.

**Architecture:** decisions are pure functions with their own tests (raid waves, action limits, restore planning). Thin Discord code calls them. Anti-nuke settings are stored apart from the rest and have their own owner-only route. Backups are compressed JSON in the database.

**Spec:** `docs/superpowers/specs/2026-12-24-all-in-one-design.md` (Stage 2), [ADR 0003](../../adr/0003-quarantine-is-a-timeout-without-roles.md)

## Global constraints

- Every text in English and Arabic; the guard tests enforce it.
- Every setting is read by the server and has a control on the dashboard; the guard tests enforce it.
- Every action is checked on the server, not only hidden on the page. Owner-only means the Discord server owner.
- No feature here gives anyone Administrator or Manage Server, except giving back a member's own roles on release.
- IP addresses are never stored or sent to Cloudflare.

## Review focus

1. A hacked admin must not be able to switch protection off, release themselves or another nuker, or push good backups out.
2. NightBot's own kicks (raid) and restores must not count as a nuke. Bans and kicks someone makes *through* NightBot must count for that person.
3. A busy but normal server must not stay in raid mode, and a bot added by staff must not be kicked.
4. A raid must not cause floods of welcome or goodbye messages, logs or DMs.
5. Roles must be saved before they are taken away, so a crash cannot lose them.
6. Restoring twice must not create everything twice, and must never delete or change what exists.
7. Unverified members get no welcome message, automatic roles or Roblox roles, and get them exactly once after passing.
8. A verification link works only for the member it was made for, and expires.

## Tasks

- [x] **1. Foundation.** Types, schemas, defaults, plugin list, log alerts, health check, `/diagnose`.
- [x] **2. Quarantine.** Service, renewal, rejoin, Case, `/quarantine`.
- [x] **3. Anti-nuke.** Limiter, audit log, actions through NightBot, owner alert, owner-only settings.
- [x] **4. Raid and Honeypot Channel.**
- [x] **5. Join Verification.** Button, website check with Turnstile, waiting welcome, kicking the unverified.
- [x] **6. Server Backup.** Capture, daily copy, plan and run a restore.
- [x] **7. Dashboard.** Three pages, the public check page, sidebar.
- [x] **8. Verify.** Real browser and database, release notes, README and `.env.example`.
