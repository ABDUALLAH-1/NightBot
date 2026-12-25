import React, { useEffect, useState } from 'react';
import { Button, Card, Input, Label, Switch, toast } from '@heroui/react';
import { Plus, Send, Trash2 } from 'lucide-react';
import type { RobloxBind, RobloxConfig } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { SelectField, SwitchField, TextField } from '../../components/common/fields.js';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { SingleRolePicker } from '../../components/common/RolePicker.js';
import { apiFetch } from '../../lib/api.js';
import { useSectionConfig } from './useSectionConfig.js';
import { tx, txListed } from '../../i18n/tx.js';

interface ExclusionDoc {
  _id: string;
  robloxUserId: number;
  robloxUsername: string;
  reason: string;
}

const LOG_KINDS = [
  { toggle: 'logVerified', message: 'verifiedMessage', label: 'Log Verified Members' },
  { toggle: 'logTooNew', message: 'tooNewMessage', label: 'Log Accounts That Are Too New' },
  { toggle: 'logExcluded', message: 'excludedMessage', label: 'Log Excluded Accounts' },
] as const;

export function RobloxPage() {
  const { guildId, data, setData, loading, saving, dirty, save, reset } = useSectionConfig<RobloxConfig>('roblox');
  const [exclusions, setExclusions] = useState<ExclusionDoc[]>([]);
  const [newRbxUser, setNewRbxUser] = useState('');
  const [newRbxId, setNewRbxId] = useState('');

  const loadExclusions = async () => {
    if (!guildId) return;
    const res = await apiFetch<{ exclusions: ExclusionDoc[] }>(`/api/v1/guilds/${guildId}/roblox/exclusions`);
    setExclusions(res.exclusions);
  };

  useEffect(() => {
    void loadExclusions();
  }, [guildId]);

  const setLog = (patch: Partial<RobloxConfig['logSettings']>) =>
    data && setData({ ...data, logSettings: { ...data.logSettings, ...patch } });

  const postPrompt = async () => {
    if (!guildId) return;
    await apiFetch(`/api/v1/guilds/${guildId}/roblox/prompt`, { method: 'POST' })
      .then(() => toast.success(tx('Posted the verification message')))
      .catch(() => null); // apiFetch already showed the reason
  };

  const addBind = () => {
    if (!data) return;
    const bind: RobloxBind = {
      id: `rb_${Date.now()}`,
      type: 'in_group',
      targetId: '',
      ranks: [],
      roleId: '',
    };
    setData({ ...data, binds: [...data.binds, bind] });
  };

  const addExclusion = async () => {
    if (!guildId || !newRbxUser || !newRbxId) return;
    await apiFetch(`/api/v1/guilds/${guildId}/roblox/exclusions`, {
      method: 'POST',
      body: JSON.stringify({
        robloxUserId: Number(newRbxId),
        robloxUsername: newRbxUser.trim(),
        reason: tx('Excluded on the dashboard'),
      }),
    });
    toast.success(tx('Added Roblox exclusion'));
    setNewRbxUser('');
    setNewRbxId('');
    await loadExclusions();
  };

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="roblox" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Roblox configuration...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{tx('Verified Role')}</Label>
                <SingleRolePicker
                  value={data.verifiedRoleId}
                  onChange={(verifiedRoleId) => setData({ ...data, verifiedRoleId })}
                />
              </div>
              <div>
                <Label>{tx('Unverified Role')}</Label>
                <SingleRolePicker
                  value={data.unverifiedRoleId}
                  onChange={(unverifiedRoleId) => setData({ ...data, unverifiedRoleId })}
                />
              </div>
              <div>
                <Label>{tx('Verification Prompt Channel')}</Label>
                <SingleChannelPicker
                  value={data.verificationChannelId}
                  onChange={(verificationChannelId) => setData({ ...data, verificationChannelId })}
                />
              </div>
              <div>
                <Label>{tx('Verification Log Channel')}</Label>
                <SingleChannelPicker
                  value={data.verificationLogChannelId}
                  onChange={(verificationLogChannelId) => setData({ ...data, verificationLogChannelId })}
                />
              </div>
              <div>
                <Label>{tx('Minimum Roblox Account Age (Days)')}</Label>
                <Input
                  type="number"
                  min={0}
                  value={String(data.minAccountAgeDays)}
                  onChange={(e) => setData({ ...data, minAccountAgeDays: Number(e.target.value) || 0 })}
                />
              </div>
              <div className="space-y-2 pt-3">
                <Switch
                  isSelected={data.dontChangeNicknames}
                  onChange={(dontChangeNicknames) => setData({ ...data, dontChangeNicknames })}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Do Not Override Member Nicknames')}
                  </Switch.Content>
                </Switch>
                <Switch isSelected={data.keepInSync} onChange={(keepInSync) => setData({ ...data, keepInSync })}>
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Keep Roles in Sync When Members Join or Verify on the Website')}
                  </Switch.Content>
                </Switch>
              </div>
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2">
              <Card.Title>{tx('Verification Message')}</Card.Title>
              <Button
                size="sm"
                variant="primary"
                isDisabled={dirty || !data.verificationChannelId}
                onPress={() => void postPrompt()}
              >
                <Send className="h-3.5 w-3.5 me-1" /> {tx('Post in Prompt Channel')}
              </Button>
            </Card.Header>
            <Card.Content className="space-y-3">
              <p className="text-xs text-muted">
                {tx(
                  'Members press the button to link their Roblox account. Pick a prompt channel and save before posting.'
                )}
              </p>
              <TextField
                label={tx('Button Text')}
                maxLength={80}
                value={data.promptButtonLabel}
                onChange={(promptButtonLabel) => setData({ ...data, promptButtonLabel })}
              />
              <UnifiedMessageEditor
                value={data.promptMessage}
                onChange={(promptMessage) => setData({ ...data, promptMessage })}
              />
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Log Messages')}</Card.Title>
            </Card.Header>
            <Card.Content className="space-y-5">
              <SelectField
                label={tx('When an Excluded Account Verifies')}
                value={data.logSettings.excludedAction}
                options={[
                  ['alert', tx('Only log it')],
                  ['ban', tx('Ban the member and log it')],
                ]}
                onChange={(excludedAction) => setLog({ excludedAction })}
              />
              {LOG_KINDS.map(({ toggle, message, label }) => (
                <div key={toggle} className="space-y-3 border-t border-separator pt-4">
                  <SwitchField
                    label={txListed(label)}
                    value={data.logSettings[toggle]}
                    onChange={(on) => setLog({ [toggle]: on })}
                  />
                  {data.logSettings[toggle] && (
                    <UnifiedMessageEditor
                      value={data.logSettings[message]}
                      onChange={(next) => setLog({ [message]: next })}
                    />
                  )}
                </div>
              ))}
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header className="flex flex-row items-center justify-between">
              <Card.Title>{tx('Role Binds ({count})', { count: data.binds.length })}</Card.Title>
              <Button size="sm" variant="primary" onPress={addBind}>
                <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Role Bind')}
              </Button>
            </Card.Header>
            <Card.Content className="space-y-3">
              {data.binds.map((b, idx) => (
                <div
                  key={b.id}
                  className="grid gap-3 sm:grid-cols-4 rounded-xl border border-border bg-surface-secondary/40 p-3 items-end"
                >
                  <div>
                    <Label>{tx('Bind Type')}</Label>
                    <select
                      value={b.type}
                      onChange={(e) => {
                        const copy = [...data.binds];
                        copy[idx] = { ...b, type: e.target.value as RobloxBind['type'] };
                        setData({ ...data, binds: copy });
                      }}
                      className="w-full rounded-xl border border-field-border bg-field-background px-2.5 py-2 text-sm"
                    >
                      <option value="in_group">{tx('In Roblox Group')}</option>
                      <option value="group_ranks">{tx('Specific Group Ranks')}</option>
                      <option value="gamepass">{tx('Owns Gamepass')}</option>
                      <option value="asset">{tx('Owns Catalog Asset')}</option>
                    </select>
                  </div>
                  <div>
                    <Label>{tx('Group / Asset ID')}</Label>
                    <Input
                      value={b.targetId}
                      onChange={(e) => {
                        const copy = [...data.binds];
                        copy[idx] = { ...b, targetId: e.target.value };
                        setData({ ...data, binds: copy });
                      }}
                    />
                  </div>
                  <div>
                    <Label>{tx('Discord Role')}</Label>
                    <SingleRolePicker
                      value={b.roleId}
                      onChange={(roleId) => {
                        const copy = [...data.binds];
                        copy[idx] = { ...b, roleId: roleId ?? '' };
                        setData({ ...data, binds: copy });
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    {b.type === 'group_ranks' && (
                      <Input
                        placeholder="200,255"
                        value={(b.ranks ?? []).join(',')}
                        onChange={(e) => {
                          const ranks = e.target.value
                            .split(',')
                            .map((s) => Number(s.trim()))
                            .filter(Boolean);
                          const copy = [...data.binds];
                          copy[idx] = { ...b, ranks };
                          setData({ ...data, binds: copy });
                        }}
                      />
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      isIconOnly
                      onPress={() => setData({ ...data, binds: data.binds.filter((_, i) => i !== idx) })}
                    >
                      <Trash2 className="h-4 w-4 text-red-400" />
                    </Button>
                  </div>
                </div>
              ))}
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Excluded Roblox Accounts ({count})', { count: exclusions.length })}</Card.Title>
            </Card.Header>
            <Card.Content className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Input
                  className="flex-1"
                  placeholder={tx('Roblox Username')}
                  value={newRbxUser}
                  onChange={(e) => setNewRbxUser(e.target.value)}
                />
                <Input
                  className="w-40"
                  placeholder={tx('Roblox User ID')}
                  value={newRbxId}
                  onChange={(e) => setNewRbxId(e.target.value)}
                />
                <Button size="sm" variant="secondary" onPress={() => void addExclusion()}>
                  {tx('Exclude User')}
                </Button>
              </div>
              {exclusions.map((ex) => (
                <div
                  key={ex._id}
                  className="flex items-center justify-between rounded-xl border border-border bg-surface-secondary/40 px-3 py-2 text-sm"
                >
                  <span>
                    <strong>{ex.robloxUsername}</strong> (<code>{ex.robloxUserId}</code>)
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    isIconOnly
                    onPress={async () => {
                      if (!guildId) return;
                      await apiFetch(`/api/v1/guilds/${guildId}/roblox/exclusions/${ex._id}`, { method: 'DELETE' });
                      await loadExclusions();
                    }}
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
