import React, { useState } from 'react';
import { Button, Card, Input, Label, Switch } from '@heroui/react';
import { Plus, Trash2 } from 'lucide-react';
import type { ModerationConfig } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { DurationField, SelectField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker, SingleRolePicker } from '../../components/common/RolePicker.js';
import { useSectionConfig } from './useSectionConfig.js';

export function ModerationPage() {
  const { data, setData, loading, saving, dirty, save, reset } = useSectionConfig<ModerationConfig>('moderation');
  const [shortcut, setShortcut] = useState('');
  const [reason, setReason] = useState('');

  const addPreset = () => {
    if (!data || !shortcut.trim() || !reason.trim()) return;
    setData({
      ...data,
      presetReasons: [...data.presetReasons, { shortcut: shortcut.trim().slice(0, 15), reason: reason.trim() }],
    });
    setShortcut('');
    setReason('');
  };

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="moderation" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">Loading Moderation settings...</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>Modlog Channel</Label>
                <SingleChannelPicker
                  value={data.modlogChannelId}
                  onChange={(modlogChannelId) => setData({ ...data, modlogChannelId })}
                />
              </div>
              <div>
                <Label>Moderator Roles</Label>
                <MultiRolePicker
                  values={data.moderatorRoles}
                  onChange={(moderatorRoles) => setData({ ...data, moderatorRoles })}
                />
              </div>
              <div>
                <Label>Muted Role (Fallback when timeouts are off/over 28d)</Label>
                <SingleRolePicker
                  value={data.mutedRoleId}
                  onChange={(mutedRoleId) => setData({ ...data, mutedRoleId })}
                />
              </div>
              <div>
                <Label>Modlog Display Mode</Label>
                <select
                  value={data.loggingMode}
                  onChange={(e) => setData({ ...data, loggingMode: e.target.value as 'embed' | 'compact' })}
                  className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                >
                  <option value="embed">Rich Embeds</option>
                  <option value="compact">Compact Single-Line</option>
                </select>
              </div>
              <div>
                <Label>Ban Message Delete Days (0-7)</Label>
                <Input
                  type="number"
                  min={0}
                  max={7}
                  value={String(data.banDeleteDays)}
                  onChange={(e) => setData({ ...data, banDeleteDays: Number(e.target.value) || 0 })}
                />
              </div>
              <DurationField
                label="Default Mute Length"
                hint="Used when a moderator gives no length."
                placeholder="1 hour"
                valueMs={data.defaultMuteDurationMs}
                onChange={(defaultMuteDurationMs) => setData({ ...data, defaultMuteDurationMs })}
              />
              <DurationField
                label="Default Ban Length"
                hint="Leave empty for permanent bans."
                placeholder="Permanent"
                valueMs={data.defaultBanDurationMs}
                onChange={(defaultBanDurationMs) => setData({ ...data, defaultBanDurationMs })}
              />
              <SelectField
                label="/modlogs Opens On"
                value={data.defaultModlogsPage}
                options={[
                  ['overview', 'Overview'],
                  ['modlogs', 'Modlogs'],
                  ['notes', 'Notes'],
                ]}
                onChange={(defaultModlogsPage) => setData({ ...data, defaultModlogsPage })}
              />
              <SelectField
                label="Order of Cases"
                value={data.modlogsSortOrder}
                options={[
                  ['newest', 'Newest first'],
                  ['oldest', 'Oldest first'],
                ]}
                onChange={(modlogsSortOrder) => setData({ ...data, modlogsSortOrder })}
              />
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>Behavior Toggles</Card.Title>
            </Card.Header>
            <Card.Content className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['useTimeoutsForMute', 'Use Native Discord Timeouts (<= 28 days)'],
                  ['removeRolesOnMute', 'Strip & Restore Roles on Role Mute'],
                  ['requireReasons', 'Require Reason on Moderation Actions'],
                  ['requireMuteDuration', 'Require Duration on Mutes'],
                  ['dmOnModAction', 'DM Users on Warn/Mute/Kick/Ban'],
                  ['showModeratorInDm', 'Show Moderator Identity Inside DM'],
                  ['deleteModInvocation', 'Auto-Delete Command Invocation'],
                  ['replyToModerate', 'Enable Reply-to-Moderate Shortcut'],
                  ['silentOnSuccess', 'Suppress Public Confirmation by Default'],
                  ['allowPurgePinned', 'Allow Purging Pinned Messages'],
                  ['showVoidedCases', 'Show Voided Cases Inside Modlogs'],
                  ['showReasonOnConfirmation', 'Show the Reason in Confirmations'],
                  ['showCaseNumberOnConfirmation', 'Show the Case Number in Confirmations'],
                ] as const
              ).map(([key, label]) => (
                <Switch key={key} isSelected={Boolean(data[key])} onChange={(v) => setData({ ...data, [key]: v })}>
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {label}
                  </Switch.Content>
                </Switch>
              ))}
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>Preset Reason Shortcuts ({data.presetReasons.length})</Card.Title>
            </Card.Header>
            <Card.Content className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Input
                  className="w-36"
                  maxLength={15}
                  placeholder="Shortcut (e.g. r1)"
                  value={shortcut}
                  onChange={(e) => setShortcut(e.target.value)}
                />
                <Input
                  className="flex-1"
                  placeholder="Full reason text..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <Button variant="primary" size="sm" onPress={addPreset}>
                  <Plus className="h-3.5 w-3.5 me-1" /> Add
                </Button>
              </div>
              {data.presetReasons.map((p, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-xl border border-border bg-surface-secondary/40 px-3 py-2 text-sm"
                >
                  <span>
                    <code className="text-accent font-mono me-2">{p.shortcut}</code>
                    {p.reason}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    isIconOnly
                    onPress={() => setData({ ...data, presetReasons: data.presetReasons.filter((_, i) => i !== idx) })}
                  >
                    <Trash2 className="h-4 w-4 text-red-400" />
                  </Button>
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
