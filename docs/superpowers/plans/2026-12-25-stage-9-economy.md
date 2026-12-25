# Stage 9: Economy. Implementation plan

Spec: Stage 9 of `docs/superpowers/specs/2026-12-24-all-in-one-design.md` (decisions 23 and 33).

- [ ] **1. Bot:** wallets, earnings (daily, messages, levels), sending, staff changes, shop, timed roles, commands.
- [ ] **2. Dashboard and API** in both languages.
- [ ] **3. Verify** end to end and write release notes.

## Review focus

- Coins can never be spent twice: every spend is one atomic database step.
- A failed role gives the Coins back.
- Bought roles pass the role safety check, both when saved and when bought.
- A bought role comes back when the member rejoins, and a timed one is taken away on time.
- A level pays once, even after XP is taken back or the bot restarts.
- Moderators cannot give Coins to themselves.
