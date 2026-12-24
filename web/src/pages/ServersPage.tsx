import React from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Chip } from '@heroui/react';
import { ArrowRight, Pin, Plus, ShieldCheck } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.js';
import { useAuth } from '../lib/authContext.js';
import { useTranslation } from 'react-i18next';
import { tx } from '../i18n/tx.js';

export function ServersPage() {
  const { loading, authenticated, guilds, preferences, updatePreferences } = useAuth();
  const { t } = useTranslation();

  if (loading) {
    return (
      <AppShell>
        <p className="py-12 text-center text-sm text-muted">{t('common.loading')}</p>
      </AppShell>
    );
  }

  if (!authenticated) {
    return (
      <AppShell>
        <Card className="mx-auto mt-12 max-w-md nb-glow-card p-4 text-center">
          <Card.Header>
            <Card.Title>{t('nav.login')}</Card.Title>
          </Card.Header>
          <Card.Content className="space-y-4">
            <p className="text-sm text-muted">
              {tx('Authenticate with Discord to view your servers and permissions.')}
            </p>
            <Button
              variant="primary"
              onPress={() => {
                window.location.href = '/api/v1/auth/login';
              }}
            >
              {t('nav.login')}
            </Button>
          </Card.Content>
        </Card>
      </AppShell>
    );
  }

  const pinnedSet = new Set(preferences.pinnedGuildIds ?? []);
  const togglePin = (id: string) => {
    const next = pinnedSet.has(id)
      ? preferences.pinnedGuildIds.filter((x) => x !== id)
      : [...preferences.pinnedGuildIds, id];
    void updatePreferences({ pinnedGuildIds: next });
  };

  const sorted = [...guilds].sort((a, b) => {
    const ap = pinnedSet.has(a.id) ? 0 : 1;
    const bp = pinnedSet.has(b.id) ? 0 : 1;
    if (ap !== bp) return ap - bp;
    if (a.botPresent !== b.botPresent) return a.botPresent ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const lastGuild = preferences.lastGuildId
    ? guilds.find((g) => g.id === preferences.lastGuildId && g.botPresent)
    : null;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">{t('servers.title')}</h1>
            <p className="text-sm text-muted">{t('servers.subtitle')}</p>
          </div>
          {preferences.showQuickReturn && lastGuild && (
            <Link to={`/dashboard/${lastGuild.id}`}>
              <Button variant="primary" size="sm">
                {t('servers.quickReturn')}: {lastGuild.name}
                <ArrowRight className="h-4 w-4 ms-1.5" />
              </Button>
            </Link>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sorted.map((g) => {
            const pinned = pinnedSet.has(g.id);
            return (
              <Card key={g.id} className="nb-glow-card">
                <Card.Header className="flex flex-row items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {g.icon ? (
                      <img src={g.icon} alt="" className="h-11 w-11 rounded-full border border-border shrink-0" />
                    ) : (
                      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent/20 font-bold text-accent shrink-0">
                        {g.name.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0">
                      <Card.Title className="truncate text-base">{g.name}</Card.Title>
                      <div className="mt-1 flex items-center gap-1.5">
                        {g.owner && (
                          <Chip size="sm" color="accent" variant="soft">
                            <Chip.Label className="inline-flex items-center gap-1">
                              <ShieldCheck className="h-3 w-3" /> {tx('Owner')}
                            </Chip.Label>
                          </Chip>
                        )}
                        <Chip size="sm" color={g.botPresent ? 'success' : 'default'} variant="soft">
                          <Chip.Label>{g.botPresent ? tx('NightBot Active') : tx('Not Added')}</Chip.Label>
                        </Chip>
                      </div>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    isIconOnly
                    aria-label={pinned ? t('servers.unpin') : t('servers.pin')}
                    onPress={() => togglePin(g.id)}
                  >
                    <Pin className={`h-4 w-4 ${pinned ? 'text-accent fill-accent' : 'text-muted'}`} />
                  </Button>
                </Card.Header>

                <Card.Footer className="flex justify-end pt-2">
                  {g.botPresent ? (
                    <Link to={`/dashboard/${g.id}`} onClick={() => void updatePreferences({ lastGuildId: g.id })}>
                      <Button variant="primary" size="sm">
                        {t('servers.manage')}
                        <ArrowRight className="h-3.5 w-3.5 ms-1" />
                      </Button>
                    </Link>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      onPress={() => {
                        window.location.href = `/api/v1/invite?guildId=${g.id}`;
                      }}
                    >
                      <Plus className="h-3.5 w-3.5 me-1" />
                      {t('servers.inviteBot')}
                    </Button>
                  )}
                </Card.Footer>
              </Card>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
