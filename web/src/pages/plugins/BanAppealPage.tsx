import React, { useEffect, useState } from 'react';
import { Button, Card, Chip, Input, Label, Switch, Tabs, toast } from '@heroui/react';
import { Check, Copy, Plus, X } from 'lucide-react';
import { APPEAL_QUESTION_TYPES, type BanAppealConfig } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { NumberField, SelectField, TextField } from '../../components/common/fields.js';
import { QuestionEditor } from '../../components/forms/QuestionEditor.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { TagInput } from '../../components/common/TagInput.js';
import { apiFetch } from '../../lib/api.js';
import { useSectionConfig } from './useSectionConfig.js';
import { tx, txWord } from '../../i18n/tx.js';

interface AppealSubmissionDoc {
  _id: string;
  userId: string;
  userTag: string;
  banReasonSnapshot: string;
  answers: Record<string, string | string[]>;
  status: string;
  createdAt: string;
}

export function BanAppealPage() {
  const { guildId, data, setData, loading, saving, dirty, save, reset } =
    useSectionConfig<BanAppealConfig>('banAppeal');
  const [appeals, setAppeals] = useState<AppealSubmissionDoc[]>([]);

  const loadAppeals = async () => {
    if (!guildId) return;
    const res = await apiFetch<{ appeals: AppealSubmissionDoc[] }>(`/api/v1/guilds/${guildId}/appeals`);
    setAppeals(res.appeals);
  };

  useEffect(() => {
    void loadAppeals();
  }, [guildId]);

  const review = async (id: string, decision: 'accepted' | 'denied') => {
    if (!guildId) return;
    await apiFetch(`/api/v1/guilds/${guildId}/appeals/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    toast.success(decision === 'accepted' ? tx('Appeal accepted') : tx('Appeal denied'));
    await loadAppeals();
  };

  const setAppearance = (patch: Partial<BanAppealConfig['appearance']>) =>
    data && setData({ ...data, appearance: { ...data.appearance, ...patch } });

  const portalUrl = data?.vanitySlug
    ? `${window.location.origin}/appeal/${data.vanitySlug}`
    : `${window.location.origin}/appeal/${guildId}`;

  return (
    <AppShell showSidebar>
      <PluginHeader
        pluginId="ban-appeal"
        extraActions={
          <Button
            size="sm"
            variant="outline"
            onPress={() => {
              void navigator.clipboard.writeText(portalUrl);
              toast.success(tx('Copied Ban Appeal Portal link'));
            }}
          >
            <Copy className="h-3.5 w-3.5 me-1" /> {tx('Copy Portal URL')}
          </Button>
        }
      />

      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Ban Appeal...')}</p>
      ) : (
        <Tabs defaultSelectedKey="queue" className="space-y-4 pb-20">
          <Tabs.ListContainer>
            <Tabs.List>
              <Tabs.Tab id="queue">
                {tx('Appeals Queue ({count})', { count: appeals.length })}
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="settings">
                {tx('Portal Settings & Questions')}
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>

          <Tabs.Panel id="queue" className="space-y-3">
            {appeals.map((a) => (
              <Card key={a._id} className="nb-glow-card">
                <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                  <div>
                    <Card.Title className="text-base">{a.userTag || a.userId}</Card.Title>
                    <Card.Description className="text-xs">
                      {tx('Ban Reason: {banReasonSnapshot}', {
                        banReasonSnapshot: a.banReasonSnapshot || tx('Not specified'),
                      })}
                    </Card.Description>
                  </div>
                  <Chip
                    size="sm"
                    color={a.status === 'accepted' ? 'success' : a.status === 'denied' ? 'danger' : 'warning'}
                    variant="soft"
                  >
                    <Chip.Label className="capitalize">{txWord(a.status)}</Chip.Label>
                  </Chip>
                </Card.Header>
                <Card.Content className="space-y-3">
                  <div className="rounded-xl bg-surface-secondary/40 p-3 text-sm space-y-1">
                    {Object.entries(a.answers ?? {}).map(([k, v]) => (
                      <div key={k}>
                        <p className="text-xs text-muted">
                          {data.questions.find((q) => q.id === k)?.title ?? tx('Removed question')}
                        </p>
                        <p className="whitespace-pre-line">{Array.isArray(v) ? v.join(', ') : v}</p>
                      </div>
                    ))}
                  </div>
                  {a.status === 'pending' && (
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="primary" onPress={() => void review(a._id, 'accepted')}>
                        <Check className="h-3.5 w-3.5 me-1" /> {tx('Accept & Unban')}
                      </Button>
                      <Button size="sm" variant="danger-soft" onPress={() => void review(a._id, 'denied')}>
                        <X className="h-3.5 w-3.5 me-1" /> {tx('Deny')}
                      </Button>
                    </div>
                  )}
                </Card.Content>
              </Card>
            ))}
          </Tabs.Panel>

          <Tabs.Panel id="settings" className="space-y-6">
            <Card className="nb-glow-card">
              <Card.Content className="grid gap-4 sm:grid-cols-2">
                <Switch isSelected={data.enabled} onChange={(enabled) => setData({ ...data, enabled })}>
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Public Appeal Portal Open')}
                  </Switch.Content>
                </Switch>
                <div>
                  <Label>{tx('Vanity Slug (optional)')}</Label>
                  <Input
                    value={data.vanitySlug ?? ''}
                    placeholder="my-community"
                    onChange={(e) =>
                      setData({ ...data, vanitySlug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })
                    }
                  />
                </div>
                <div>
                  <Label>{tx('Appeals Log Channel')}</Label>
                  <SingleChannelPicker
                    value={data.logChannelId}
                    onChange={(logChannelId) => setData({ ...data, logChannelId })}
                  />
                </div>
                <div>
                  <Label>{tx('Alert Roles')}</Label>
                  <MultiRolePicker
                    values={data.alertRoles}
                    onChange={(alertRoles) => setData({ ...data, alertRoles })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label>{tx('Non-Appealable Ban Reason Snippets')}</Label>
                  <TagInput
                    values={data.bannedReasonSnippets}
                    onChange={(bannedReasonSnippets) => setData({ ...data, bannedReasonSnippets })}
                  />
                </div>
                <Switch
                  isSelected={data.allowTempAppeals}
                  onChange={(allowTempAppeals) => setData({ ...data, allowTempAppeals })}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Allow Appealing Temporary Bans')}
                  </Switch.Content>
                </Switch>
                <Switch
                  isSelected={data.allowMultipleAppeals}
                  onChange={(allowMultipleAppeals) => setData({ ...data, allowMultipleAppeals })}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Allow Re-Appealing After Cooldown')}
                  </Switch.Content>
                </Switch>
                {data.allowTempAppeals && (
                  <NumberField
                    label={tx('Temporary Bans Must Be at Least (Days)')}
                    max={365}
                    value={data.minTempBanDays}
                    onChange={(minTempBanDays) => setData({ ...data, minTempBanDays })}
                  />
                )}
                {data.allowMultipleAppeals && (
                  <NumberField
                    label={tx('Days Between Appeals')}
                    max={365}
                    value={data.appealCooldownDays}
                    onChange={(appealCooldownDays) => setData({ ...data, appealCooldownDays })}
                  />
                )}
                <SelectField
                  label={tx('Waiting Time Shown to Members')}
                  value={data.turnaroundMode}
                  options={[
                    ['manual', tx('A number I set')],
                    ['automatic', tx('Average of past reviews')],
                  ]}
                  onChange={(turnaroundMode) => setData({ ...data, turnaroundMode })}
                />
                <NumberField
                  label={
                    data.turnaroundMode === 'manual'
                      ? tx('Waiting Time (Days)')
                      : tx('Days Until There Are Past Reviews')
                  }
                  min={1}
                  max={365}
                  value={data.turnaroundDays}
                  onChange={(turnaroundDays) => setData({ ...data, turnaroundDays })}
                />
              </Card.Content>
            </Card>

            <Card className="nb-glow-card">
              <Card.Header>
                <Card.Title>{tx('Page Appearance')}</Card.Title>
              </Card.Header>
              <Card.Content className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label={tx('Title')}
                  hint={tx("{server.name} becomes your server's name.")}
                  maxLength={200}
                  value={data.appearance.title ?? ''}
                  onChange={(title) => setAppearance({ title })}
                />
                <TextField
                  label={tx('Submit Button Text')}
                  maxLength={80}
                  value={data.appearance.submitLabel ?? ''}
                  onChange={(submitLabel) => setAppearance({ submitLabel })}
                />
                <div className="sm:col-span-2">
                  <TextField
                    label={tx('Description')}
                    hint={tx('{appealTurnover} becomes the waiting time in days.')}
                    maxLength={2000}
                    value={data.appearance.description ?? ''}
                    onChange={(description) => setAppearance({ description })}
                  />
                </div>
                <TextField
                  label={tx('Banner Image Link')}
                  placeholder="https://"
                  maxLength={2048}
                  value={data.appearance.bannerUrl ?? ''}
                  onChange={(bannerUrl) => setAppearance({ bannerUrl })}
                />
                <div>
                  <Label htmlFor="appeal-accent">{tx('Button Color')}</Label>
                  <input
                    id="appeal-accent"
                    type="color"
                    className="block h-9 w-16 cursor-pointer rounded-lg border border-field-border bg-transparent"
                    value={data.appearance.accentColor ?? '#3b82f6'}
                    onChange={(e) => setAppearance({ accentColor: e.target.value })}
                  />
                </div>
              </Card.Content>
            </Card>

            <Card className="nb-glow-card">
              <Card.Header className="flex flex-row items-center justify-between">
                <Card.Title>{tx('Appeal Questions ({count})', { count: data.questions.length })}</Card.Title>
                <Button
                  size="sm"
                  variant="primary"
                  onPress={() =>
                    setData({
                      ...data,
                      questions: [
                        ...data.questions,
                        {
                          id: `baq_${Date.now()}`,
                          type: 'long_answer',
                          title: tx('New Appeal Question'),
                          required: true,
                        },
                      ],
                    })
                  }
                >
                  <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Question')}
                </Button>
              </Card.Header>
              <Card.Content>
                <QuestionEditor
                  questions={data.questions}
                  types={APPEAL_QUESTION_TYPES}
                  onChange={(questions) => setData({ ...data, questions })}
                />
              </Card.Content>
            </Card>
          </Tabs.Panel>
        </Tabs>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
