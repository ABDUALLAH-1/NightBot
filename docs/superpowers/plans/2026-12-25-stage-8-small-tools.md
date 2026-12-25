# Stage 8: Small tools. Implementation plan

> **For agentic workers:** use superpowers:executing-plans. Steps use checkbox syntax.

**Spec:** `docs/superpowers/specs/2026-12-24-all-in-one-design.md` (Stage 8)

## Review focus

1. Auto-purge never deletes right after it is added or after a restart, never pinned messages, never twice too soon.
2. A highlight is only sent to someone who can see the channel, and never more than once in 5 minutes.
3. A slash custom command never replaces a built-in one, and a failed sync is tried again.
4. A dropdown gives only the roles of its own panel, with the same safety checks as buttons.
5. AFK and highlight replies ping nobody.

## Tasks

- [x] **1. Bot:** AFK, highlights, auto-purge, slash custom commands, dropdown menus.
- [x] **2. Dashboard and API.**
- [x] **3. Verify** and release notes.
