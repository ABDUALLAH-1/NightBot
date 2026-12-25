# NightBot

An all-in-one Discord bot with a web dashboard, where server staff set up everything the bot does in their server.

## Language

**Plugin**:
A part of NightBot with its own dashboard page and its own on/off switch in each server.
_Avoid_: Module, feature, addon

**Feature**:
A single ability or option inside a Plugin. It has no dashboard page of its own.
_Avoid_: Plugin, sub-plugin

**Bot Language**:
The language NightBot uses in its Discord messages, chosen once per server. It is separate from the Dashboard Language.
_Avoid_: Locale, server language

**Dashboard Language**:
The language one person sees on the website, chosen by that person.
_Avoid_: Locale, Bot Language

**Honeypot Channel**:
A trap channel that no real member has a reason to post in, so any account that posts there is treated as a spam or hacked account.
_Avoid_: Trap, bait channel

**Quarantine**:
A reversible hold on a member: their roles are taken away and remembered, so they can do nothing until staff release them.
_Avoid_: Mute, jail, ban

**Server Backup**:
A saved copy of how a Discord server is set up, used to rebuild it after damage. It has nothing to do with backups of NightBot itself.
_Avoid_: Snapshot, bot backup

**Ticket**:
A private conversation between one member and staff, opened by the member and closed when it is solved.
_Avoid_: Report, form response, Case

**Ticket Type**:
One reason to open a Ticket, with its own button, staff and questions.
_Avoid_: Ticket category, which means a Discord category

**Ticket Panel**:
The message with buttons that members use to open a Ticket.
_Avoid_: Prompt, form

**Transcript**:
The written record of a closed Ticket, kept as a file in a Discord channel.
_Avoid_: Ticket log

**Image Card**:
A picture NightBot draws for a member, such as a welcome card or a level card.
_Avoid_: Banner, embed

**Join Verification**:
The check a new member passes to prove they are a real person before they can use the server.
_Avoid_: Verification on its own, captcha, Roblox verification

**Roblox Link**:
The connection between a member's Discord account and their Roblox account, made with `/verify`.
_Avoid_: Verification

**Trusted Staff**:
People the server owner picked to have higher anti-nuke limits. They are still limited; only the owner is exempt.
_Avoid_: Whitelist, exempt staff

**Raid**:
A wave of accounts joining within seconds, handled and recorded as one event.
_Avoid_: Nuke, spam

**Nuke**:
Mass damage to a server by someone who already has power in it, such as deleting many channels.
_Avoid_: Raid

**Case**:
The numbered record of one moderation action against one member.
_Avoid_: Ticket, modlog, punishment

**Points**:
The punishment score Auto Punish adds to a member for breaking rules.
_Avoid_: XP, coins, score

**XP**:
What a member earns by taking part in chat and voice, which raises their Level.
_Avoid_: Points, coins

**Level**:
How far a member got with their XP. Each Level needs more XP than the one before.
_Avoid_: Rank, tier

**Rank**:
A member's place in the server when everyone is sorted by XP.
_Avoid_: Level, position

**Level Reward**:
A role a member gets for reaching a Level. They add up; reaching the next one does not take the last one away.
_Avoid_: Level role, perk

**Giveaway**:
A prize drawn by chance among members who pressed a button, in a set time.
_Avoid_: Raffle, contest

**Entry**:
One chance in a Giveaway. A member has one, and more with bonus roles.
_Avoid_: Ticket, participant

**Birthday**:
The day and month a member chose to share in one server. Never the year.
_Avoid_: Date of birth, age

**Invite Credit**:
One member who joined with someone's invite, counts as real, and is still here.
_Avoid_: Invite on its own, referral, points

**Creator Channel**:
A voice channel that gives everyone who joins it a Temporary Channel of their own.
_Avoid_: Lobby, hub, generator

**Temporary Channel**:
A voice channel NightBot makes for one member, who controls it with buttons. It is deleted when it is empty.
_Avoid_: Private room, temp VC

**Live Counter**:
A voice channel nobody can join, whose name shows a number such as how many members there are.
_Avoid_: Stats channel, statistics

**Coins**:
The play currency members earn and spend inside one server. It has no real-money value.
_Avoid_: Points, credits, XP

**NightNews**:
The Plugin staff use to send one message to many members in their DMs. The name stays the same in Arabic.
_Avoid_: Newsletter, mass DM

**Issue**:
One message sent with NightNews, with its own audience and delivery results.
_Avoid_: Campaign, news post, reminder

**Subscriber**:
A member who chose to get NightNews in their DMs, and can stop at any time.
_Avoid_: Recipient, follower
