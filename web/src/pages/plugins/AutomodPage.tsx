import React, { useState } from 'react';
import { Button, Card, Chip, Input, Label, Modal, Switch } from '@heroui/react';
import { SlidersHorizontal } from 'lucide-react';
import {
  AUTOMOD_FILTERS,
  type AutomodAction,
  type AutomodConfig,
  type AutomodFilterConfig,
  type AutomodFilterKey,
} from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { MultiChannelPicker, SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { NumberField, TextField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { TagInput } from '../../components/common/TagInput.js';
import { useSectionConfig } from './useSectionConfig.js';
import { tx, txListed, txWord } from '../../i18n/tx.js';

export function AutomodPage() {
  const { data, setData, loading, saving, dirty, save, reset } = useSectionConfig<AutomodConfig>('automod');
  const [editingKey, setEditingKey] = useState<AutomodFilterKey | null>(null);

  const updateFilter = (key: AutomodFilterKey, patch: Partial<AutomodFilterConfig>) => {
    if (!data) return;
    setData({
      ...data,
      filters: {
        ...data.filters,
        [key]: { ...data.filters[key], ...patch },
      },
    });
  };

  const activeFilter = editingKey && data ? data.filters[editingKey] : null;

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="automod" />

      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Automod configuration...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          {/* Global Settings */}
          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Global Automod Settings & Repeat Offender')}</Card.Title>
            </Card.Header>
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{tx('Automod Log Channel')}</Label>
                <SingleChannelPicker
                  value={data.logChannelId}
                  onChange={(logChannelId) => setData({ ...data, logChannelId })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{tx('Ignored Roles')}</Label>
                <MultiRolePicker
                  values={data.ignoredRoles}
                  onChange={(ignoredRoles) => setData({ ...data, ignoredRoles })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{tx('Ignored Channels')}</Label>
                <MultiChannelPicker
                  values={data.ignoredChannels}
                  onChange={(ignoredChannels) => setData({ ...data, ignoredChannels })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{tx('Ignored Categories')}</Label>
                <MultiChannelPicker
                  filter="category"
                  values={data.ignoredCategories}
                  onChange={(ignoredCategories) => setData({ ...data, ignoredCategories })}
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap items-center gap-6 border-t border-separator pt-4">
                <Switch isSelected={data.dmOnWarn} onChange={(dmOnWarn) => setData({ ...data, dmOnWarn })}>
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('DM Users on Automod Warning')}
                  </Switch.Content>
                </Switch>

                <Switch
                  isSelected={data.repeatOffender.enabled}
                  onChange={(enabled) => setData({ ...data, repeatOffender: { ...data.repeatOffender, enabled } })}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Repeat Offender Escalation (5m Window)')}
                  </Switch.Content>
                </Switch>
              </div>

              {data.repeatOffender.enabled && (
                <div className="sm:col-span-2 grid gap-3 sm:grid-cols-3 rounded-xl border border-border bg-surface-secondary/40 p-3">
                  <div>
                    <Label>{tx('Violations Threshold')}</Label>
                    <Input
                      type="number"
                      min={2}
                      max={20}
                      value={String(data.repeatOffender.maxViolations)}
                      onChange={(e) =>
                        setData({
                          ...data,
                          repeatOffender: { ...data.repeatOffender, maxViolations: Number(e.target.value) || 3 },
                        })
                      }
                    />
                  </div>
                  <div>
                    <Label>{tx('Punishment Action')}</Label>
                    <select
                      value={data.repeatOffender.action}
                      onChange={(e) =>
                        setData({
                          ...data,
                          repeatOffender: {
                            ...data.repeatOffender,
                            action: e.target.value as AutomodConfig['repeatOffender']['action'],
                          },
                        })
                      }
                      className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                    >
                      <option value="warn">{tx('Warn')}</option>
                      <option value="temp_mute">{tx('Temp Mute')}</option>
                      <option value="perm_mute">{tx('Perm Mute')}</option>
                      <option value="kick">{tx('Kick')}</option>
                      <option value="softban">{tx('Softban')}</option>
                      <option value="temp_ban">{tx('Temp Ban')}</option>
                      <option value="perm_ban">{tx('Perm Ban')}</option>
                    </select>
                  </div>
                  <div>
                    <Label>{tx('Duration (Minutes)')}</Label>
                    <Input
                      type="number"
                      min={1}
                      value={String(Math.round((data.repeatOffender.durationMs ?? 300_000) / 60_000))}
                      onChange={(e) =>
                        setData({
                          ...data,
                          repeatOffender: {
                            ...data.repeatOffender,
                            durationMs: (Number(e.target.value) || 5) * 60_000,
                          },
                        })
                      }
                    />
                  </div>
                </div>
              )}
            </Card.Content>
          </Card>

          {/* 18 Automod Filters */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {AUTOMOD_FILTERS.map((item) => {
              const cfg = data.filters[item.key];
              const isOff = !cfg || cfg.action === 'disabled';
              return (
                <Card key={item.key} className="nb-glow-card flex flex-col justify-between">
                  <Card.Header className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <Card.Title className="text-base">{txListed(item.label)}</Card.Title>
                      <Chip size="sm" color={isOff ? 'default' : 'accent'} variant="soft">
                        <Chip.Label className="capitalize">{txWord(cfg?.action || 'disabled')}</Chip.Label>
                      </Chip>
                    </div>
                    <Card.Description className="text-xs">{txListed(item.desc)}</Card.Description>
                  </Card.Header>
                  <Card.Footer className="flex items-center justify-between gap-2 pt-2">
                    <select
                      aria-label={tx('{filter}: action', { filter: txListed(item.label) })}
                      value={cfg?.action ?? 'disabled'}
                      onChange={(e) => updateFilter(item.key, { action: e.target.value as AutomodAction })}
                      className="rounded-lg border border-field-border bg-field-background px-2.5 py-1.5 text-xs"
                    >
                      <option value="disabled">{tx('Disabled')}</option>
                      <option value="delete">{tx('Delete')}</option>
                      <option value="warn">{tx('Warn')}</option>
                      <option value="delete_warn">{tx('Delete + Warn')}</option>
                    </select>
                    <Button variant="outline" size="sm" onPress={() => setEditingKey(item.key)}>
                      <SlidersHorizontal className="h-3.5 w-3.5 me-1" /> {tx('Configure')}
                    </Button>
                  </Card.Footer>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Per-Filter Configuration Modal */}
      <Modal.Backdrop
        isOpen={Boolean(editingKey && activeFilter)}
        onOpenChange={(o) => !o && setEditingKey(null)}
        isDismissable
      >
        <Modal.Container size="lg">
          <Modal.Dialog>
            <Modal.Header>
              <Modal.Heading>
                {tx('Configure Filter: {filter}', {
                  filter: txListed(AUTOMOD_FILTERS.find((f) => f.key === editingKey)?.label ?? ''),
                })}
              </Modal.Heading>
            </Modal.Header>
            {editingKey && activeFilter && (
              <Modal.Body className="space-y-4 max-h-[70vh] overflow-y-auto">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>{tx('Action')}</Label>
                    <select
                      value={activeFilter.action}
                      onChange={(e) => updateFilter(editingKey, { action: e.target.value as AutomodAction })}
                      className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                    >
                      <option value="disabled">{tx('Disabled')}</option>
                      <option value="delete">{tx('Delete Only')}</option>
                      <option value="warn">{tx('Warn Only')}</option>
                      <option value="delete_warn">{tx('Delete + Warn')}</option>
                    </select>
                  </div>
                  <div>
                    <Label>{tx('Per-Filter Log Channel')}</Label>
                    <SingleChannelPicker
                      value={activeFilter.logChannelId}
                      onChange={(logChannelId) => updateFilter(editingKey, { logChannelId })}
                    />
                  </div>
                </div>

                <TextField
                  label={tx('Custom Warning Message')}
                  hint={tx(
                    'Posted in the channel for 10 seconds and used in the DM. {user} mentions the member. Only for actions that warn.'
                  )}
                  value={activeFilter.customWarningMessage ?? ''}
                  maxLength={500}
                  onChange={(customWarningMessage) => updateFilter(editingKey, { customWarningMessage })}
                />

                {editingKey === 'ghostMentions' && (
                  <NumberField
                    label={tx('Count as a Ghost Mention When Deleted Within (Seconds)')}
                    min={5}
                    max={600}
                    value={activeFilter.windowSec ?? 60}
                    onChange={(windowSec) => updateFilter(editingKey, { windowSec })}
                  />
                )}

                {editingKey === 'badWords' && (
                  <div className="space-y-3">
                    <Switch
                      isSelected={activeFilter.antiBypass !== false}
                      onChange={(antiBypass) => updateFilter(editingKey, { antiBypass })}
                    >
                      <Switch.Content>
                        <Switch.Control>
                          <Switch.Thumb />
                        </Switch.Control>
                        {tx('Anti-Bypass Normalization (zero-width, accents, leetspeak)')}
                      </Switch.Content>
                    </Switch>
                    <div>
                      <Label>{tx('Blocked Words & Phrases')}</Label>
                      <TagInput
                        values={activeFilter.words ?? []}
                        onChange={(words) => updateFilter(editingKey, { words })}
                      />
                    </div>
                  </div>
                )}

                {editingKey === 'links' && (
                  <div className="space-y-3">
                    <div>
                      <Label>{tx('Mode')}</Label>
                      <select
                        value={activeFilter.mode ?? 'all'}
                        onChange={(e) =>
                          updateFilter(editingKey, { mode: e.target.value as 'all' | 'allowlist' | 'blocklist' })
                        }
                        className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                      >
                        <option value="all">{tx('Block All Links')}</option>
                        <option value="allowlist">{tx('Allowlist Only (All Subdomains Included)')}</option>
                        <option value="blocklist">{tx('Blocklist Domains')}</option>
                      </select>
                    </div>
                    <div>
                      <Label>{tx('Domains')}</Label>
                      <TagInput
                        values={activeFilter.domains ?? []}
                        onChange={(domains) => updateFilter(editingKey, { domains })}
                        placeholder={tx('youtube.com, nightbot.awtadlabs.com...')}
                      />
                    </div>
                  </div>
                )}

                {editingKey === 'files' && (
                  <div>
                    <Label>{tx('Blocked File Extensions')}</Label>
                    <TagInput
                      values={activeFilter.blockedExtensions ?? []}
                      onChange={(blockedExtensions) => updateFilter(editingKey, { blockedExtensions })}
                    />
                  </div>
                )}

                {editingKey === 'antiMention' && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>{tx('Protected VIP Users (IDs)')}</Label>
                      <TagInput
                        values={activeFilter.vipUsers ?? []}
                        onChange={(vipUsers) => updateFilter(editingKey, { vipUsers })}
                      />
                    </div>
                    <div>
                      <Label>{tx('Protected VIP Roles')}</Label>
                      <MultiRolePicker
                        values={activeFilter.vipRoles ?? []}
                        onChange={(vipRoles) => updateFilter(editingKey, { vipRoles })}
                      />
                    </div>
                  </div>
                )}

                {(editingKey === 'antiSpam' ||
                  editingKey === 'multiUserSpam' ||
                  editingKey === 'imageSpam' ||
                  editingKey === 'emojiSpam' ||
                  editingKey === 'massMentions' ||
                  editingKey === 'newlines' ||
                  editingKey === 'duplicatedText') && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>{tx('Threshold Count')}</Label>
                      <Input
                        type="number"
                        value={String(activeFilter.maxCount ?? 5)}
                        onChange={(e) => updateFilter(editingKey, { maxCount: Number(e.target.value) || 5 })}
                      />
                    </div>
                    {(editingKey === 'antiSpam' || editingKey === 'multiUserSpam') && (
                      <div>
                        <Label>{tx('Window (Seconds)')}</Label>
                        <Input
                          type="number"
                          value={String(activeFilter.windowSec ?? 5)}
                          onChange={(e) => updateFilter(editingKey, { windowSec: Number(e.target.value) || 5 })}
                        />
                      </div>
                    )}
                    {editingKey === 'multiUserSpam' && (
                      <NumberField
                        label={tx('Different Members Needed')}
                        min={2}
                        max={50}
                        value={activeFilter.maxUsers ?? 3}
                        onChange={(maxUsers) => updateFilter(editingKey, { maxUsers })}
                      />
                    )}
                  </div>
                )}

                {editingKey === 'maxLength' && (
                  <div>
                    <Label>{tx('Max Characters Allowed')}</Label>
                    <Input
                      type="number"
                      value={String(activeFilter.maxChars ?? 1500)}
                      onChange={(e) => updateFilter(editingKey, { maxChars: Number(e.target.value) || 1500 })}
                    />
                  </div>
                )}

                {editingKey === 'excessiveCaps' && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>{tx('Min Letters')}</Label>
                      <Input
                        type="number"
                        value={String(activeFilter.minLength ?? 8)}
                        onChange={(e) => updateFilter(editingKey, { minLength: Number(e.target.value) || 8 })}
                      />
                    </div>
                    <div>
                      <Label>{tx('Uppercase %')}</Label>
                      <Input
                        type="number"
                        value={String(activeFilter.percent ?? 70)}
                        onChange={(e) => updateFilter(editingKey, { percent: Number(e.target.value) || 70 })}
                      />
                    </div>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2 border-t border-separator pt-3">
                  <div>
                    <Label>{tx('Per-Filter Ignored Channels')}</Label>
                    <MultiChannelPicker
                      values={activeFilter.ignoredChannels}
                      onChange={(ignoredChannels) => updateFilter(editingKey, { ignoredChannels })}
                    />
                  </div>
                  <div>
                    <Label>{tx('Per-Filter Ignored Categories')}</Label>
                    <MultiChannelPicker
                      filter="category"
                      values={activeFilter.ignoredCategories}
                      onChange={(ignoredCategories) => updateFilter(editingKey, { ignoredCategories })}
                    />
                  </div>
                  <div>
                    <Label>{tx('Per-Filter Ignored Roles')}</Label>
                    <MultiRolePicker
                      values={activeFilter.ignoredRoles}
                      onChange={(ignoredRoles) => updateFilter(editingKey, { ignoredRoles })}
                    />
                  </div>
                </div>
              </Modal.Body>
            )}
            <Modal.Footer>
              <Button variant="primary" size="sm" onPress={() => setEditingKey(null)}>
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
