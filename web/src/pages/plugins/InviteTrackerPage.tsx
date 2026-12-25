import React, { useEffect, useState } from 'react';
import { Card, Label } from '@heroui/react';
import { TriangleAlert } from 'lucide-react';
import type { InviteTrackerConfig } from '@nightbot/shared';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { NumberField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { tx } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { useSectionConfig } from './useSectionConfig.js';

interface InviteStatus {
  canSeeInvites: boolean;
  top: Array<{ userId: string; name: string; count: number }>;
}

export function InviteTrackerPage() {
  const { guildId, data, setData, loading, saving, dirty, save, reset } =
    useSectionConfig<InviteTrackerConfig>('inviteTracker');
  const [status, setStatus] = useState<InviteStatus | null>(null);

  useEffect(() => {
    if (!guildId) return;
    apiFetch<InviteStatus>(`/api/v1/guilds/${guildId}/invite-tracker`, { silent: true })
      .then(setStatus)
      .catch(() => null);
  }, [guildId]);

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="invite-tracker" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading the Invite Tracker...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          {status && !status.canSeeInvites && (
            <Card className="border border-warning/40 bg-warning/10" role="alert">
              <Card.Content className="flex items-start gap-2 text-sm">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <p>
                  {tx(
                    'NightBot needs the permission Manage Server to see invites. Until then it cannot tell who invited whom.'
                  )}
                </p>
              </Card.Content>
            </Card>
          )}
          <Card className="nb-glow-card">
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{tx('Log Channel')}</Label>
                <SingleChannelPicker
                  value={data.logChannelId}
                  onChange={(logChannelId) => setData({ ...data, logChannelId })}
                />
                <p className="mt-1 text-xs text-muted">{tx('Shows who invited each new member.')}</p>
              </div>
              <NumberField
                label={tx('Lowest Account Age (Days)')}
                hint={tx('Younger accounts count as fake and give no credit.')}
                max={365}
                value={data.minAccountDays}
                onChange={(minAccountDays) => setData({ ...data, minAccountDays })}
              />
              <p className="text-sm text-muted sm:col-span-2">
                {tx(
                  'An invite stops counting when the member leaves. In your join message you can write {inviter} for who invited them, and {uses} for how many people that is now.',
                  {
                    inviter: '{invite.inviter}',
                    uses: '{invite.uses}',
                  }
                )}
              </p>
            </Card.Content>
          </Card>
          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Most Invites')}</Card.Title>
            </Card.Header>
            <Card.Content>
              {!status || status.top.length === 0 ? (
                <p className="text-sm text-muted">
                  {tx('Nobody has invited anyone yet. NightBot counts from the moment this plugin is on.')}
                </p>
              ) : (
                <ol className="divide-y divide-separator">
                  {status.top.map((entry, i) => (
                    <li key={entry.userId} className="flex items-center gap-3 py-2 text-sm">
                      <span className="w-7 shrink-0 text-center text-muted">{i + 1}</span>
                      <bdi className="min-w-0 flex-1 truncate">{entry.name}</bdi>
                      <span className="shrink-0 font-semibold">{entry.count}</span>
                    </li>
                  ))}
                </ol>
              )}
            </Card.Content>
          </Card>
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
