import React, { useState } from 'react';
import { Button, Input } from '@heroui/react';
import { Smile } from 'lucide-react';
import { useAuth } from '../../lib/authContext.js';
import { tx } from '../../i18n/tx.js';

const UNICODE_PRESETS = [
  '✅',
  '❌',
  '⭐',
  '🌙',
  '🔥',
  '🛡️',
  '⚠️',
  '📌',
  '🎉',
  '❤️',
  '👍',
  '👎',
  '💡',
  '🚀',
  '💎',
  '🔒',
  '📝',
  '🤖',
];

export function EmojiPicker({
  value,
  onSelect,
  label = tx('Emoji'),
}: {
  value?: string;
  onSelect: (emojiValue: string) => void;
  label?: string;
}) {
  const { guildSummary } = useAuth();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  const customEmojis = (guildSummary?.emojis ?? []).filter((e) => e.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="relative">
      <Button type="button" variant="outline" size="sm" onPress={() => setOpen((o) => !o)}>
        <Smile className="h-3.5 w-3.5 me-1.5 text-accent" />
        <span>{value || label}</span>
      </Button>

      {open && (
        <div className="absolute z-40 mt-1 w-72 rounded-xl border border-border bg-overlay p-3 shadow-xl space-y-2.5">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Search emojis...')} />
          <div>
            <p className="mb-1 text-xs font-semibold text-muted">{tx('Standard')}</p>
            <div className="grid grid-cols-6 gap-1">
              {UNICODE_PRESETS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    onSelect(em);
                    setOpen(false);
                  }}
                  className="rounded-lg py-1.5 text-center text-base hover:bg-surface-secondary"
                >
                  {em}
                </button>
              ))}
            </div>
          </div>

          {customEmojis.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold text-muted">{tx('Server Emojis')}</p>
              <div className="grid max-h-36 grid-cols-6 gap-1 overflow-y-auto">
                {customEmojis.map((ce) => (
                  <button
                    key={ce.id}
                    type="button"
                    title={`:${ce.name}:`}
                    onClick={() => {
                      onSelect(`<${ce.animated ? 'a' : ''}:${ce.name}:${ce.id}>`);
                      setOpen(false);
                    }}
                    className="flex items-center justify-center rounded-lg p-1 hover:bg-surface-secondary"
                  >
                    <img src={ce.url} alt={ce.name} className="h-6 w-6 object-contain" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
