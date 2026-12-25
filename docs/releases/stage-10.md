# Stage 10 release notes: NightNews

## What is new

A new **NightNews** plugin, off by default, in English and Arabic. Staff send one message to every Subscriber in their DMs.

- **Message:** text, embed or Components V2, with variables, live preview, saved drafts and a test DM to yourself.
- **Who gets it:** all Subscribers, or those with certain roles, with roles to leave out and a live count.
- **Channel post:** the same message in a channel, with a ping and a Subscribe button, for members who did not subscribe.
- **When:** now, at a date and time, or again and again.
- **Delivery:** live progress, pause, resume, stop, and sending the failed ones again. The history keeps the totals.
- **Subscribing:** the Subscribe button, a Reaction Roles panel with a Subscriber Role, or `/nightnews`. The button can also
  be shown in the welcome message and after Join Verification.
- **Permissions:** a new "Send" permission, next to View, Create, Edit and Delete. Rules can now also be made for one person,
  by member ID.

## Good to know

- Only members who took the role themselves get DMs. A role that was given on join or by staff does not count until the member
  presses Subscribe once. See `docs/adr/0005-nightnews-only-messages-subscribers.md`.
- Reaction Roles panels that were published before must be published again, so they say that the role sends DMs. Until then,
  members who pick the role get a button to confirm.
- NightBot needs **Manage Roles**, and its own role must be above the Subscriber Roles.
- One queue sends for all servers, and servers take turns. It speeds up while Discord accepts and slows down or pauses when
  Discord asks for it.
- After a crash, a DM that may already have arrived is shown as "Not Sure" and is never sent again.
- Discord does not tell bots whether a DM was read.
- The list of people in the results is deleted 30 days after an Issue ends.

## Also changed

- A Reaction Roles button whose role NightBot can't give now says so. Before, it said the role was added.
