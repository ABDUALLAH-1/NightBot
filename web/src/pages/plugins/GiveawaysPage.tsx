import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, Chip, Label, Tabs, TextArea, toast } from '@heroui/react';
import { ExternalLink, Plus, RotateCcw, Trash2, Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GIVEAWAY_LIMITS, type GiveawayInput, type GiveawaysConfig } from '@nightbot/shared';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { ConfirmModal } from '../../components/common/ConfirmModal.js';
import { ColorField, DurationField, NumberField, SwitchField, TextField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker, SingleRolePicker } from '../../components/common/RolePicker.js';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { tx, txDate } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { useAuth } from '../../lib/authContext.js';
import { useSectionConfig } from './useSectionConfig.js';

type ListState = 'running' | 'ended';

interface Giveaway {
  _id: string;
  number: number;
  prize: string;
  channelName: string | null;
  url: string | null;
  winnerCount: number;
  entryCount: number;
  status: 'running' | 'ended' | 'cancelled';
  endsAt: string;
  endedAt: string | null;
  winners: Array<{ id: string; name: string }>;
}

const EMPTY: GiveawayInput = {
  channelId: '',
  prize: '',
  description: '',
  winnerCount: 1,
  durationMs: 86_400_000,
  pingRoleId: null,
  requirements: { roleIds: [], minLevel: 0, minAccountDays: 0 },
  bonusEntries: [],
};

function NewGiveaway({ guildId, onStarted }: { guildId: string; onStarted: () => void }) {
  const { guildSummary } = useAuth();
  const [draft, setDraft] = useState<GiveawayInput>(EMPTY);
  const [sending, setSending] = useState(false);
  const change = (patch: Partial<GiveawayInput>) => setDraft((d) => ({ ...d, ...patch }));
  const require = (patch: Partial<GiveawayInput['requirements']>) =>
    change({ requirements: { ...draft.requirements, ...patch } });
  const enabled = Boolean(guildSummary?.enabledPlugins?.giveaways);
  const levelsOn = Boolean(guildSummary?.enabledPlugins?.levels);
  const ready = enabled && draft.channelId && draft.prize.trim() && draft.bonusEntries.every((b) => b.roleId);

  const start = async () => {
    setSending(true);
    await apiFetch(`/api/v1/guilds/${guildId}/giveaways`, { method: 'POST', body: JSON.stringify(draft) })
      .then(() => {
        toast.success(tx('The giveaway has started'));
        setDraft(EMPTY);
        onStarted();
      })
      .catch(() => null); // apiFetch already showed the reason
    setSending(false);
  };

  return (
    <Card className="nb-glow-card">
      <Card.Header>
        <Card.Title>{tx('New Giveaway')}</Card.Title>
      </Card.Header>
      <Card.Content className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={tx('Prize')}
            maxLength={GIVEAWAY_LIMITS.PRIZE}
            value={draft.prize}
            onChange={(prize) => change({ prize })}
          />
          <div>
            <Label>{tx('Post In')}</Label>
            <SingleChannelPicker
              value={draft.channelId || null}
              onChange={(channelId) => change({ channelId: channelId ?? '' })}
            />
          </div>
          <NumberField
            label={tx('Winners')}
            min={1}
            max={GIVEAWAY_LIMITS.WINNERS}
            value={draft.winnerCount}
            onChange={(winnerCount) => change({ winnerCount })}
          />
          <DurationField
            label={tx('Runs For')}
            valueMs={draft.durationMs}
            onChange={(ms) =>
              change({
                durationMs: Math.min(GIVEAWAY_LIMITS.MAX_MS, Math.max(GIVEAWAY_LIMITS.MIN_MS, ms ?? EMPTY.durationMs)),
              })
            }
          />
        </div>
        <div>
          <Label htmlFor="giveaway-description">{tx('Description (Optional)')}</Label>
          <TextArea
            id="giveaway-description"
            className="w-full"
            rows={2}
            maxLength={GIVEAWAY_LIMITS.DESCRIPTION}
            value={draft.description}
            onChange={(e) => change({ description: e.target.value })}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label>{tx('Ping This Role')}</Label>
            <SingleRolePicker value={draft.pingRoleId} onChange={(id) => change({ pingRoleId: id ?? null })} />
          </div>
          <div>
            <Label>{tx('Only for These Roles')}</Label>
            <MultiRolePicker values={draft.requirements.roleIds} onChange={(roleIds) => require({ roleIds })} />
            <p className="mt-1 text-xs text-muted">{tx('One of them is enough. Empty means everyone.')}</p>
          </div>
          <NumberField
            label={tx('Lowest Level')}
            hint={levelsOn ? tx('0 means any level.') : tx('0 means any level. Needs the Levels plugin.')}
            max={500}
            value={draft.requirements.minLevel}
            onChange={(minLevel) => require({ minLevel })}
          />
          <NumberField
            label={tx('Lowest Account Age (Days)')}
            hint={tx('Keeps out accounts made just for the giveaway.')}
            max={3650}
            value={draft.requirements.minAccountDays}
            onChange={(minAccountDays) => require({ minAccountDays })}
          />
        </div>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium">{tx('Bonus Entries')}</p>
              <p className="text-xs text-muted">{tx('Members with these roles get more chances to win.')}</p>
            </div>
            {draft.bonusEntries.length < GIVEAWAY_LIMITS.BONUS_ROLES && (
              <Button
                size="sm"
                variant="secondary"
                onPress={() => change({ bonusEntries: [...draft.bonusEntries, { roleId: '', entries: 1 }] })}
              >
                <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Role')}
              </Button>
            )}
          </div>
          {draft.bonusEntries.map((bonus, idx) => {
            const update = (patch: Partial<typeof bonus>) =>
              change({ bonusEntries: draft.bonusEntries.map((b, i) => (i === idx ? { ...b, ...patch } : b)) });
            return (
              <div
                key={idx}
                className="grid items-start gap-3 rounded-xl border border-border bg-surface-secondary/40 p-3 sm:grid-cols-[1fr_9rem_auto]"
              >
                <div>
                  <Label>{tx('Role')}</Label>
                  <SingleRolePicker value={bonus.roleId} onChange={(roleId) => update({ roleId: roleId ?? '' })} />
                </div>
                <NumberField
                  label={tx('Extra Entries')}
                  min={1}
                  max={GIVEAWAY_LIMITS.BONUS_ENTRIES}
                  value={bonus.entries}
                  onChange={(entries) => update({ entries })}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  isIconOnly
                  className="sm:mt-6"
                  aria-label={tx('Remove bonus role {number}', { number: idx + 1 })}
                  onPress={() => change({ bonusEntries: draft.bonusEntries.filter((_, i) => i !== idx) })}
                >
                  <Trash2 className="h-4 w-4 text-red-400" />
                </Button>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" isDisabled={!ready || sending} onPress={() => void start()}>
            {tx('Start the Giveaway')}
          </Button>
          {!enabled && <p className="text-sm text-warning">{tx('Turn this plugin on first.')}</p>}
        </div>
      </Card.Content>
    </Card>
  );
}

function GiveawayRow({
  giveaway: g,
  onAct,
  onCancel,
}: {
  giveaway: Giveaway;
  onAct: (path: string, body?: object) => void;
  onCancel: () => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface-secondary/40 p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            <span className="text-muted">
              <bdi>#{g.number}</bdi>
            </span>
            <bdi>{g.prize}</bdi>
            {g.status === 'cancelled' && (
              <Chip size="sm" variant="soft">
                <Chip.Label>{tx('Cancelled')}</Chip.Label>
              </Chip>
            )}
          </p>
          <p className="text-xs text-muted">
            {g.status === 'running'
              ? tx('Ends {date}', { date: txDate(g.endsAt) })
              : tx('Ended {date}', { date: txDate(g.endedAt ?? g.endsAt) })}
            {' · '}
            {tx('Entries: {count}', { count: g.entryCount })}
            {' · '}
            {tx('Winners: {count}', { count: g.winnerCount })}
            {g.channelName && (
              <>
                {' · '}
                <bdi>#{g.channelName}</bdi>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {g.url && (
            <a
              href={g.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm text-accent hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" /> {tx('Open in Discord')}
            </a>
          )}
          {g.status === 'running' && (
            <>
              <Button size="sm" variant="outline" onPress={() => onAct(`${g.number}/end`)}>
                <Trophy className="h-3.5 w-3.5 me-1" /> {tx('Draw Now')}
              </Button>
              <Button size="sm" variant="ghost" onPress={onCancel}>
                {tx('Cancel the Giveaway')}
              </Button>
            </>
          )}
          {g.status === 'ended' && g.winners.length > 0 && (
            <Button size="sm" variant="outline" onPress={() => onAct(`${g.number}/reroll`, {})}>
              <RotateCcw className="h-3.5 w-3.5 me-1" /> {tx('Draw All Again')}
            </Button>
          )}
        </div>
      </div>
      {g.winners.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {g.winners.map((winner) => (
            <li key={winner.id} className="flex items-center gap-1 rounded-full bg-default ps-3 text-sm">
              <bdi>{winner.name}</bdi>
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                aria-label={tx('Replace the winner {name}', { name: winner.name })}
                onPress={() => onAct(`${g.number}/reroll`, { replace: winner.id })}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function GiveawayList({ guildId, state, version }: { guildId: string; state: ListState; version: number }) {
  const { t } = useTranslation();
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ giveaways: Giveaway[]; hasMore: boolean } | null>(null);
  const [cancelling, setCancelling] = useState<Giveaway | null>(null);
  const base = `/api/v1/guilds/${guildId}/giveaways`;

  const load = useCallback(
    () =>
      apiFetch<{ giveaways: Giveaway[]; hasMore: boolean }>(`${base}?state=${state}&page=${page}`)
        .then(setData)
        .catch(() => null), // apiFetch already showed the reason
    [base, state, page]
  );
  useEffect(() => {
    void load();
  }, [load, version]);

  const act = (path: string, body?: object) =>
    apiFetch(`${base}/${path}`, { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) })
      .then(() => toast.success(tx('The winners were drawn')))
      .catch(() => null)
      .then(load);
  const cancel = async () => {
    await apiFetch(`${base}/${cancelling?.number}`, { method: 'DELETE' }).catch(() => null);
    setCancelling(null);
    await load();
  };

  if (!data) return <p className="py-10 text-center text-sm text-muted">{t('common.loading')}</p>;
  return (
    <div className="space-y-3">
      {data.giveaways.length === 0 && (
        <p className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted">
          {state === 'running' ? tx('No giveaway is running.') : tx('No giveaway has ended yet.')}
        </p>
      )}
      {data.giveaways.map((g) => (
        <GiveawayRow
          key={g._id}
          giveaway={g}
          onAct={(path, body) => void act(path, body)}
          onCancel={() => setCancelling(g)}
        />
      ))}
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
      <ConfirmModal
        isOpen={Boolean(cancelling)}
        onClose={() => setCancelling(null)}
        onConfirm={cancel}
        title={tx('Cancel This Giveaway?')}
        description={tx('Nobody wins, and all entries are deleted.')}
        confirmLabel={tx('Cancel the Giveaway')}
      />
    </div>
  );
}

export function GiveawaysPage() {
  const { guildId, data, setData, loading, saving, dirty, save, reset } =
    useSectionConfig<GiveawaysConfig>('giveaways');
  const [version, setVersion] = useState(0);

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="giveaways" />
      <Tabs defaultSelectedKey="running" className="space-y-4 pb-20">
        <Tabs.ListContainer>
          <Tabs.List>
            <Tabs.Tab id="running">
              {tx('Running')}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="ended">
              {tx('Ended')}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="settings">
              {tx('Settings')}
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel id="running" className="space-y-6">
          {guildId && (
            <>
              <GiveawayList guildId={guildId} state="running" version={version} />
              <NewGiveaway guildId={guildId} onStarted={() => setVersion((v) => v + 1)} />
            </>
          )}
        </Tabs.Panel>
        <Tabs.Panel id="ended">
          {guildId && <GiveawayList guildId={guildId} state="ended" version={version} />}
        </Tabs.Panel>
        <Tabs.Panel id="settings">
          {loading || !data ? (
            <p className="py-10 text-center text-sm text-muted">{tx('Loading Giveaways...')}</p>
          ) : (
            <Card className="nb-glow-card">
              <Card.Content className="grid gap-5 sm:grid-cols-2">
                <div>
                  <Label>{tx('Roles That Can Run Giveaways')}</Label>
                  <MultiRolePicker
                    values={data.managerRoles}
                    onChange={(managerRoles) => setData({ ...data, managerRoles })}
                  />
                  <p className="mt-1 text-xs text-muted">{tx('For the /giveaway command. Moderators always can.')}</p>
                </div>
                <ColorField label={tx('Color')} value={data.color} onChange={(color) => setData({ ...data, color })} />
                <SwitchField
                  label={tx('Tell Winners in a DM Too')}
                  value={data.dmWinners}
                  onChange={(dmWinners) => setData({ ...data, dmWinners })}
                />
              </Card.Content>
            </Card>
          )}
        </Tabs.Panel>
      </Tabs>
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
