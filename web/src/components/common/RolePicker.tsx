import React, { useState } from 'react';
import { Button, Chip, Input } from '@heroui/react';
import { AlertTriangle, Check, ChevronDown, X } from 'lucide-react';
import { useAuth } from '../../lib/authContext.js';
import { useTranslation } from 'react-i18next';
import { tx } from '../../i18n/tx.js';

export function SingleRolePicker({
  value,
  onChange,
  placeholder,
}: {
  value?: string | null;
  onChange: (roleId: string | undefined) => void;
  placeholder?: string;
}) {
  const { guildSummary } = useAuth();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  const roles = guildSummary?.roles ?? [];
  const filtered = roles.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));
  const selected = roles.find((r) => r.id === value);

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
          <span className="inline-flex items-center gap-2 truncate">
            {selected && (
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: selected.color === '#000000' ? '#94a3b8' : selected.color }}
              />
            )}
            <span>{selected ? selected.name : placeholder || t('common.selectRole')}</span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-muted" />
        </Button>
        {value && (
          <Button type="button" variant="ghost" size="sm" isIconOnly onPress={() => onChange(undefined)}>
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
            {filtered.map((role) => (
              <button
                key={role.id}
                type="button"
                onClick={() => {
                  onChange(role.id);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start text-sm hover:bg-surface-secondary"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: role.color === '#000000' ? '#94a3b8' : role.color }}
                  />
                  <span className="truncate">{role.name}</span>
                  {role.aboveBot && (
                    <span title={tx('Role sits above NightBot')}>
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                    </span>
                  )}
                </span>
                {role.id === value && <Check className="h-3.5 w-3.5 text-accent" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function MultiRolePicker({
  values,
  onChange,
  placeholder,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}) {
  const { guildSummary } = useAuth();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  const roles = guildSummary?.roles ?? [];
  const filtered = roles.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));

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
          {placeholder || t('common.selectRoles')} ({values.length})
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-muted" />
      </Button>

      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {values.map((id) => {
            const role = roles.find((r) => r.id === id);
            return (
              <Chip key={id} size="sm" variant="soft" color="accent" className="gap-1">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: !role || role.color === '#000000' ? '#3B82F6' : role.color }}
                />
                <Chip.Label>@{role?.name ?? id}</Chip.Label>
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
            {filtered.map((role) => {
              const checked = values.includes(role.id);
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => toggleId(role.id)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start text-sm hover:bg-surface-secondary"
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: role.color === '#000000' ? '#94a3b8' : role.color }}
                    />
                    <span className="truncate">{role.name}</span>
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
