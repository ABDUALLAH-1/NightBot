import React, { useState } from 'react';
import { Button, Card, Input, Label, Modal, Switch } from '@heroui/react';
import { Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import {
  LOG_EVENT_GROUPS,
  LOG_EVENTS,
  type LogEventMeta,
  type LoggingConfig,
  type LoggingEventConfig,
  type LoggingEventKey,
} from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { MultiChannelPicker, SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { EmojiPicker } from '../../components/common/EmojiPicker.js';
import { SelectField, SwitchField, TextField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { useSectionConfig } from './useSectionConfig.js';
import { tx, txListed, txOptions } from '../../i18n/tx.js';

const COLOR_MODES = [
  ['default', 'NightBot blue'],
  ['specific', 'A color I pick'],
  ['random', 'Random'],
] as const;

function EventOptions({
  event,
  config,
  compact,
  onChange,
}: {
  event: LogEventMeta;
  config: LoggingEventConfig;
  compact: boolean;
  onChange: (patch: Partial<LoggingEventConfig>) => void;
}) {
  const off = config.disabledSubEvents ?? [];
  return (
    <div className="space-y-4">
      {event.subEvents && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">{tx('Log These Changes')}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {event.subEvents.map((sub) => (
              <SwitchField
                key={sub.id}
                label={txListed(sub.label)}
                value={!off.includes(sub.id)}
                onChange={(on) =>
                  onChange({ disabledSubEvents: on ? off.filter((id) => id !== sub.id) : [...off, sub.id] })
                }
              />
            ))}
          </div>
        </fieldset>
      )}

      {compact ? (
        <div>
          <Label>{tx('Emoji in Front of the Line')}</Label>
          <div className="pt-1">
            <EmojiPicker value={config.compactEmoji ?? '📋'} onSelect={(compactEmoji) => onChange({ compactEmoji })} />
          </div>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label={tx('Embed Color')}
            value={config.colorMode ?? 'default'}
            options={txOptions(COLOR_MODES)}
            onChange={(colorMode) => onChange({ colorMode })}
          />
          {config.colorMode === 'specific' && (
            <TextField
              label={tx('Color Code')}
              placeholder="#3b82f6"
              maxLength={7}
              value={config.embedColor ?? ''}
              onChange={(embedColor) => onChange({ embedColor })}
            />
          )}
        </div>
      )}

      <div>
        <Label>{tx('Ignored Channels for This Event')}</Label>
        <MultiChannelPicker
          values={config.ignoredChannels ?? []}
          onChange={(ignoredChannels) => onChange({ ignoredChannels })}
        />
      </div>
      <div>
        <Label>{tx('Ignored Roles for This Event')}</Label>
        <MultiRolePicker values={config.ignoredRoles ?? []} onChange={(ignoredRoles) => onChange({ ignoredRoles })} />
      </div>
    </div>
  );
}

export function LoggingPage() {
  const { data, setData, loading, saving, dirty, save, reset } = useSectionConfig<LoggingConfig>('logging');

  const [openKey, setOpenKey] = useState<LoggingEventKey | null>(null);
  const openEvent = LOG_EVENTS.find((ev) => ev.key === openKey);

  const updateEvent = (key: LoggingEventKey, patch: Partial<LoggingEventConfig>) => {
    if (!data) return;
    const prev = data.events[key] ?? { enabled: false };
    setData({ ...data, events: { ...data.events, [key]: { ...prev, ...patch } } });
  };

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="logging" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Logging configuration...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{tx('Default Log Channel')}</Label>
                <SingleChannelPicker
                  value={data.defaultChannelId}
                  onChange={(defaultChannelId) => setData({ ...data, defaultChannelId })}
                />
              </div>
              <div>
                <Label>{tx('Format Mode')}</Label>
                <select
                  value={data.mode}
                  onChange={(e) => setData({ ...data, mode: e.target.value as 'embed' | 'compact' })}
                  className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                >
                  <option value="embed">{tx('Rich Embeds')}</option>
                  <option value="compact">{tx('Compact Lines')}</option>
                </select>
              </div>
              <div>
                <Label>{tx('Ignored Channels')}</Label>
                <MultiChannelPicker
                  values={data.ignoredChannels}
                  onChange={(ignoredChannels) => setData({ ...data, ignoredChannels })}
                />
              </div>
              <div>
                <Label>{tx('Ignored Roles')}</Label>
                <MultiRolePicker
                  values={data.ignoredRoles}
                  onChange={(ignoredRoles) => setData({ ...data, ignoredRoles })}
                />
              </div>
              <div>
                <Label>{tx('PluralKit Proxy Cleanup Delay (ms)')}</Label>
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
                    {tx('Route Events to Separate Channels')}
                  </Switch.Content>
                </Switch>
              </div>
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header className="flex flex-row items-center justify-between">
              <Card.Title>{tx('Private Channel Log Isolation Rules')}</Card.Title>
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
                <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Isolation Rule')}
              </Button>
            </Card.Header>
            <Card.Content className="space-y-3">
              {data.privateChannelLogs.map((rule, idx) => (
                <div
                  key={rule.id}
                  className="grid gap-3 sm:grid-cols-3 rounded-xl border border-border bg-surface-secondary/40 p-3 items-start"
                >
                  <div>
                    <Label>{tx('Private Source Channels')}</Label>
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
                    <Label>{tx('Isolated Admin Log Channel')}</Label>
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

          {LOG_EVENT_GROUPS.map((group) => (
            <section key={group.id} className="space-y-3">
              <h2 className="text-sm font-semibold text-foreground">{txListed(group.label)}</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {LOG_EVENTS.filter((ev) => ev.group === group.id).map((ev) => {
                  const cfg = data.events[ev.key] ?? { enabled: false };
                  return (
                    <Card key={ev.key} className="nb-glow-card">
                      <Card.Content className="space-y-3 p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-sm">{txListed(ev.label)}</span>
                          <Switch
                            aria-label={txListed(ev.label)}
                            isSelected={Boolean(cfg.enabled)}
                            onChange={(enabled) => updateEvent(ev.key, { enabled })}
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
                            onChange={(channelId) => updateEvent(ev.key, { channelId })}
                          />
                        )}
                        {cfg.enabled && (
                          <Button size="sm" variant="outline" onPress={() => setOpenKey(ev.key)}>
                            <SlidersHorizontal className="h-3.5 w-3.5 me-1" /> {tx('Options')}
                          </Button>
                        )}
                      </Card.Content>
                    </Card>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
      <Modal.Backdrop isOpen={Boolean(openEvent)} onOpenChange={(open) => !open && setOpenKey(null)} isDismissable>
        <Modal.Container size="lg">
          <Modal.Dialog>
            <Modal.Header>
              <Modal.Heading>{txListed(openEvent?.label ?? '')}</Modal.Heading>
            </Modal.Header>
            {openEvent && data && (
              <Modal.Body className="max-h-[70vh] overflow-y-auto">
                <EventOptions
                  event={openEvent}
                  config={data.events[openEvent.key] ?? { enabled: true }}
                  compact={data.mode === 'compact'}
                  onChange={(patch) => updateEvent(openEvent.key, patch)}
                />
              </Modal.Body>
            )}
            <Modal.Footer>
              <Button variant="primary" size="sm" onPress={() => setOpenKey(null)}>
                {tx('Done')}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
