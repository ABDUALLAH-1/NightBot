import React from 'react';
import { useAuth } from '../../lib/authContext.js';
import { Label } from '@heroui/react';
import { tx } from '../../i18n/tx.js';

export function StickerPicker({
  value,
  onChange,
}: {
  value?: string;
  onChange: (stickerId: string | undefined) => void;
}) {
  const { guildSummary } = useAuth();
  const stickers = guildSummary?.stickers ?? [];

  return (
    <div className="space-y-1.5">
      <Label>{tx('Server Sticker (Optional)')}</Label>
      <select
        aria-label={tx('Server Sticker')}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm text-foreground"
      >
        <option value="">{tx('None')}</option>
        {stickers.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </div>
  );
}
