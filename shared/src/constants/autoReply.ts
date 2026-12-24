/** What can set off an Auto Reply. The dashboard, the validation and the bot all read this list. */
export const AUTO_REPLY_TRIGGERS = [
  { type: 'text', label: 'Text Match ({*} = any)', placeholder: 'Keyword or {*}' },
  { type: 'pin', label: 'Message Pinned', placeholder: null },
  { type: 'boost', label: 'Server Boost', placeholder: null },
  { type: 'boost_level_1', label: 'Boost Level 1', placeholder: null },
  { type: 'boost_level_2', label: 'Boost Level 2', placeholder: null },
  { type: 'boost_level_3', label: 'Boost Level 3', placeholder: null },
  { type: 'discord_invite', label: 'Discord Invite', placeholder: null },
  { type: 'spotify_invite', label: 'Spotify Link', placeholder: null },
  { type: 'poll', label: 'Poll', placeholder: null },
  { type: 'sticker', label: 'Any Sticker', placeholder: null },
  { type: 'specific_sticker', label: 'Specific Sticker', placeholder: 'Sticker ID' },
  { type: 'custom_emoji', label: 'Any Custom Emoji', placeholder: null },
  { type: 'specific_emoji', label: 'Specific Custom Emoji', placeholder: 'Emoji ID' },
  { type: 'image', label: 'Image Attachment', placeholder: null },
  { type: 'video', label: 'Video Attachment', placeholder: null },
  { type: 'file', label: 'Other File', placeholder: null },
] as const;

export type AutoReplyTriggerType = (typeof AUTO_REPLY_TRIGGERS)[number]['type'];
