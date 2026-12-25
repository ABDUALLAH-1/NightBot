# NightNews only messages members who subscribed

NightNews sends DMs only to Subscribers: members who pressed Subscribe, used `/nightnews`, or picked a Subscriber Role in a Reaction Roles panel that says the role means DMs. There is no option to send DMs to every member. Discord's documentation tells bots not to DM everyone in a server and blocks bots from opening DMs when they do, and that block would hit every server that uses NightBot, not only the one that sent the message.

**Consequences:** having a Subscriber Role is not enough. A role given on join or by staff does not make a Subscriber, because the member did not choose it. To reach everyone, an Issue can also be posted in a channel with a ping and a Subscribe button.
