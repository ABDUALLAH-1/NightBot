import React from 'react';
import { Button, Card, Input, Label, Switch } from '@heroui/react';
import { Plus, Trash2 } from 'lucide-react';
import type { AutoSlowmodeManagedChannel } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { NumberField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { useSectionConfig } from './useSectionConfig.js';
import { tx } from '../../i18n/tx.js';

export function AutoSlowmodePage() {
  const { data, setData, loading, saving, dirty, save, reset } = useSectionConfig<{
    channels: AutoSlowmodeManagedChannel[];
  }>('autoSlowmode');

  const addChannel = () => {
    if (!data) return;
    setData({
      channels: [
        ...data.channels,
        {
          channelId: '',
          mode: 'threshold',
          messageThreshold: 12,
          windowSeconds: 10,
          minSlowmodeSec: 2,
          maxSlowmodeSec: 30,
          stepSeconds: 5,
          enabled: true,
        },
      ],
    });
  };

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="auto-slowmode" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Auto Slowmode...')}</p>
      ) : (
        <div className="space-y-4 pb-20">
          <div className="flex justify-end">
            <Button variant="primary" size="sm" onPress={addChannel}>
              <Plus className="h-4 w-4 me-1" /> {tx('Add Managed Channel')}
            </Button>
          </div>

          {data.channels.map((ch, idx) => (
            <Card key={idx} className="nb-glow-card">
              <Card.Content className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4 items-end">
                <div>
                  <Label>{tx('Channel')}</Label>
                  <SingleChannelPicker
                    value={ch.channelId}
                    onChange={(channelId) => {
                      const copy = [...data.channels];
                      copy[idx] = { ...ch, channelId: channelId ?? '' };
                      setData({ channels: copy });
                    }}
                  />
                </div>
                <div>
                  <Label>{tx('Mode')}</Label>
                  <select
                    value={ch.mode}
                    onChange={(e) => {
                      const copy = [...data.channels];
                      copy[idx] = { ...ch, mode: e.target.value as 'fully_managed' | 'threshold' };
                      setData({ channels: copy });
                    }}
                    className="w-full rounded-xl border border-field-border bg-field-background px-2.5 py-2 text-sm"
                  >
                    <option value="threshold">{tx('Message Threshold Step')}</option>
                    <option value="fully_managed">{tx('Fully Managed Velocity')}</option>
                  </select>
                </div>
                <div>
                  <Label>{tx('Msgs / Window Sec')}</Label>
                  <div className="flex gap-1.5">
                    <Input
                      type="number"
                      value={String(ch.messageThreshold)}
                      onChange={(e) => {
                        const copy = [...data.channels];
                        copy[idx] = { ...ch, messageThreshold: Number(e.target.value) || 5 };
                        setData({ channels: copy });
                      }}
                    />
                    <Input
                      type="number"
                      value={String(ch.windowSeconds)}
                      onChange={(e) => {
                        const copy = [...data.channels];
                        copy[idx] = { ...ch, windowSeconds: Number(e.target.value) || 10 };
                        setData({ channels: copy });
                      }}
                    />
                  </div>
                </div>
                <div>
                  <Label>{tx('Min / Max Slowmode (s)')}</Label>
                  <div className="flex gap-1.5">
                    <Input
                      type="number"
                      value={String(ch.minSlowmodeSec)}
                      onChange={(e) => {
                        const copy = [...data.channels];
                        copy[idx] = { ...ch, minSlowmodeSec: Number(e.target.value) || 0 };
                        setData({ channels: copy });
                      }}
                    />
                    <Input
                      type="number"
                      value={String(ch.maxSlowmodeSec)}
                      onChange={(e) => {
                        const copy = [...data.channels];
                        copy[idx] = { ...ch, maxSlowmodeSec: Number(e.target.value) || 30 };
                        setData({ channels: copy });
                      }}
                    />
                  </div>
                </div>
                {ch.mode === 'threshold' && (
                  <NumberField
                    label={tx('Change by (s)')}
                    min={1}
                    max={600}
                    value={ch.stepSeconds}
                    onChange={(stepSeconds) => {
                      const copy = [...data.channels];
                      copy[idx] = { ...ch, stepSeconds };
                      setData({ channels: copy });
                    }}
                  />
                )}
                <div className="sm:col-span-3 lg:col-span-4 flex items-center justify-between pt-2 border-t border-separator">
                  <Switch
                    isSelected={ch.enabled}
                    onChange={(enabled) => {
                      const copy = [...data.channels];
                      copy[idx] = { ...ch, enabled };
                      setData({ channels: copy });
                    }}
                  >
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Channel Active')}
                    </Switch.Content>
                  </Switch>
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => setData({ channels: data.channels.filter((_, i) => i !== idx) })}
                  >
                    <Trash2 className="h-4 w-4 text-red-400" />
                  </Button>
                </div>
              </Card.Content>
            </Card>
          ))}
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
