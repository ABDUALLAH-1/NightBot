# Ticket transcripts live in Discord, not in our database

When a Ticket closes, its Transcript is posted as a file in a staff channel on that Discord server and sent to the member. We keep only a small record of the Ticket itself. We chose this because the database is assumed to be a free 512 MB one shared with another project, and full conversations would grow without limit.

## Consequences

- The dashboard can list closed Tickets but cannot search inside or display their Transcripts.
- If staff delete the file or the channel, that Transcript is gone.
- Moving to stored Transcripts later would only cover new Tickets. Old ones would have to be collected from each server.
