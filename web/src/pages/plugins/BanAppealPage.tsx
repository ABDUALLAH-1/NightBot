import React, { useEffect, useState } from 'react';
import { Button, Card, Chip, Input, Label, Switch, Tabs, TextArea, toast } from '@heroui/react';
import { Check, Copy, Plus, Trash2, X } from 'lucide-react';
import type { BanAppealConfig } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { NumberField, SelectField, TextField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { TagInput } from '../../components/common/TagInput.js';
import { apiFetch } from '../../lib/api.js';
import { useSectionConfig } from './useSectionConfig.js';

interface AppealSubmissionDoc {
  _id: string;
  userId: string;
  userTag: string;
  banReasonSnapshot: string;
  answers: Record<string, string>;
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
    toast.success(`Appeal ${decision}`);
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
              toast.success('Copied Ban Appeal Portal link');
            }}
          >
            <Copy className="h-3.5 w-3.5 me-1" /> Copy Portal URL
          </Button>
        }
      />

      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">Loading Ban Appeal...</p>
      ) : (
        <Tabs defaultSelectedKey="queue" className="space-y-4 pb-20">
          <Tabs.ListContainer>
            <Tabs.List>
              <Tabs.Tab id="queue">
                Appeals Queue ({appeals.length})<Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="settings">
                Portal Settings &amp; Questions
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>

          <Tabs.Panel id="queue" className="space-y-3">
            {appeals.map((a) => (
              <Card key={a._id} className="nb-glow-card">
                <Card.Header className="flex flex-wrap items-center justify-between gap-2 pb-2">
                  <div>
                    <Card.Title className="text-base">{a.userTag || a.userId}</Card.Title>
                    <Card.Description className="text-xs">
                      Ban Reason: {a.banReasonSnapshot || 'Not specified'}
                    </Card.Description>
                  </div>
                  <Chip
                    size="sm"
                    color={a.status === 'accepted' ? 'success' : a.status === 'denied' ? 'danger' : 'warning'}
                    variant="soft"
                  >
                    <Chip.Label className="capitalize">{a.status}</Chip.Label>
                  </Chip>
                </Card.Header>
                <Card.Content className="space-y-3">
                  <div className="rounded-xl bg-surface-secondary/40 p-3 text-sm space-y-1">
                    {Object.entries(a.answers ?? {}).map(([k, v]) => (
                      <div key={k}>
                        <span className="font-mono text-xs text-muted me-2">{k}:</span>
                        <span>{String(v)}</span>
                      </div>
                    ))}
                  </div>
                  {a.status === 'pending' && (
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="primary" onPress={() => void review(a._id, 'accepted')}>
                        <Check className="h-3.5 w-3.5 me-1" /> Accept &amp; Unban
                      </Button>
                      <Button size="sm" variant="danger-soft" onPress={() => void review(a._id, 'denied')}>
                        <X className="h-3.5 w-3.5 me-1" /> Deny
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
                    Public Appeal Portal Open
                  </Switch.Content>
                </Switch>
                <div>
                  <Label>Vanity Slug (optional)</Label>
                  <Input
                    value={data.vanitySlug ?? ''}
                    placeholder="my-community"
                    onChange={(e) =>
                      setData({ ...data, vanitySlug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })
                    }
                  />
                </div>
                <div>
                  <Label>Appeals Log Channel</Label>
                  <SingleChannelPicker
                    value={data.logChannelId}
                    onChange={(logChannelId) => setData({ ...data, logChannelId })}
                  />
                </div>
                <div>
                  <Label>Alert Roles</Label>
                  <MultiRolePicker
                    values={data.alertRoles}
                    onChange={(alertRoles) => setData({ ...data, alertRoles })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label>Non-Appealable Ban Reason Snippets</Label>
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
                    Allow Appealing Temporary Bans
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
                    Allow Re-Appealing After Cooldown
                  </Switch.Content>
                </Switch>
                {data.allowTempAppeals && (
                  <NumberField
                    label="Temporary Bans Must Be at Least (Days)"
                    max={365}
                    value={data.minTempBanDays}
                    onChange={(minTempBanDays) => setData({ ...data, minTempBanDays })}
                  />
                )}
                {data.allowMultipleAppeals && (
                  <NumberField
                    label="Days Between Appeals"
                    max={365}
                    value={data.appealCooldownDays}
                    onChange={(appealCooldownDays) => setData({ ...data, appealCooldownDays })}
                  />
                )}
                <SelectField
                  label="Waiting Time Shown to Members"
                  value={data.turnaroundMode}
                  options={[
                    ['manual', 'A number I set'],
                    ['automatic', 'Average of past reviews'],
                  ]}
                  onChange={(turnaroundMode) => setData({ ...data, turnaroundMode })}
                />
                <NumberField
                  label={data.turnaroundMode === 'manual' ? 'Waiting Time (Days)' : 'Days Until There Are Past Reviews'}
                  min={1}
                  max={365}
                  value={data.turnaroundDays}
                  onChange={(turnaroundDays) => setData({ ...data, turnaroundDays })}
                />
              </Card.Content>
            </Card>

            <Card className="nb-glow-card">
              <Card.Header>
                <Card.Title>Page Appearance</Card.Title>
              </Card.Header>
              <Card.Content className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label="Title"
                  hint="{server.name} becomes your server's name."
                  maxLength={200}
                  value={data.appearance.title ?? ''}
                  onChange={(title) => setAppearance({ title })}
                />
                <TextField
                  label="Submit Button Text"
                  maxLength={80}
                  value={data.appearance.submitLabel ?? ''}
                  onChange={(submitLabel) => setAppearance({ submitLabel })}
                />
                <div className="sm:col-span-2">
                  <TextField
                    label="Description"
                    hint="{appealTurnover} becomes the waiting time in days."
                    maxLength={2000}
                    value={data.appearance.description ?? ''}
                    onChange={(description) => setAppearance({ description })}
                  />
                </div>
                <TextField
                  label="Banner Image Link"
                  placeholder="https://"
                  maxLength={2048}
                  value={data.appearance.bannerUrl ?? ''}
                  onChange={(bannerUrl) => setAppearance({ bannerUrl })}
                />
                <div>
                  <Label htmlFor="appeal-accent">Button Color</Label>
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
              <Card.Header className="flex items-center justify-between">
                <Card.Title>Appeal Questions ({data.questions.length})</Card.Title>
                <Button
                  size="sm"
                  variant="primary"
                  onPress={() =>
                    setData({
                      ...data,
                      questions: [
                        ...data.questions,
                        { id: `baq_${Date.now()}`, type: 'long_answer', title: 'New Appeal Question', required: true },
                      ],
                    })
                  }
                >
                  <Plus className="h-3.5 w-3.5 me-1" /> Add Question
                </Button>
              </Card.Header>
              <Card.Content className="space-y-3">
                {data.questions.map((q, idx) => (
                  <div key={q.id} className="flex gap-2 items-center">
                    <TextArea
                      rows={1}
                      value={q.title}
                      onChange={(e) => {
                        const copy = [...data.questions];
                        copy[idx] = { ...q, title: e.target.value };
                        setData({ ...data, questions: copy });
                      }}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      isIconOnly
                      onPress={() => setData({ ...data, questions: data.questions.filter((_, i) => i !== idx) })}
                    >
                      <Trash2 className="h-4 w-4 text-red-400" />
                    </Button>
                  </div>
                ))}
              </Card.Content>
            </Card>
          </Tabs.Panel>
        </Tabs>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
