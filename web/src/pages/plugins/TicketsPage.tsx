import React, { useEffect, useState } from 'react';
import { Button, Card, Tabs, toast } from '@heroui/react';
import { ExternalLink, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TicketsConfig } from '@nightbot/shared';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { ResponsiveTable, type TableColumnDef } from '../../components/common/ResponsiveTable.js';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { tx, txDate, txListed } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { TicketSettings } from './TicketSettings.js';
import { useSectionConfig } from './useSectionConfig.js';

type ListState = 'open' | 'closed';

interface TicketRow {
  _id: string;
  number: number;
  typeName: string;
  opener: string;
  claimedBy: string | null;
  closedBy: string | null;
  closeReason: string;
  createdAt: string;
  closedAt: string | null;
  messageCount: number;
  url: string | null;
}

interface TicketPage {
  tickets: TicketRow[];
  hasMore: boolean;
  missingPermissions: string[];
}

function columnsFor(state: ListState): TableColumnDef<TicketRow>[] {
  const text = (value: string | null) => <bdi>{value || '—'}</bdi>;
  return [
    {
      key: 'number',
      header: tx('Ticket'),
      render: (t) => <bdi className="font-medium">{`#${t.number} ${t.typeName}`}</bdi>,
    },
    { key: 'opener', header: tx('Opened By'), render: (t) => text(t.opener) },
    { key: 'claimedBy', header: tx('Handled By'), render: (t) => text(t.claimedBy) },
    ...(state === 'closed'
      ? [
          { key: 'closedBy', header: tx('Closed By'), render: (t: TicketRow) => text(t.closedBy) },
          { key: 'reason', header: tx('Reason'), render: (t: TicketRow) => text(t.closeReason) },
        ]
      : []),
    {
      key: 'date',
      header: state === 'open' ? tx('Opened On') : tx('Closed On'),
      render: (t) => (
        <span className="text-xs text-muted">
          {txDate(state === 'closed' && t.closedAt ? t.closedAt : t.createdAt)}
        </span>
      ),
    },
    {
      key: 'link',
      header: state === 'open' ? tx('Channel') : tx('Transcript'),
      render: (t) =>
        t.url ? (
          <a
            href={t.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-accent hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" /> {tx('Open in Discord')}
          </a>
        ) : (
          '—'
        ),
    },
  ];
}

function TicketList({ guildId, state }: { guildId: string; state: ListState }) {
  const { t } = useTranslation();
  const [page, setPage] = useState(0);
  const [data, setData] = useState<TicketPage | null>(null);

  useEffect(() => {
    let current = true;
    void apiFetch<TicketPage>(`/api/v1/guilds/${guildId}/tickets?state=${state}&page=${page}`)
      .then((res) => current && setData(res))
      .catch(() => null); // apiFetch already showed the reason
    return () => {
      current = false;
    };
  }, [guildId, state, page]);

  if (!data) return <p className="py-10 text-center text-sm text-muted">{t('common.loading')}</p>;
  return (
    <div className="space-y-3">
      <ResponsiveTable
        caption={state === 'open' ? tx('Open Tickets') : tx('Closed Tickets')}
        rows={data.tickets}
        columns={columnsFor(state)}
        emptyText={state === 'open' ? tx('No open tickets.') : tx('No closed tickets yet.')}
      />
      {(page > 0 || data.hasMore) && (
        <div className="flex items-center justify-center gap-2">
          <Button size="sm" variant="outline" isDisabled={page === 0} onPress={() => setPage((p) => p - 1)}>
            {tx('Newer')}
          </Button>
          <Button size="sm" variant="outline" isDisabled={!data.hasMore} onPress={() => setPage((p) => p + 1)}>
            {tx('Older')}
          </Button>
        </div>
      )}
    </div>
  );
}

export function TicketsPage() {
  const { guildId, data, setData, loading, saving, dirty, save, reset } = useSectionConfig<TicketsConfig>('tickets');
  const [missing, setMissing] = useState<string[]>([]);

  useEffect(() => {
    if (!guildId) return;
    apiFetch<TicketPage>(`/api/v1/guilds/${guildId}/tickets`, { silent: true })
      .then((res) => setMissing(res.missingPermissions))
      .catch(() => null);
  }, [guildId]);

  const publish = (panelId: string) =>
    apiFetch<{ result: 'posted' | 'updated' }>(`/api/v1/guilds/${guildId}/tickets/panels/${panelId}/publish`, {
      method: 'POST',
    })
      .then((res) => toast.success(res.result === 'updated' ? tx('Updated the panel') : tx('Posted the panel')))
      .catch(() => null); // apiFetch already showed the reason

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="tickets" />
      {missing.length > 0 && (
        <Card className="mb-6 border border-warning/40 bg-warning/10" role="alert">
          <Card.Content className="flex items-start gap-2 text-sm">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <p>
              {tx('NightBot needs these permissions for tickets: {permissions}.', {
                permissions: missing.map(txListed).join(', '),
              })}
            </p>
          </Card.Content>
        </Card>
      )}
      <Tabs defaultSelectedKey="setup" className="space-y-4 pb-20">
        <Tabs.ListContainer>
          <Tabs.List>
            <Tabs.Tab id="setup">
              {tx('Setup')}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="open">
              {tx('Open Tickets')}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="closed">
              {tx('Closed Tickets')}
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel id="setup">
          {loading || !data ? (
            <p className="py-10 text-center text-sm text-muted">{tx('Loading Tickets...')}</p>
          ) : (
            <TicketSettings data={data} onChange={setData} dirty={dirty} onPublish={(id) => void publish(id)} />
          )}
        </Tabs.Panel>
        <Tabs.Panel id="open">{guildId && <TicketList guildId={guildId} state="open" />}</Tabs.Panel>
        <Tabs.Panel id="closed">{guildId && <TicketList guildId={guildId} state="closed" />}</Tabs.Panel>
      </Tabs>
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
