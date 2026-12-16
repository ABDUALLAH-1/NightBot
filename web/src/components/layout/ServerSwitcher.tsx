import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Chip } from '@heroui/react';
import { ChevronDown, Plus, Server } from 'lucide-react';
import { useAuth } from '../../lib/authContext.js';
import { useTranslation } from 'react-i18next';

export function ServerSwitcher() {
  const { guilds, activeGuildId, guildSummary, preferences } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const pinnedIds = new Set(preferences.pinnedGuildIds ?? []);
  const sorted = [...guilds].sort((a, b) => {
    const ap = pinnedIds.has(a.id) ? 0 : 1;
    const bp = pinnedIds.has(b.id) ? 0 : 1;
    if (ap !== bp) return ap - bp;
    if (a.botPresent !== b.botPresent) return a.botPresent ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const activeName =
    guildSummary?.guild.name ??
    guilds.find((g) => g.id === activeGuildId)?.name ??
    t('nav.servers');

  return (
    <div className="relative">
      <Button
        variant="secondary"
        size="sm"
        className="max-w-[14rem] justify-between gap-2 border border-border"
        onPress={() => setOpen((o) => !o)}
      >
        <span className="inline-flex items-center gap-2 truncate">
          {guildSummary?.guild.iconUrl ? (
            <img src={guildSummary.guild.iconUrl} alt="" className="h-4 w-4 rounded-full" />
          ) : (
            <Server className="h-3.5 w-3.5 text-[#38BDF8] shrink-0" />
          )}
          <span className="truncate font-medium">{activeName}</span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-muted shrink-0" />
      </Button>

      {open && (
        <div className="absolute start-0 z-50 mt-2 w-72 rounded-2xl border border-border bg-overlay p-2 shadow-2xl">
          <div className="max-h-72 overflow-y-auto space-y-1">
            {sorted.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  if (g.botPresent) {
                    navigate(`/dashboard/${g.id}`);
                  } else {
                    window.location.href = `/api/v1/invite?guildId=${g.id}`;
                  }
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-start text-sm transition-colors hover:bg-surface-secondary ${
                  g.id === activeGuildId ? 'bg-[#006FEE]/15 text-[#38BDF8]' : ''
                }`}
              >
                <span className="inline-flex items-center gap-2 truncate">
                  {g.icon ? (
                    <img src={g.icon} alt="" className="h-6 w-6 rounded-full" />
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-surface-tertiary text-xs font-bold">
                      {g.name.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <span className="truncate">{g.name}</span>
                </span>
                {!g.botPresent && (
                  <Chip size="sm" variant="soft" color="accent">
                    <Chip.Label>{t('common.add')}</Chip.Label>
                  </Chip>
                )}
              </button>
            ))}
          </div>
          <div className="mt-2 border-t border-separator pt-2">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/servers');
              }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-muted hover:bg-surface-secondary hover:text-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('servers.title')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
