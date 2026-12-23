import React from 'react';
import { Button, Card, Input, Label, Switch } from '@heroui/react';
import { Plus, Trash2 } from 'lucide-react';
import type { LoggingConfig, LoggingEventKey } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { MultiChannelPicker, SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { useSectionConfig } from './useSectionConfig.js';

const LOG_EVENTS: Array<{ key: LoggingEventKey; label: string }> = [
  { key: 'messageDelete', label: 'Message Delete' },
  { key: 'messageEdit', label: 'Message Edit' },
  { key: 'bulkMessageDelete', label: 'Bulk Message Delete (.txt transcript)' },
  { key: 'memberJoin', label: 'Member Join' },
  { key: 'memberLeave', label: 'Member Leave' },
  { key: 'memberBan', label: 'Member Ban' },
  { key: 'memberUnban', label: 'Member Unban' },
  { key: 'memberKick', label: 'Member Kick' },
  { key: 'memberUpdate', label: 'Member Update' },
  { key: 'roleCreate', label: 'Role Create' },
  { key: 'roleDelete', label: 'Role Delete' },
  { key: 'roleUpdate', label: 'Role Update' },
  { key: 'channelCreate', label: 'Channel Create' },
  { key: 'channelDelete', label: 'Channel Delete' },
  { key: 'channelUpdate', label: 'Channel Update' },
  { key: 'voiceJoin', label: 'Voice Channel Join' },
  { key: 'voiceLeave', label: 'Voice Channel Leave' },
  { key: 'voiceSwitch', label: 'Voice Channel Switch' },
  { key: 'inviteCreate', label: 'Invite Create' },
  { key: 'inviteDelete', label: 'Invite Delete' },
  { key: 'discordAutomodActionExecution', label: 'Automod Execution' },
];

export function LoggingPage() {
  const { data, setData, loading, saving, dirty, save, reset } = useSectionConfig<LoggingConfig>('logging');

  const toggleEvent = (key: LoggingEventKey, enabled: boolean) => {
    if (!data) return;
    const prev = data.events[key] ?? { enabled: false };
    setData({
      ...data,
      events: { ...data.events, [key]: { ...prev, enabled } },
    });
  };

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="logging" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">Loading Logging configuration...</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>Default Log Channel</Label>
                <SingleChannelPicker
                  value={data.defaultChannelId}
                  onChange={(defaultChannelId) => setData({ ...data, defaultChannelId })}
                />
              </div>
              <div>
                <Label>Format Mode</Label>
                <select
                  value={data.mode}
                  onChange={(e) => setData({ ...data, mode: e.target.value as 'embed' | 'compact' })}
                  className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                >
                  <option value="embed">Rich Embeds</option>
                  <option value="compact">Compact Lines</option>
                </select>
              </div>
              <div>
                <Label>Ignored Channels</Label>
                <MultiChannelPicker
                  values={data.ignoredChannels}
                  onChange={(ignoredChannels) => setData({ ...data, ignoredChannels })}
                />
              </div>
              <div>
                <Label>Ignored Roles</Label>
                <MultiRolePicker
                  values={data.ignoredRoles}
                  onChange={(ignoredRoles) => setData({ ...data, ignoredRoles })}
                />
              </div>
              <div>
                <Label>PluralKit Proxy Cleanup Delay (ms)</Label>
                <Input
                  type="number"
                  min={0}
                  max={3000}
                  value={String(data.pluralKitGraceMs)}
                  onChange={(e) => setData({ ...data, pluralKitGraceMs: Number(e.target.value) || 0 })}
                />
              </div>
              <div className="flex items-end pb-1">
                <Switch
                  isSelected={data.separateEvents}
                  onChange={(separateEvents) => setData({ ...data, separateEvents })}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    Route Events to Separate Channels
                  </Switch.Content>
                </Switch>
              </div>
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header className="flex items-center justify-between">
              <Card.Title>Private Channel Log Isolation Rules</Card.Title>
              <Button
                size="sm"
                variant="secondary"
                onPress={() =>
                  setData({
                    ...data,
                    privateChannelLogs: [
                      ...data.privateChannelLogs,
                      { id: `priv_${Date.now()}`, logChannelId: '', privateChannels: [] },
                    ],
                  })
                }
              >
                <Plus className="h-3.5 w-3.5 me-1" /> Add Isolation Rule
              </Button>
            </Card.Header>
            <Card.Content className="space-y-3">
              {data.privateChannelLogs.map((rule, idx) => (
                <div
                  key={rule.id}
                  className="grid gap-3 sm:grid-cols-3 rounded-xl border border-border bg-surface-secondary/40 p-3 items-start"
                >
                  <div>
                    <Label>Private Source Channels</Label>
                    <MultiChannelPicker
                      values={rule.privateChannels}
                      onChange={(privateChannels) => {
                        const copy = [...data.privateChannelLogs];
                        copy[idx] = { ...rule, privateChannels };
                        setData({ ...data, privateChannelLogs: copy });
                      }}
                    />
                  </div>
                  <div>
                    <Label>Isolated Admin Log Channel</Label>
                    <SingleChannelPicker
                      value={rule.logChannelId}
                      onChange={(logChannelId) => {
                        const copy = [...data.privateChannelLogs];
                        copy[idx] = { ...rule, logChannelId: logChannelId ?? '' };
                        setData({ ...data, privateChannelLogs: copy });
                      }}
                    />
                  </div>
                  <div className="flex justify-end pt-5">
                    <Button
                      variant="ghost"
                      size="sm"
                      isIconOnly
                      onPress={() =>
                        setData({
                          ...data,
                          privateChannelLogs: data.privateChannelLogs.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      <Trash2 className="h-4 w-4 text-red-400" />
                    </Button>
                  </div>
                </div>
              ))}
            </Card.Content>
          </Card>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {LOG_EVENTS.map((ev) => {
              const cfg = data.events[ev.key] ?? { enabled: false };
              return (
                <Card key={ev.key} className="nb-glow-card">
                  <Card.Content className="space-y-3 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-sm">{ev.label}</span>
                      <Switch
                        aria-label={ev.label}
                        isSelected={Boolean(cfg.enabled)}
                        onChange={(v) => toggleEvent(ev.key, v)}
                      >
                        <Switch.Content>
                          <Switch.Control>
                            <Switch.Thumb />
                          </Switch.Control>
                        </Switch.Content>
                      </Switch>
                    </div>
                    {data.separateEvents && cfg.enabled && (
                      <SingleChannelPicker
                        value={cfg.channelId}
                        onChange={(channelId) =>
                          setData({
                            ...data,
                            events: { ...data.events, [ev.key]: { ...cfg, channelId } },
                          })
                        }
                      />
                    )}
                  </Card.Content>
                </Card>
              );
            })}
          </div>
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
