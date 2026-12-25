import React, { useState } from 'react';
import { Chip, Input } from '@heroui/react';
import { X } from 'lucide-react';
import { tx } from '../../i18n/tx.js';

export function TagInput({
  values,
  onChange,
  placeholder = tx('Type & press Enter...'),
  maxItems = 100,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  maxItems?: number;
}) {
  const [draft, setDraft] = useState('');

  const addToken = () => {
    const clean = draft.trim();
    if (!clean) return;
    if (values.length >= maxItems) return;
    if (!values.includes(clean)) {
      onChange([...values, clean]);
    }
    setDraft('');
  };

  return (
    <div className="space-y-2">
      <Input
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            addToken();
          }
        }}
      />
      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {values.map((v) => (
            <Chip key={v} size="sm" color="accent" variant="soft" className="gap-1">
              <Chip.Label>{v}</Chip.Label>
              <button
                type="button"
                aria-label={tx('Remove {v}', { v })}
                onClick={() => onChange(values.filter((x) => x !== v))}
                className="rounded-full p-0.5 hover:bg-white/10"
              >
                <X className="h-3 w-3" />
              </button>
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}
