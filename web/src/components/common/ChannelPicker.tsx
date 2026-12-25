import React, { useMemo, useState } from 'react';
import { Button, Chip, Input } from '@heroui/react';
import { Hash, Folder, Check, ChevronDown, X } from 'lucide-react';
import { useAuth } from '../../lib/authContext.js';
import { useTranslation } from 'react-i18next';
import { tx } from '../../i18n/tx.js';

/** Discord's number for a normal voice channel. */
const GUILD_VOICE = 2;

interface PickerPropsBase {
  /** `postable` is any channel NightBot can post a suggestion in: text or forum. */
  filter?: 'text' | 'category' | 'forum' | 'postable' | 'voice' | 'all';
  placeholder?: string;
}

export function SingleChannelPicker({
  value,
  onChange,
  filter = 'text',
  placeholder,
}: PickerPropsBase & {
  value?: string | null;
  onChange: (channelId: string | undefined) => void;
}) {
  const { guildSummary } = useAuth();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  const channels = useMemo(() => {
    return (guildSummary?.channels ?? []).filter((c) => {
      if (filter === 'category') return c.isCategory;
      if (filter === 'forum') return c.isForum;
      if (filter === 'voice') return c.type === GUILD_VOICE;
      if (filter === 'postable') return (c.isText || c.isForum) && !c.isCategory;
      if (filter === 'text') return c.isText && !c.isCategory;
      return true;
    });
  }, [guildSummary, filter]);

  const filtered = channels.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  const selected = channels.find((c) => c.id === value);

  return (
    <div className="relative">
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full justify-between font-normal"
          onPress={() => setOpen((o) => !o)}
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            {selected?.isCategory ? (
              <Folder className="h-3.5 w-3.5 text-muted" />
            ) : (
              <Hash className="h-3.5 w-3.5 text-muted" />
            )}
            <span>{selected ? selected.name : placeholder || t('common.selectChannel')}</span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-muted shrink-0" />
        </Button>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            isIconOnly
            aria-label={tx('Clear channel')}
            onPress={() => onChange(undefined)}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      {open && (
        <div className="absolute z-40 mt-1 w-full min-w-[14rem] rounded-xl border border-border bg-overlay p-2 shadow-xl">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('common.search')}
            className="mb-2"
            autoFocus
          />
          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {filtered.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  onChange(ch.id);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start text-sm hover:bg-surface-secondary"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  {ch.isCategory ? (
                    <Folder className="h-3.5 w-3.5 text-muted" />
                  ) : (
                    <Hash className="h-3.5 w-3.5 text-muted" />
                  )}
                  {ch.name}
                </span>
                {ch.id === value && <Check className="h-3.5 w-3.5 text-accent" />}
              </button>
            ))}
            {filtered.length === 0 && (
              <p className="px-2 py-3 text-center text-xs text-muted">{t('common.noResults')}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function MultiChannelPicker({
  values,
  onChange,
  filter = 'text',
  placeholder,
}: PickerPropsBase & {
  values: string[];
  onChange: (next: string[]) => void;
}) {
  const { guildSummary } = useAuth();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  const channels = useMemo(() => {
    return (guildSummary?.channels ?? []).filter((c) => {
      if (filter === 'category') return c.isCategory;
      if (filter === 'forum') return c.isForum;
      if (filter === 'postable') return (c.isText || c.isForum) && !c.isCategory;
      if (filter === 'text') return c.isText && !c.isCategory;
      return true;
    });
  }, [guildSummary, filter]);

  const filtered = channels.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));

  const toggleId = (id: string) => {
    onChange(values.includes(id) ? values.filter((x) => x !== id) : [...values, id]);
  };

  return (
    <div className="relative space-y-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full justify-between font-normal"
        onPress={() => setOpen((o) => !o)}
      >
        <span>
          {placeholder || t('common.selectChannels')} ({values.length})
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-muted" />
      </Button>

      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {values.map((id) => {
            const ch = channels.find((c) => c.id === id);
            return (
              <Chip key={id} size="sm" variant="soft" color="accent" className="gap-1">
                <Chip.Label>#{ch?.name ?? id}</Chip.Label>
                <button type="button" onClick={() => toggleId(id)} aria-label={tx('Remove')}>
                  <X className="h-3 w-3" />
                </button>
              </Chip>
            );
          })}
        </div>
      )}

      {open && (
        <div className="absolute z-40 mt-1 w-full min-w-[14rem] rounded-xl border border-border bg-overlay p-2 shadow-xl">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('common.search')}
            className="mb-2"
            autoFocus
          />
          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {filtered.map((ch) => {
              const checked = values.includes(ch.id);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => toggleId(ch.id)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start text-sm hover:bg-surface-secondary"
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    {ch.isCategory ? (
                      <Folder className="h-3.5 w-3.5 text-muted" />
                    ) : (
                      <Hash className="h-3.5 w-3.5 text-muted" />
                    )}
                    {ch.name}
                  </span>
                  {checked && <Check className="h-3.5 w-3.5 text-accent" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
