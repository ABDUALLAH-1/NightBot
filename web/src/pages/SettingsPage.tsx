import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Chip, Input, Label, Switch, Tabs, TextArea, toast } from '@heroui/react';
import { Plus, Shield, Trash2 } from 'lucide-react';
import {
  DASHBOARD_PAGE_KEYS,
  PLUGINS_REGISTRY,
  type DashboardPageKey,
  type DashboardPermissionsConfig,
  type GuildCoreSettings,
  type RbacEntry,
} from '@nightbot/shared';
import { AppShell } from '../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../components/layout/UnsavedChangesBar.js';
import { MultiChannelPicker } from '../components/common/ChannelPicker.js';
import { SelectField } from '../components/common/fields.js';
import { PluginHeader } from '../components/common/PluginHeader.js';
import { MultiRolePicker, SingleRolePicker } from '../components/common/RolePicker.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { useTranslation } from 'react-i18next';
import { tx, txListed, txWord } from '../i18n/tx.js';

/** A dashboard page as its plugin is called, or the general pages. */
const pageName = (key: DashboardPageKey) =>
  txListed(PLUGINS_REGISTRY.find((p) => p.pageKey === key)?.defaultName ?? '') || txWord(key);

export function SettingsPage() {
  const { guildId } = useParams();
  const { guildSummary, refreshGuildSummary } = useAuth();
  const { t } = useTranslation();

  const [core, setCore] = useState<GuildCoreSettings | null>(null);
  const [savedCore, setSavedCore] = useState<GuildCoreSettings | null>(null);
  const [rbac, setRbac] = useState<DashboardPermissionsConfig | null>(null);
  const [savedRbac, setSavedRbac] = useState<DashboardPermissionsConfig | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!guildId) return;
    void apiFetch<{ core: GuildCoreSettings; dashboardPermissions: DashboardPermissionsConfig }>(
      `/api/v1/guilds/${guildId}/settings`
    ).then((res) => {
      setCore(res.core);
      setSavedCore(res.core);
      setRbac(res.dashboardPermissions);
      setSavedRbac(res.dashboardPermissions);
    });
  }, [guildId]);

  const dirty =
    JSON.stringify(core) !== JSON.stringify(savedCore) || JSON.stringify(rbac) !== JSON.stringify(savedRbac);

  const handleSave = async () => {
    if (!guildId || !core || !rbac) return;
    setSaving(true);
    try {
      if (JSON.stringify(core) !== JSON.stringify(savedCore)) {
        const res = await apiFetch<{ core: GuildCoreSettings; warnings?: string[] }>(
          `/api/v1/guilds/${guildId}/settings/core`,
          {
            method: 'PATCH',
            body: JSON.stringify(core),
          }
        );
        for (const warning of res.warnings ?? []) toast.warning(txListed(warning));
        setCore(res.core);
        setSavedCore(res.core);
      }
      if (JSON.stringify(rbac) !== JSON.stringify(savedRbac)) {
        const res = await apiFetch<{ dashboardPermissions: DashboardPermissionsConfig }>(
          `/api/v1/guilds/${guildId}/settings/permissions`,
          {
            method: 'PUT',
            body: JSON.stringify(rbac),
          }
        );
        setRbac(res.dashboardPermissions);
        setSavedRbac(res.dashboardPermissions);
      }
      toast.success(t('common.savedSuccess'));
      await refreshGuildSummary();
    } finally {
      setSaving(false);
    }
  };

  const addRbacEntry = (roleId: string | undefined) => {
    if (!roleId || !rbac) return;
    if (rbac.entries.length >= 50) return;
    const entry: RbacEntry = {
      id: `rb_${Date.now()}`,
      targetType: 'role',
      targetId: roleId,
      pages: { overview: { view: true } },
    };
    setRbac({ ...rbac, entries: [...rbac.entries, entry] });
  };

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="settings" />

      {!core || !rbac ? (
        <p className="py-12 text-center text-sm text-muted">{t('common.loading')}</p>
      ) : (
        <Tabs defaultSelectedKey="core" className="space-y-4">
          <Tabs.ListContainer>
            <Tabs.List>
              <Tabs.Tab id="core">
                {tx('Core & Exclusions')}
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="profile">
                {tx('Bot Server Profile')}
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="permissions">
                {tx('Dashboard Permissions ({count}/50)', { count: rbac.entries.length })}
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>

          <Tabs.Panel id="core" className="space-y-4">
            <Card className="nb-glow-card">
              <Card.Content className="grid gap-5 sm:grid-cols-2 p-5">
                <div className="space-y-1.5">
                  <Label>{tx('Text Command Prefix')}</Label>
                  <Input
                    maxLength={5}
                    value={core.prefix}
                    onChange={(e) => setCore({ ...core, prefix: e.target.value })}
                  />
                </div>

                <SelectField
                  label={tx('Bot Language')}
                  hint={tx(
                    'What NightBot writes in Discord. Default messages change with it; messages you edited stay the same.'
                  )}
                  value={core.language ?? 'en'}
                  options={[
                    ['en', 'English'],
                    ['ar', 'العربية'],
                  ]}
                  onChange={(language) => setCore({ ...core, language })}
                />

                <div className="space-y-3 pt-2">
                  <Switch
                    isSelected={core.enablePrefixCommands}
                    onChange={(v) => setCore({ ...core, enablePrefixCommands: v })}
                  >
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Enable Prefix Commands')}
                    </Switch.Content>
                  </Switch>
                  <Switch isSelected={core.restrictToMods} onChange={(v) => setCore({ ...core, restrictToMods: v })}>
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Restrict All Bot Commands to Mods/Admins')}
                    </Switch.Content>
                  </Switch>
                  <Switch
                    isSelected={core.restrictSayToMods}
                    onChange={(v) => setCore({ ...core, restrictSayToMods: v })}
                  >
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Restrict /say Command to Mods/Admins')}
                    </Switch.Content>
                  </Switch>
                  <Switch isSelected={core.useDiscordReply} onChange={(v) => setCore({ ...core, useDiscordReply: v })}>
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Use Native Discord Reply for Responses')}
                    </Switch.Content>
                  </Switch>
                  <Switch
                    isSelected={core.respondWithEmbeds}
                    onChange={(v) => setCore({ ...core, respondWithEmbeds: v })}
                  >
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Respond Using Styled Embeds by Default')}
                    </Switch.Content>
                  </Switch>
                </div>

                <div className="space-y-1.5">
                  <Label>{tx('Globally Ignored Channels')}</Label>
                  <MultiChannelPicker
                    values={core.ignoredChannels}
                    onChange={(ignoredChannels) => setCore({ ...core, ignoredChannels })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>{tx('Globally Ignored Roles')}</Label>
                  <MultiRolePicker
                    values={core.ignoredRoles}
                    onChange={(ignoredRoles) => setCore({ ...core, ignoredRoles })}
                  />
                </div>
              </Card.Content>
            </Card>
          </Tabs.Panel>

          <Tabs.Panel id="profile" className="space-y-4">
            <Card className="nb-glow-card">
              <Card.Content className="grid gap-4 sm:grid-cols-2 p-5">
                <div className="space-y-1.5">
                  <Label>{tx('Custom Bot Nickname')}</Label>
                  <Input
                    value={core.botProfile.nickname}
                    placeholder="NightBot"
                    onChange={(e) => setCore({ ...core, botProfile: { ...core.botProfile, nickname: e.target.value } })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{tx('Custom Avatar URL')}</Label>
                  <Input
                    value={core.botProfile.avatarUrl}
                    placeholder="https://..."
                    onChange={(e) =>
                      setCore({ ...core, botProfile: { ...core.botProfile, avatarUrl: e.target.value } })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{tx('Custom Banner URL')}</Label>
                  <Input
                    value={core.botProfile.bannerUrl}
                    placeholder="https://..."
                    onChange={(e) =>
                      setCore({ ...core, botProfile: { ...core.botProfile, bannerUrl: e.target.value } })
                    }
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>{tx('Per-Server Bio')}</Label>
                  <TextArea
                    rows={3}
                    value={core.botProfile.bio}
                    placeholder={tx('Official moderation & community assistant...')}
                    onChange={(e) => setCore({ ...core, botProfile: { ...core.botProfile, bio: e.target.value } })}
                  />
                </div>
              </Card.Content>
            </Card>
          </Tabs.Panel>

          <Tabs.Panel id="permissions" className="space-y-4">
            <Card className="nb-glow-card">
              <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-4 pb-2">
                <div className="flex items-center gap-2">
                  <Shield className="h-5 w-5 text-accent" />
                  <Card.Title>{tx('Role-Based Dashboard Access')}</Card.Title>
                </div>
                {guildSummary?.guild.isOwner && (
                  <Switch isSelected={rbac.lockToOwnerOnly} onChange={(v) => setRbac({ ...rbac, lockToOwnerOnly: v })}>
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Lock Dashboard to Server Owner Only')}
                    </Switch.Content>
                  </Switch>
                )}
              </Card.Header>

              <Card.Content className="space-y-5 p-5">
                <div className="space-y-1.5">
                  <Label>{tx('Manager Roles (Full Dashboard Access)')}</Label>
                  <MultiRolePicker
                    values={rbac.managerRoles}
                    onChange={(managerRoles) => setRbac({ ...rbac, managerRoles })}
                  />
                </div>

                <div className="border-t border-separator pt-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label>{tx('Add Role Rule ({count}/50)', { count: rbac.entries.length })}</Label>
                    <div className="w-64">
                      <SingleRolePicker
                        value={undefined}
                        onChange={addRbacEntry}
                        placeholder={tx('+ Add role RBAC entry...')}
                      />
                    </div>
                  </div>

                  {rbac.entries.map((entry, idx) => {
                    const roleName = guildSummary?.roles.find((r) => r.id === entry.targetId)?.name ?? entry.targetId;
                    return (
                      <div
                        key={entry.id}
                        className="rounded-xl border border-border bg-surface-secondary/40 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Chip size="sm" color="accent" variant="soft">
                              <Chip.Label>{entry.targetType.toUpperCase()}</Chip.Label>
                            </Chip>
                            <span className="font-semibold text-sm">{roleName}</span>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            isIconOnly
                            onPress={() => setRbac({ ...rbac, entries: rbac.entries.filter((_, i) => i !== idx) })}
                          >
                            <Trash2 className="h-4 w-4 text-red-400" />
                          </Button>
                        </div>

                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {DASHBOARD_PAGE_KEYS.map((pageKey) => {
                            const cur = entry.pages[pageKey] ?? {};
                            return (
                              <div
                                key={pageKey}
                                className="rounded-lg border border-border bg-surface p-2 text-xs space-y-1.5"
                              >
                                <div className="font-semibold capitalize text-accent">{pageName(pageKey)}</div>
                                <div className="flex flex-wrap gap-2">
                                  {(['view', 'create', 'edit', 'delete'] as const).map((act) => (
                                    <label key={act} className="inline-flex items-center gap-1 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(cur[act])}
                                        onChange={(e) => {
                                          const copy = [...rbac.entries];
                                          copy[idx] = {
                                            ...entry,
                                            pages: {
                                              ...entry.pages,
                                              [pageKey]: { ...cur, [act]: e.target.checked },
                                            },
                                          };
                                          setRbac({ ...rbac, entries: copy });
                                        }}
                                      />
                                      <span>{txWord(act)}</span>
                                    </label>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}

                  {rbac.entries.length === 0 && (
                    <p className="text-xs text-muted flex items-center gap-1.5">
                      <Plus className="h-3.5 w-3.5" />{' '}
                      {tx('Add a role above to delegate scoped dashboard permissions.')}
                    </p>
                  )}
                </div>
              </Card.Content>
            </Card>
          </Tabs.Panel>
        </Tabs>
      )}

      <UnsavedChangesBar
        dirty={dirty}
        saving={saving}
        onSave={handleSave}
        onDiscard={() => {
          setCore(savedCore);
          setRbac(savedRbac);
        }}
      />
    </AppShell>
  );
}
