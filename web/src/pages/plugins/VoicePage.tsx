import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, Chip, Label, toast } from '@heroui/react';
import { Plus, Trash2, TriangleAlert, WandSparkles } from 'lucide-react';
import { VOICE_LIMITS, type VoiceConfig, type VoiceCounter, type VoiceCreator } from '@nightbot/shared';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { NumberField, SelectField, TextField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { SingleRolePicker } from '../../components/common/RolePicker.js';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { tx, txListed, txOptions } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { useAuth } from '../../lib/authContext.js';
import { useSectionConfig } from './useSectionConfig.js';

interface VoiceStatus {
  missingPermissions: string[];
  open: Array<{ id: string; name: string; owner: string; people: number; locked: boolean; hidden: boolean }>;
}

const KINDS = [
  ['members', 'All members'],
  ['online', 'Members online'],
  ['voice', 'People in voice channels'],
  ['boosts', 'Server boosts'],
  ['role', 'Members with a role'],
] as const;

/** The first name of a counter, before staff change it. */
const startName = (kind: VoiceCounter['kind']): string =>
  ({
    members: tx('Members: {count}', { count: '{count}' }),
    online: tx('Online: {count}', { count: '{count}' }),
    voice: tx('In voice: {count}', { count: '{count}' }),
    boosts: tx('Boosts: {count}', { count: '{count}' }),
    role: tx('Role: {count}', { count: '{count}' }),
  })[kind];

const BOX = 'space-y-4 rounded-xl border border-border bg-surface-secondary/40 p-3';

/** Picks a voice channel, or lets NightBot make one. */
function VoiceChannelField(props: {
  label: string;
  kind: 'creator' | 'counter';
  value?: string | null;
  onChange: (channelId: string | null) => void;
}) {
  const { refreshGuildSummary, guildSummary } = useAuth();
  const [making, setMaking] = useState(false);
  const make = async () => {
    setMaking(true);
    await apiFetch<{ id: string }>(`/api/v1/guilds/${guildSummary?.guild.id}/voice/channels`, {
      method: 'POST',
      body: JSON.stringify({ kind: props.kind }),
    })
      .then(async ({ id }) => {
        props.onChange(id);
        toast.success(tx('Made the channel. Save to use it.'));
        await refreshGuildSummary();
      })
      .catch(() => null); // apiFetch already showed the reason
    setMaking(false);
  };
  return (
    <div>
      <Label>{props.label}</Label>
      <SingleChannelPicker
        filter="voice"
        placeholder={tx('Select voice channel...')}
        value={props.value}
        onChange={(id) => props.onChange(id ?? null)}
      />
      {!props.value && (
        <Button size="sm" variant="ghost" className="mt-1" isDisabled={making} onPress={() => void make()}>
          <WandSparkles className="h-3.5 w-3.5 me-1" /> {tx('Make one for me')}
        </Button>
      )}
    </div>
  );
}

interface ListProps {
  data: VoiceConfig;
  onChange: (next: VoiceConfig) => void;
}

function CreatorsCard({ data, onChange }: ListProps) {
  const update = (id: string, patch: Partial<VoiceCreator>) =>
    onChange({ ...data, creators: data.creators.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const add = () =>
    onChange({
      ...data,
      creators: [...data.creators, { id: `c_${Date.now()}`, nameTemplate: tx("{user.nick}'s channel"), userLimit: 0 }],
    });
  return (
    <Card className="nb-glow-card">
      <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <Card.Title>{tx('Temporary Channels')}</Card.Title>
          <Card.Description>
            {tx(
              'Members join a creator channel and get a voice channel of their own. They control it with buttons, and it is deleted when everyone has left.'
            )}
          </Card.Description>
        </div>
        {data.creators.length < VOICE_LIMITS.CREATORS && (
          <Button size="sm" variant="secondary" onPress={add}>
            <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Creator Channel')}
          </Button>
        )}
      </Card.Header>
      <Card.Content className="space-y-3">
        {data.creators.length === 0 && <p className="text-sm text-muted">{tx('No creator channel yet.')}</p>}
        {data.creators.map((creator, idx) => (
          <div key={creator.id} className={BOX}>
            <div className="grid gap-4 sm:grid-cols-2">
              <VoiceChannelField
                kind="creator"
                label={tx('Creator Channel')}
                value={creator.channelId}
                onChange={(channelId) => update(creator.id, { channelId })}
              />
              <div>
                <Label>{tx('Category for New Channels')}</Label>
                <SingleChannelPicker
                  filter="category"
                  placeholder={tx('Next to the creator channel')}
                  value={creator.categoryId}
                  onChange={(categoryId) => update(creator.id, { categoryId: categoryId ?? null })}
                />
              </div>
              <TextField
                label={tx('Name of New Channels')}
                hint={tx('Write {name} for the name of the member.', { name: '{user.nick}' })}
                maxLength={VOICE_LIMITS.NAME}
                value={creator.nameTemplate}
                onChange={(nameTemplate) => update(creator.id, { nameTemplate })}
              />
              <NumberField
                label={tx('How Many People')}
                hint={tx('0 means no limit. The owner can change it.')}
                max={VOICE_LIMITS.USERS}
                value={creator.userLimit}
                onChange={(userLimit) => update(creator.id, { userLimit })}
              />
            </div>
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="ghost"
                aria-label={tx('Remove creator channel {number}', { number: idx + 1 })}
                onPress={() => onChange({ ...data, creators: data.creators.filter((c) => c.id !== creator.id) })}
              >
                <Trash2 className="h-4 w-4 me-1 text-red-400" /> {tx('Remove')}
              </Button>
            </div>
          </div>
        ))}
        <p className="text-xs text-muted">
          {tx('New channels copy the permissions of the creator channel. Moderators can always see and join them.')}
        </p>
      </Card.Content>
    </Card>
  );
}

function CountersCard({ data, onChange }: ListProps) {
  const update = (id: string, patch: Partial<VoiceCounter>) =>
    onChange({ ...data, counters: data.counters.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const add = () =>
    onChange({
      ...data,
      counters: [...data.counters, { id: `n_${Date.now()}`, kind: 'members', template: startName('members') }],
    });
  return (
    <Card className="nb-glow-card">
      <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <Card.Title>{tx('Live Counters')}</Card.Title>
          <Card.Description>
            {tx(
              'Voice channels nobody can join, whose name shows a number. Updated every 10 minutes, because Discord limits renames.'
            )}
          </Card.Description>
        </div>
        {data.counters.length < VOICE_LIMITS.COUNTERS && (
          <Button size="sm" variant="secondary" onPress={add}>
            <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Counter')}
          </Button>
        )}
      </Card.Header>
      <Card.Content className="space-y-3">
        {data.counters.length === 0 && <p className="text-sm text-muted">{tx('No counter yet.')}</p>}
        {data.counters.map((counter, idx) => (
          <div key={counter.id} className={BOX}>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label={tx('What to Count')}
                value={counter.kind}
                options={txOptions(KINDS)}
                onChange={(kind) =>
                  update(counter.id, {
                    kind,
                    // Keeps a name staff wrote themselves.
                    ...(counter.template === startName(counter.kind) ? { template: startName(kind) } : {}),
                  })
                }
              />
              <VoiceChannelField
                kind="counter"
                label={tx('Voice Channel')}
                value={counter.channelId}
                onChange={(channelId) => update(counter.id, { channelId })}
              />
              <div>
                <TextField
                  label={tx('Channel Name')}
                  maxLength={VOICE_LIMITS.NAME}
                  value={counter.template}
                  onChange={(template) => update(counter.id, { template })}
                />
                {!counter.template.includes('{count}') && (
                  <p className="mt-1 text-xs text-warning">
                    {tx('Write {count} where the number goes.', { count: '{count}' })}
                  </p>
                )}
              </div>
              {counter.kind === 'role' && (
                <div>
                  <Label>{tx('Role')}</Label>
                  <SingleRolePicker
                    value={counter.roleId}
                    onChange={(roleId) => update(counter.id, { roleId: roleId ?? null })}
                  />
                </div>
              )}
            </div>
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="ghost"
                aria-label={tx('Remove counter {number}', { number: idx + 1 })}
                onPress={() => onChange({ ...data, counters: data.counters.filter((c) => c.id !== counter.id) })}
              >
                <Trash2 className="h-4 w-4 me-1 text-red-400" /> {tx('Remove')}
              </Button>
            </div>
          </div>
        ))}
      </Card.Content>
    </Card>
  );
}

export function VoicePage() {
  const { guildId, data, setData, loading, saving, dirty, save, reset } = useSectionConfig<VoiceConfig>('voice');
  const [status, setStatus] = useState<VoiceStatus | null>(null);

  const load = useCallback(async () => {
    if (!guildId) return;
    await apiFetch<VoiceStatus>(`/api/v1/guilds/${guildId}/voice`, { silent: true })
      .then(setStatus)
      .catch(() => null);
  }, [guildId]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="voice" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Voice Channels...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          {status && status.missingPermissions.length > 0 && (
            <Card className="border border-warning/40 bg-warning/10" role="alert">
              <Card.Content className="flex items-start gap-2 text-sm">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <p>
                  {tx('Missing permissions: {permissions}.', {
                    permissions: status.missingPermissions.map(txListed).join(', '),
                  })}
                </p>
              </Card.Content>
            </Card>
          )}
          <CreatorsCard data={data} onChange={setData} />
          <CountersCard data={data} onChange={setData} />
          {status && status.open.length > 0 && (
            <Card className="nb-glow-card">
              <Card.Header>
                <Card.Title>{tx('Open Now ({count})', { count: status.open.length })}</Card.Title>
              </Card.Header>
              <Card.Content>
                <ul className="divide-y divide-separator">
                  {status.open.map((channel) => (
                    <li key={channel.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                      <span className="flex min-w-0 flex-wrap items-center gap-2">
                        <bdi className="truncate font-medium">{channel.name}</bdi>
                        {channel.locked && (
                          <Chip size="sm" variant="soft">
                            <Chip.Label>{tx('Locked')}</Chip.Label>
                          </Chip>
                        )}
                        {channel.hidden && (
                          <Chip size="sm" variant="soft">
                            <Chip.Label>{tx('Hidden')}</Chip.Label>
                          </Chip>
                        )}
                      </span>
                      <span className="text-muted">
                        <bdi>{channel.owner}</bdi> · {tx('People: {count}', { count: channel.people })}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card.Content>
            </Card>
          )}
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
