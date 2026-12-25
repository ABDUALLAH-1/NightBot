# Stage 7: Social Alerts. Implementation plan

> **For agentic workers:** use superpowers:executing-plans, task by task. Steps use checkbox syntax.

**Goal:** one new Plugin, off by default: alerts for new YouTube videos and for Twitch and Kick streams.

**Architecture:** each service has one small file under `services/social/` that turns its answers into the same two shapes: videos, or live status. `socialAlerts.ts` decides what to announce and knows nothing about the services' formats. Everything is checked on a timer (no webhooks), and each account is asked for once however many servers follow it.

**Spec:** `docs/superpowers/specs/2026-12-24-all-in-one-design.md` (Stage 7)

## Review focus

1. A service that does not answer is never read as "offline" or "no videos".
2. Nothing is announced twice: not after a restart, a short drop of a stream, or a failed send.
3. Adding an account does not post its old videos.
4. Only fixed addresses are contacted; what staff type is checked before it becomes part of one.
5. A slow service never holds up the other background jobs.
6. Only the chosen role is pinged, whatever a stream title says.

## Tasks

- [x] **1. Services and alert logic.**
- [x] **2. Dashboard and API.**
- [ ] **3. Verify,** release notes, and check the formats against the real services.
