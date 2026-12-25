import React, { useState } from 'react';
import { Button, Card, Input, Label, Switch } from '@heroui/react';
import { Plus, Trash2 } from 'lucide-react';
import type { ModerationConfig } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { DurationField, NumberField, SelectField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker, SingleRolePicker } from '../../components/common/RolePicker.js';
import { useSectionConfig } from './useSectionConfig.js';
import { tx } from '../../i18n/tx.js';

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
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Moderation settings...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{tx('Modlog Channel')}</Label>
                <SingleChannelPicker
                  value={data.modlogChannelId}
                  onChange={(modlogChannelId) => setData({ ...data, modlogChannelId })}
                />
              </div>
              <div>
                <Label>{tx('Moderator Roles')}</Label>
                <MultiRolePicker
                  values={data.moderatorRoles}
                  onChange={(moderatorRoles) => setData({ ...data, moderatorRoles })}
                />
              </div>
              <div>
                <Label>{tx('Muted Role (Fallback when timeouts are off/over 28d)')}</Label>
                <SingleRolePicker
                  value={data.mutedRoleId}
                  onChange={(mutedRoleId) => setData({ ...data, mutedRoleId })}
                />
              </div>
              <div>
                <Label>{tx('Modlog Display Mode')}</Label>
                <select
                  value={data.loggingMode}
                  onChange={(e) => setData({ ...data, loggingMode: e.target.value as 'embed' | 'compact' })}
                  className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                >
                  <option value="embed">{tx('Rich Embeds')}</option>
                  <option value="compact">{tx('Compact Single-Line')}</option>
                </select>
              </div>
              <div>
                <Label>{tx('Ban Message Delete Days (0-7)')}</Label>
                <Input
                  type="number"
                  min={0}
                  max={7}
                  value={String(data.banDeleteDays)}
                  onChange={(e) => setData({ ...data, banDeleteDays: Number(e.target.value) || 0 })}
                />
              </div>
              <DurationField
                label={tx('Default Mute Length')}
                hint={tx('Used when a moderator gives no length.')}
                placeholder={tx('1 hour')}
                valueMs={data.defaultMuteDurationMs}
                onChange={(defaultMuteDurationMs) => setData({ ...data, defaultMuteDurationMs })}
              />
              <DurationField
                label={tx('Default Ban Length')}
                hint={tx('Leave empty for permanent bans.')}
                placeholder={tx('Permanent')}
                valueMs={data.defaultBanDurationMs}
                onChange={(defaultBanDurationMs) => setData({ ...data, defaultBanDurationMs })}
              />
              <SelectField
                label={tx('/modlogs Opens On')}
                value={data.defaultModlogsPage}
                options={[
                  ['overview', tx('Overview')],
                  ['modlogs', tx('Modlogs')],
                  ['notes', tx('Notes')],
                ]}
                onChange={(defaultModlogsPage) => setData({ ...data, defaultModlogsPage })}
              />
              <SelectField
                label={tx('Order of Cases')}
                value={data.modlogsSortOrder}
                options={[
                  ['newest', tx('Newest first')],
                  ['oldest', tx('Oldest first')],
                ]}
                onChange={(modlogsSortOrder) => setData({ ...data, modlogsSortOrder })}
              />
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Behavior Toggles')}</Card.Title>
            </Card.Header>
            <Card.Content className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['useTimeoutsForMute', tx('Use Native Discord Timeouts (<= 28 days)')],
                  ['removeRolesOnMute', tx('Strip & Restore Roles on Role Mute')],
                  ['requireReasons', tx('Require Reason on Moderation Actions')],
                  ['requireMuteDuration', tx('Require Duration on Mutes')],
                  ['dmOnModAction', tx('DM Users on Warn/Mute/Kick/Ban')],
                  ['showModeratorInDm', tx('Show Moderator Identity Inside DM')],
                  ['deleteModInvocation', tx('Auto-Delete Command Invocation')],
                  ['replyToModerate', tx('Enable Reply-to-Moderate Shortcut')],
                  ['silentOnSuccess', tx('Suppress Public Confirmation by Default')],
                  ['allowPurgePinned', tx('Allow Purging Pinned Messages')],
                  ['showVoidedCases', tx('Show Voided Cases Inside Modlogs')],
                  ['showReasonOnConfirmation', tx('Show the Reason in Confirmations')],
                  ['showCaseNumberOnConfirmation', tx('Show the Case Number in Confirmations')],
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
            <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <Card.Title>{tx('Auto-Purge')}</Card.Title>
                <Card.Description>
                  {tx(
                    'Deletes the messages of a channel again and again. Pinned messages and messages older than 14 days stay. Deleted messages cannot be brought back.'
                  )}
                </Card.Description>
              </div>
              {(data.autoPurge ?? []).length < 10 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() =>
                    setData({
                      ...data,
                      autoPurge: [...(data.autoPurge ?? []), { id: `p_${Date.now()}`, everyHours: 24 }],
                    })
                  }
                >
                  {tx('Add Channel')}
                </Button>
              )}
            </Card.Header>
            <Card.Content className="space-y-3">
              {(data.autoPurge ?? []).map((rule) => {
                const update = (patch: Partial<typeof rule>) =>
                  setData({
                    ...data,
                    autoPurge: data.autoPurge.map((r) => (r.id === rule.id ? { ...r, ...patch } : r)),
                  });
                return (
                  <div key={rule.id} className="grid items-end gap-3 sm:grid-cols-[1fr_12rem_auto]">
                    <div>
                      <Label>{tx('Channel')}</Label>
                      <SingleChannelPicker
                        value={rule.channelId}
                        onChange={(channelId) => update({ channelId: channelId ?? null })}
                      />
                    </div>
                    <NumberField
                      label={tx('Every How Many Hours')}
                      min={1}
                      max={168}
                      value={rule.everyHours}
                      onChange={(everyHours) => update({ everyHours })}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => setData({ ...data, autoPurge: data.autoPurge.filter((r) => r.id !== rule.id) })}
                    >
                      {tx('Remove')}
                    </Button>
                  </div>
                );
              })}
              <p className="text-xs text-muted">
                {tx('Only server administrators can change this. The first time is one full period after saving.')}
              </p>
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Preset Reason Shortcuts ({count})', { count: data.presetReasons.length })}</Card.Title>
            </Card.Header>
            <Card.Content className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Input
                  className="w-36"
                  maxLength={15}
                  placeholder={tx('Shortcut (e.g. r1)')}
                  value={shortcut}
                  onChange={(e) => setShortcut(e.target.value)}
                />
                <Input
                  className="flex-1"
                  placeholder={tx('Full reason text...')}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <Button variant="primary" size="sm" onPress={addPreset}>
                  <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add')}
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
