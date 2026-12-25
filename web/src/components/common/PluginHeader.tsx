import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Chip, Switch, toast } from '@heroui/react';
import { BookOpen } from 'lucide-react';
import { PLUGINS_REGISTRY, type PluginId } from '@nightbot/shared';
import { apiFetch } from '../../lib/api.js';
import { useAuth } from '../../lib/authContext.js';
import { useTranslation } from 'react-i18next';
import { txListed } from '../../i18n/tx.js';

export function PluginHeader({ pluginId, extraActions }: { pluginId: PluginId; extraActions?: React.ReactNode }) {
  const { activeGuildId, guildSummary, refreshGuildSummary, hasPagePerm } = useAuth();
  const { t } = useTranslation();
  const [toggling, setToggling] = useState(false);

  const meta = PLUGINS_REGISTRY.find((p) => p.id === pluginId);
  const name = txListed(meta?.defaultName ?? pluginId);
  const enabled = Boolean(guildSummary?.enabledPlugins?.[pluginId]);
  const canToggle = pluginId !== 'settings' && hasPagePerm('overview', 'edit');

  const handleToggle = async (next: boolean) => {
    if (!activeGuildId) return;
    setToggling(true);
    try {
      await apiFetch(`/api/v1/guilds/${activeGuildId}/plugins/${pluginId}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: next }),
      });
      toast.success(`${name} ${next ? t('common.enabled') : t('common.disabled')}`);
      await refreshGuildSummary();
    } catch {
      // apiFetch already showed the reason, and the switch stays where it was.
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-border bg-surface p-5">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-bold text-foreground">{name}</h1>
          <Chip size="sm" color={enabled ? 'success' : 'default'} variant="soft">
            <Chip.Label>{enabled ? t('common.enabled') : t('common.disabled')}</Chip.Label>
          </Chip>
        </div>
        <p className="max-w-2xl text-sm text-muted">{txListed(meta?.defaultDescription ?? '')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {extraActions}
        <Link to={`/docs#${meta?.slug ?? pluginId}`}>
          <Button variant="ghost" size="sm">
            <BookOpen className="h-4 w-4 me-1.5" />
            {t('nav.docs')}
          </Button>
        </Link>
        {canToggle && (
          <Switch isSelected={enabled} onChange={handleToggle} isDisabled={toggling}>
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              {enabled ? t('common.enabled') : t('common.disabled')}
            </Switch.Content>
          </Switch>
        )}
      </div>
    </div>
  );
}
