# Stage 1A release notes

Every setting on the dashboard now does what it says. Read the first part before you restart the live bot.

## What will change by itself after the restart

These settings were already switched on in some servers but did nothing. They start working now.

| If a server already had this on | It will now |
|---|---|
| Log events for channels, roles, invites, member updates or kicks | Post those logs |
| Logging: Ignored Roles | Respect them |
| Logging: separate channels switched **off** after being used | Send everything to the default channel again |
| Automod: Ghost Mentions | Warn members who ping someone and delete the message within 60 seconds |
| Automod or Auto Punish rules set to Warn or Softban | Carry them out |
| Welcome: a Ban message | Post it for banned members, instead of the goodbye |
| Core Settings: Respond with embeds | Answer commands in embeds |
| Starboard: reply quote, Random color, super reaction weight | Use them |
| Report: exempt roles | Refuse reports about those members |
| Report: preset reasons | Only accept those reasons, unless "Also allow their own words" is on |
| Report: anonymous reports allowed | Open a small form when someone right-clicks a message and reports it |
| Suggestions: form style | Open the form instead of taking typed text |

Message copies are no longer stored in servers without message logging. Old copies expire within 5 days.
A server's data is deleted 30 days after it removes the bot.

## Fixed

- **Saving:** channel and role pickers could not be saved for the first time in Automod, Ban Appeal, Logging, Moderation,
  Report, Roblox, Starboard and Suggestions. Clearing a picker now works too.
- **Forms:** creating and saving forms always failed. Choices, scales, dates, answer rules, quizzes, limits, automatic
  closing and approval actions now work. Reviews show the questions instead of codes.
- **Reaction Roles:** Buttons mode posts its buttons.
- **Suggestions:** messages made with Components V2 keep their content when posted, voted on and reviewed.
- **Auto Reply:** the Message Pinned, Sticker and Image triggers can be saved.
- **Custom Commands:** the server-wide cooldown can be saved and is shared by everyone.
- **Ban Appeal:** the page shows the server name and waiting time instead of `{server.name}` and `{appealTurnover}`.
- **Roblox:** an account that is too new or excluded is no longer told it was verified.
- **Error messages** name the field that is wrong instead of showing a code.

## New

- **Logging:** 16 more events (37 in total), with options for each: kinds of change, color, ignored channels and roles.
- **Automod:** custom warning messages and log channels per filter.
- **Report:** a form with reasons, and anonymous reports that leave no name in any log.
- **Suggestions:** forum channels, form questions, review buttons with reasons, vote button texts, role pings.
- **Roblox:** a message with a button to link an account, log messages, and roles kept in sync.
- **Moderation:** `/modlogs` has Overview, Modlogs and Notes pages; default mute and ban lengths.
- **Reaction Roles:** button text and color, allowed roles, DMs when a role changes.
- **Ban Appeal:** question types, page texts, banner, color and waiting time.

## Removed

- Report and Suggestions: custom command names and arguments. Discord cannot rename a command for one server.
- Ban Appeal manager roles. Use Settings, Dashboard Permissions instead.
