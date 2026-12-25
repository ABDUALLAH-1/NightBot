import React, { useState } from 'react';
import { Chip, Input, toast } from '@heroui/react';
import { Copy } from 'lucide-react';
import { tx, txListed } from '../../i18n/tx.js';

const VARIABLE_CATALOG: Array<{ category: string; token: string; desc: string }> = [
  { category: 'User', token: '{user}', desc: 'Mentions the triggering user (@user)' },
  { category: 'User', token: '{user.username}', desc: 'User username' },
  { category: 'User', token: '{user.nick}', desc: 'Nickname or global display name' },
  { category: 'User', token: '{user.avatar}', desc: 'User avatar URL' },
  { category: 'User', token: '{user.createdAt}', desc: 'Discord timestamp of account creation' },
  { category: 'Server', token: '{server.name}', desc: 'Server name' },
  { category: 'Server', token: '{server.members}', desc: 'Current server member count' },
  { category: 'Server', token: '{server.membersSuffix}', desc: 'Ordinal member count (e.g. 21st)' },
  { category: 'Server', token: '{server.prefix}', desc: 'Server command prefix' },
  { category: 'Channel', token: '{channel.mention}', desc: 'Channel mention (#channel)' },
  { category: 'Channel', token: '{channel.name}', desc: 'Channel name' },
  { category: 'Arguments', token: '{1}', desc: 'First command argument' },
  { category: 'Arguments', token: '{2+}', desc: 'Second argument onward joined' },
  { category: 'Arguments', token: '{1.user.username}', desc: 'Username resolved from arg 1 mention/ID' },
  { category: 'Arguments', token: '{splitArgsWithPipe}', desc: 'Splits args on | instead of spaces' },
  { category: 'Events', token: '{events.map:[name] ([userCount])|, }', desc: 'Map all scheduled server events' },
  { category: 'Utility', token: '{time:1766923200:F}', desc: 'Formatted Discord timestamp' },
  { category: 'Utility', token: '{randomnumber:1-100}', desc: 'Random inclusive integer' },
  { category: 'Utility', token: '{pick:Alpha, Beta, Gamma}', desc: 'Random choice from list' },
  { category: 'Commands', token: '{react:✅}', desc: 'React up to 3 emojis on trigger message' },
  { category: 'Commands', token: '{c!warn {1} {2+}}', desc: 'Run up to 5 nested built-in commands' },
  { category: 'Forms', token: '{form.name}', desc: 'Submitted form name' },
  { category: 'Forms', token: '{form.result}', desc: 'Approved or Rejected status' },
  { category: 'Forms', token: '{form.score}', desc: 'Quiz points achieved' },
  { category: 'Suggestions', token: '{suggestion}', desc: 'Submitted suggestion text' },
  { category: 'Suggestions', token: '{suggestion.status}', desc: 'Current suggestion status' },
  { category: 'Suggestions', token: '{form.1.answer}', desc: 'Answer to the first form question' },
  { category: 'Suggestions', token: '{reviewer}', desc: 'Who reviewed it (review actions only)' },
  { category: 'Suggestions', token: '{reviewer.reason}', desc: 'The reason they gave (review actions only)' },
  {
    category: 'Invites',
    token: '{invite.inviter}',
    desc: 'Who invited the new member (join message, Invite Tracker on)',
  },
  { category: 'Invites', token: '{invite.uses}', desc: 'How many people the inviter brought in' },
  { category: 'Social', token: '{creator}', desc: 'Name of the followed account (social alerts only)' },
  { category: 'Social', token: '{title}', desc: 'Title of the video or stream' },
  { category: 'Social', token: '{url}', desc: 'Link to the video or stream' },
  { category: 'Levels', token: '{level}', desc: 'The level just reached (level-up message only)' },
  { category: 'Levels', token: '{xp}', desc: 'All XP of the member (level-up message only)' },
  { category: 'Roblox', token: '{roblox.username}', desc: 'Verified Roblox username' },
  { category: 'Roblox', token: '{roblox.id}', desc: 'Verified Roblox user ID' },
  { category: 'Roblox', token: '{roblox.daysOld}', desc: 'Age of the Roblox account in days' },
];

export function VariablePickerTab({ onInsert }: { onInsert?: (token: string) => void }) {
  const [q, setQ] = useState('');
  const filtered = VARIABLE_CATALOG.filter(
    (v) =>
      !q ||
      v.token.toLowerCase().includes(q.toLowerCase()) ||
      v.desc.toLowerCase().includes(q.toLowerCase()) ||
      v.category.toLowerCase().includes(q.toLowerCase())
  );

  return (
    <div className="space-y-3">
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={tx('Filter variables (e.g. user, form, events)...')}
      />
      <div className="grid gap-2 max-h-80 overflow-y-auto sm:grid-cols-2">
        {filtered.map((item) => (
          <button
            key={item.token}
            type="button"
            onClick={() => {
              if (onInsert) {
                onInsert(item.token);
              } else {
                void navigator.clipboard.writeText(item.token);
              }
              toast.success(tx('Copied {token}', { token: item.token }));
            }}
            className="flex items-start justify-between gap-2 rounded-xl border border-border bg-surface-secondary/50 p-2.5 text-start hover:border-[#3B82F6]/60"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5">
                <Chip size="sm" variant="soft" color="accent">
                  <Chip.Label>{txListed(item.category)}</Chip.Label>
                </Chip>
                <code className="truncate font-mono text-xs text-[#38BDF8]">{item.token}</code>
              </div>
              <p className="text-xs text-muted">{txListed(item.desc)}</p>
            </div>
            <Copy className="h-3.5 w-3.5 text-muted shrink-0 mt-1" />
          </button>
        ))}
      </div>
    </div>
  );
}
