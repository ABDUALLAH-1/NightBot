import React from 'react';
import { Button, Card, Input, Label } from '@heroui/react';
import { Plus, Trash2 } from 'lucide-react';
import type { AutoPunishConfig, AutoPunishRule } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { DurationField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { useSectionConfig } from './useSectionConfig.js';

export function AutoPunishPage() {
  const { data, setData, loading, saving, dirty, save, reset } = useSectionConfig<AutoPunishConfig>('autoPunish');

  const addRule = () => {
    if (!data) return;
    const rule: AutoPunishRule = {
      id: `ap_${Date.now()}`,
      trackAction: 'warn',
      threshold: 3,
      timeframeMs: 7 * 86_400_000,
      action: 'temp_mute',
      durationMs: 3_600_000,
      reason: 'Auto Punish escalation triggered',
    };
    setData({ ...data, rules: [...data.rules, rule] });
  };

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="auto-punish" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">Loading Auto Punish...</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>Punishment Mode &amp; Points Matrix</Card.Title>
            </Card.Header>
            <Card.Content className="space-y-4">
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant={data.mode === 'points' ? 'primary' : 'outline'}
                  onPress={() => setData({ ...data, mode: 'points' })}
                >
                  Points Accumulation
                </Button>
                <Button
                  size="sm"
                  variant={data.mode === 'thresholds' ? 'primary' : 'outline'}
                  onPress={() => setData({ ...data, mode: 'thresholds' })}
                >
                  Action Count Thresholds
                </Button>
              </div>

              {data.mode === 'points' && (
                <div className="grid gap-3 sm:grid-cols-5">
                  {(['warn', 'mute', 'kick', 'softban', 'ban'] as const).map((k) => (
                    <div key={k}>
                      <Label className="capitalize">{k} Points</Label>
                      <Input
                        type="number"
                        min={0}
                        value={String(data.pointValues[k])}
                        onChange={(e) =>
                          setData({
                            ...data,
                            pointValues: { ...data.pointValues, [k]: Number(e.target.value) || 0 },
                          })
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header className="flex flex-row items-center justify-between">
              <Card.Title>Escalation Rules ({data.rules.length})</Card.Title>
              <Button size="sm" variant="primary" onPress={addRule}>
                <Plus className="h-3.5 w-3.5 me-1" /> Add Rule
              </Button>
            </Card.Header>
            <Card.Content className="space-y-3">
              {data.rules.map((r, idx) => (
                <div
                  key={r.id}
                  className="grid gap-3 sm:grid-cols-3 rounded-xl border border-border bg-surface-secondary/40 p-3 items-end"
                >
                  {data.mode === 'thresholds' && (
                    <div>
                      <Label>Track Action</Label>
                      <select
                        value={r.trackAction ?? 'all'}
                        onChange={(e) => {
                          const copy = [...data.rules];
                          copy[idx] = { ...r, trackAction: e.target.value as AutoPunishRule['trackAction'] };
                          setData({ ...data, rules: copy });
                        }}
                        className="w-full rounded-xl border border-field-border bg-field-background px-2.5 py-2 text-sm"
                      >
                        <option value="all">All Cases</option>
                        <option value="warn">Warns</option>
                        <option value="mute">Mutes</option>
                        <option value="kick">Kicks</option>
                        <option value="softban">Softbans</option>
                        <option value="ban">Bans</option>
                      </select>
                    </div>
                  )}
                  <div>
                    <Label>{data.mode === 'points' ? 'Min Points' : 'Count Threshold'}</Label>
                    <Input
                      type="number"
                      value={String(r.threshold)}
                      onChange={(e) => {
                        const copy = [...data.rules];
                        copy[idx] = { ...r, threshold: Number(e.target.value) || 1 };
                        setData({ ...data, rules: copy });
                      }}
                    />
                  </div>
                  <div>
                    <Label>Escalate To</Label>
                    <select
                      value={r.action}
                      onChange={(e) => {
                        const copy = [...data.rules];
                        copy[idx] = { ...r, action: e.target.value as AutoPunishRule['action'] };
                        setData({ ...data, rules: copy });
                      }}
                      className="w-full rounded-xl border border-field-border bg-field-background px-2.5 py-2 text-sm"
                    >
                      <option value="warn">Warn</option>
                      <option value="temp_mute">Temp Mute</option>
                      <option value="perm_mute">Perm Mute</option>
                      <option value="kick">Kick</option>
                      <option value="softban">Softban</option>
                      <option value="temp_ban">Temp Ban</option>
                      <option value="perm_ban">Perm Ban</option>
                    </select>
                  </div>
                  <DurationField
                    label="Only Count the Last"
                    placeholder="All time"
                    valueMs={r.timeframeMs}
                    onChange={(timeframeMs) => {
                      const copy = [...data.rules];
                      copy[idx] = { ...r, timeframeMs };
                      setData({ ...data, rules: copy });
                    }}
                  />
                  {(r.action === 'temp_mute' || r.action === 'temp_ban') && (
                    <DurationField
                      label="Punishment Length"
                      placeholder={r.action === 'temp_mute' ? '1 hour' : '1 day'}
                      valueMs={r.durationMs}
                      onChange={(durationMs) => {
                        const copy = [...data.rules];
                        copy[idx] = { ...r, durationMs };
                        setData({ ...data, rules: copy });
                      }}
                    />
                  )}
                  <div>
                    <Label>Reason</Label>
                    <Input
                      value={r.reason ?? ''}
                      onChange={(e) => {
                        const copy = [...data.rules];
                        copy[idx] = { ...r, reason: e.target.value };
                        setData({ ...data, rules: copy });
                      }}
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      isIconOnly
                      onPress={() => setData({ ...data, rules: data.rules.filter((_, i) => i !== idx) })}
                    >
                      <Trash2 className="h-4 w-4 text-red-400" />
                    </Button>
                  </div>
                </div>
              ))}
            </Card.Content>
          </Card>
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
