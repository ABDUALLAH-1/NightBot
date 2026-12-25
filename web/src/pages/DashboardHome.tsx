import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { Card, Chip, Switch, toast } from '@heroui/react';
import { Activity, Blocks, Gavel, Lightbulb, Users } from 'lucide-react';
import { PLUGINS_REGISTRY, type PluginId } from '@nightbot/shared';
import { AppShell } from '../components/layout/AppShell.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { useTranslation } from 'react-i18next';
import { tx, txListed, txNodes, txWord } from '../i18n/tx.js';

export function DashboardHome() {
  const { guildId } = useParams();
  const { guildSummary, guildLoading, refreshGuildSummary, hasPagePerm } = useAuth();
  const { t } = useTranslation();

  const togglePlugin = async (pluginId: PluginId, enabled: boolean) => {
    if (!guildId) return;
    try {
      await apiFetch(`/api/v1/guilds/${guildId}/plugins/${pluginId}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      });
    } catch {
      return; // apiFetch already showed the reason
    }
    const name = txListed(PLUGINS_REGISTRY.find((p) => p.id === pluginId)?.defaultName ?? pluginId);
    toast.success(`${name} ${enabled ? t('common.enabled') : t('common.disabled')}`);
    await refreshGuildSummary();
  };

  return (
    <AppShell showSidebar>
      {guildLoading && !guildSummary ? (
        <p className="py-12 text-center text-sm text-muted">{t('common.loading')}</p>
      ) : !guildSummary ? (
        <Card className="p-6 text-center text-sm text-muted">
          {tx('Could not load server dashboard. Ensure NightBot is in this server and you have permissions.')}
        </Card>
      ) : (
        <div className="space-y-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {guildSummary.guild.iconUrl && (
                <img src={guildSummary.guild.iconUrl} alt="" className="h-12 w-12 rounded-2xl border border-border" />
              )}
              <div>
                <h1 className="text-2xl font-bold">{guildSummary.guild.name}</h1>
                <p className="text-sm text-muted">
                  {txNodes('Prefix: {code} • Boost Level {premiumTier}', {
                    code: <code className="text-accent">{guildSummary.core.prefix}</code>,
                    premiumTier: guildSummary.guild.premiumTier,
                  })}
                </p>
              </div>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: t('overview.members'), val: guildSummary.guild.memberCount, icon: Users, color: 'text-accent' },
              {
                label: t('overview.activeCases'),
                val: guildSummary.stats.activeCases,
                icon: Activity,
                color: 'text-accent',
              },
              {
                label: t('overview.openSuggestions'),
                val: guildSummary.stats.openSuggestions,
                icon: Lightbulb,
                color: 'text-emerald-400',
              },
              {
                label: t('overview.pendingAppeals'),
                val: guildSummary.stats.pendingAppeals,
                icon: Gavel,
                color: 'text-amber-400',
              },
            ].map((kpi) => (
              <Card key={kpi.label} className="nb-glow-card">
                <Card.Content className="flex flex-row items-center justify-between p-4">
                  <div>
                    <p className="text-xs font-medium text-muted">{kpi.label}</p>
                    <p className={`mt-1 text-2xl font-extrabold ${kpi.color}`}>{kpi.val}</p>
                  </div>
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-secondary">
                    <kpi.icon className={`h-5 w-5 ${kpi.color}`} />
                  </span>
                </Card.Content>
              </Card>
            ))}
          </div>

          {/* Plugins */}
          <div className="space-y-4">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Blocks className="h-5 w-5 text-accent" />
              {t('overview.pluginsGrid', { total: PLUGINS_REGISTRY.filter((p) => p.id !== 'settings').length })}
            </h2>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {PLUGINS_REGISTRY.map((plugin) => {
                const isEnabled = Boolean(guildSummary.enabledPlugins?.[plugin.id]);
                const path =
                  plugin.id === 'settings' ? `/dashboard/${guildId}/settings` : `/dashboard/${guildId}/${plugin.slug}`;
                return (
                  <Card key={plugin.id} className="nb-glow-card flex flex-col justify-between">
                    <Card.Header className="flex flex-row items-start justify-between gap-2 pb-2">
                      <div>
                        <Link to={path} className="font-semibold text-base hover:text-accent transition-colors">
                          {txListed(plugin.defaultName)}
                        </Link>
                        <div className="mt-1">
                          <Chip size="sm" variant="soft" color={isEnabled ? 'success' : 'default'}>
                            <Chip.Label>{txWord(plugin.category)}</Chip.Label>
                          </Chip>
                        </div>
                      </div>
                      {plugin.id !== 'settings' && hasPagePerm('overview', 'edit') && (
                        <Switch
                          aria-label={txListed(plugin.defaultName)}
                          isSelected={isEnabled}
                          onChange={(v) => void togglePlugin(plugin.id, v)}
                        >
                          <Switch.Content>
                            <Switch.Control>
                              <Switch.Thumb />
                            </Switch.Control>
                          </Switch.Content>
                        </Switch>
                      )}
                    </Card.Header>
                    <Card.Content className="text-xs text-muted leading-relaxed">
                      {txListed(plugin.defaultDescription)}
                    </Card.Content>
                  </Card>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
