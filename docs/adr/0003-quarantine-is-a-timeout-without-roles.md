# Quarantine is a timeout without roles, not a "Quarantined" role

When NightBot quarantines a member it remembers their roles, takes them away, and gives them Discord's timeout, renewed until staff release them. Other bots create a "Quarantined" role and block it in every channel. We don't: that needs changes in every channel, breaks when someone adds a channel or edits permissions, and a nuke can delete the role itself. A timeout works in the whole server at once and stays after leaving and rejoining.

**Consequences:** roles go first, because Discord refuses to time out an administrator. A quarantined member can still read channels that `@everyone` can read. Bot accounts keep the role Discord made for them, so a bot that nukes a server is kicked instead. NightBot can only take away roles below its own, so the dashboard and `/diagnose` warn when its role is too low.
