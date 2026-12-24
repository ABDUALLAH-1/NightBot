import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Chip, Tabs } from '@heroui/react';
import { Activity } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.js';
import { ResponsiveTable } from '../components/common/ResponsiveTable.js';
import { apiFetch } from '../lib/api.js';
import { useTranslation } from 'react-i18next';
import { tx, txListed } from '../i18n/tx.js';

interface UsageLogEntry {
  _id: string;
  kind: 'dashboard' | 'command';
  actorId: string;
  actorTag: string;
  summary: string;
  dangerous: boolean;
  createdAt: string;
}

export function UsageLogsPage() {
  const { guildId } = useParams();
  const { t } = useTranslation();
  const [kind, setKind] = useState<'dashboard' | 'command'>('dashboard');
  const [logs, setLogs] = useState<UsageLogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!guildId) return;
    setLoading(true);
    void apiFetch<{ logs: UsageLogEntry[] }>(`/api/v1/guilds/${guildId}/usage-logs?kind=${kind}`)
      .then((res) => setLogs(res.logs))
      .finally(() => setLoading(false));
  }, [guildId, kind]);

  return (
    <AppShell showSidebar>
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/20 text-accent">
            <Activity className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-bold">{t('nav.usageLogs')}</h1>
            <p className="text-sm text-muted">
              {tx('Latest 50 dashboard audit events and moderation/command invocations.')}
            </p>
          </div>
        </div>

        <Tabs
          selectedKey={kind}
          onSelectionChange={(k) => {
            if (k === 'dashboard' || k === 'command') setKind(k);
          }}
        >
          <Tabs.ListContainer>
            <Tabs.List>
              <Tabs.Tab id="dashboard">
                {tx('Dashboard Logs')}
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="command">
                {tx('Command Logs')}
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>

        {loading ? (
          <p className="py-10 text-center text-sm text-muted">{t('common.loading')}</p>
        ) : (
          <ResponsiveTable
            caption={tx('Usage Logs')}
            rows={logs}
            columns={[
              {
                key: 'actor',
                header: tx('User'),
                render: (row) => (
                  <div>
                    <div className="font-medium text-foreground">{row.actorTag}</div>
                    <div className="text-xs text-muted font-mono">{row.actorId}</div>
                  </div>
                ),
              },
              {
                key: 'summary',
                header: tx('Action'),
                render: (row) => (
                  <div className="flex items-center gap-2">
                    <span dir="auto">{txListed(row.summary)}</span>
                    {row.dangerous && (
                      <Chip size="sm" color="danger" variant="soft">
                        <Chip.Label>{tx('Dangerous')}</Chip.Label>
                      </Chip>
                    )}
                  </div>
                ),
              },
              {
                key: 'time',
                header: tx('Time'),
                render: (row) => <span className="text-xs text-muted">{new Date(row.createdAt).toLocaleString()}</span>,
              },
            ]}
          />
        )}
      </div>
    </AppShell>
  );
}
