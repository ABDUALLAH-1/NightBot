# Card backgrounds are uploaded, never loaded from a link

Staff can put their own picture behind Image Cards. They upload it, the browser shrinks it to the size of a card, and we store that small copy. We do not accept a link, although other bots do and embeds here do: for an embed Discord loads the picture, but for a card our own server would have to, and anyone with dashboard access could make it request private addresses inside the host's network. Links also break, and would be loaded again for every card.

**Consequences:** each picture takes up to about 200 KB in the database, so a server can keep only a few, and pictures no card uses any more are deleted. Animated backgrounds are not possible.
