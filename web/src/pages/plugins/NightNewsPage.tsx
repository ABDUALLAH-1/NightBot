import React, { useEffect, useState } from 'react';
import { Button, Card, Label, Tabs, TextArea, toast } from '@heroui/react';
import { Plus, Users } from 'lucide-react';
import { DISCORD_LIMITS, NIGHT_NEWS_LIMITS, type NightNewsConfig, type NightNewsIssueInput } from '@nightbot/shared';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { NumberField, SelectField, SwitchField, TextField } from '../../components/common/fields.js';
import { PagePermissionsCard } from '../../components/common/PermissionRules.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { tx, txDate } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { useAuth } from '../../lib/authContext.js';
import { inputOf, newIssue, NightNewsEditor } from './NightNewsEditor.js';
import { NightNewsList, type IssueListState, type NightNewsIssue } from './NightNewsList.js';
import { useSectionConfig } from './useSectionConfig.js';

interface Overview {
  subscribers: number;
  restingUntil: string | number | null;
  blockedRoles: string[];
}

function SubscribeSettings({
  guildId,
  data,
  dirty,
  blocked,
  onChange,
}: {
  guildId: string;
  data: NightNewsConfig;
  dirty: boolean;
  blocked: string[];
  onChange: (next: NightNewsConfig) => void;
}) {
  const { guildSummary, hasPagePerm } = useAuth();
  const [channelId, setChannelId] = useState<string | null>(null);
  const change = (patch: Partial<NightNewsConfig>) => onChange({ ...data, ...patch });
  const enabled = Boolean(guildSummary?.enabledPlugins?.nightnews);
  const names = blocked.map((id) => guildSummary?.roles.find((r) => r.id === id)?.name ?? id).join(', ');

  const post = () =>
    apiFetch(`/api/v1/guilds/${guildId}/nightnews/invite`, { method: 'POST', body: JSON.stringify({ channelId }) })
      .then(() => toast.success(tx('The button was posted')))
      .catch(() => null); // apiFetch already showed the reason

  return (
    <Card className="nb-glow-card">
      <Card.Header>
        <Card.Title>{tx('Subscribing')}</Card.Title>
        <Card.Description>
          {tx(
            'Members get your DMs after they take a Subscriber Role themselves: with the Subscribe button, a Reaction Roles panel or /nightnews. A role that staff or the bot gave them does not count until they press Subscribe once.'
          )}
        </Card.Description>
      </Card.Header>
      <Card.Content className="space-y-5">
        <div>
          <Label>{tx('Subscriber Roles')}</Label>
          <MultiRolePicker values={data.subscriberRoles} onChange={(subscriberRoles) => change({ subscriberRoles })} />
          <p className="mt-1 text-xs text-muted">
            {tx(
              'With several roles, members choose which ones they want. Without one, the button works without a role.'
            )}
          </p>
          {names && (
            <p className="mt-1 text-sm text-warning">
              {tx(
                "NightBot can't give these roles: {names}. Its own role must be above them, and they must not have staff powers.",
                { names }
              )}
            </p>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={tx('Button Text')}
            placeholder={tx('Subscribe')}
            maxLength={DISCORD_LIMITS.BUTTON_MAX_LABEL}
            value={data.button.label}
            onChange={(label) => change({ button: { ...data.button, label } })}
          />
          <SelectField
            label={tx('Button Color')}
            value={data.button.style}
            onChange={(style) => change({ button: { ...data.button, style } })}
            options={[
              ['green', tx('Green')],
              ['blurple', tx('Blue')],
              ['grey', tx('Grey')],
              ['red', tx('Red')],
            ]}
          />
          <div>
            <Label htmlFor="nightnews-invite">{tx('Text Above the Button')}</Label>
            <TextArea
              id="nightnews-invite"
              className="w-full"
              rows={3}
              maxLength={1500}
              value={data.inviteText}
              onChange={(e) => change({ inviteText: e.target.value })}
            />
            <p className="mt-1 text-xs text-muted">{tx('Empty means the built-in text, in the bot language.')}</p>
          </div>
          <div>
            <Label htmlFor="nightnews-confirm">{tx('Answer After Subscribing')}</Label>
            <TextArea
              id="nightnews-confirm"
              className="w-full"
              rows={3}
              maxLength={1000}
              value={data.confirmText}
              onChange={(e) => change({ confirmText: e.target.value })}
            />
            <p className="mt-1 text-xs text-muted">{tx('Empty means the built-in text, in the bot language.')}</p>
          </div>
          <SwitchField
            label={tx('Show the Button in the Welcome Message')}
            hint={tx('Needs the Welcome plugin and a join message in a channel.')}
            value={data.showIn.welcome}
            onChange={(welcome) => change({ showIn: { ...data.showIn, welcome } })}
          />
          <SwitchField
            label={tx('Show the Button After Join Verification')}
            hint={tx('Needs the Join Verification plugin.')}
            value={data.showIn.joinVerification}
            onChange={(joinVerification) => change({ showIn: { ...data.showIn, joinVerification } })}
          />
        </div>
        {hasPagePerm('nightnews', 'edit') && (
          <div className="space-y-2 border-t border-separator pt-4">
            <Label>{tx('Post the Subscribe Button')}</Label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-56 flex-1">
                <SingleChannelPicker value={channelId} onChange={(id) => setChannelId(id ?? null)} />
              </div>
              <Button variant="secondary" isDisabled={!channelId || dirty || !enabled} onPress={() => void post()}>
                {tx('Post It')}
              </Button>
            </div>
            {!enabled ? (
              <p className="text-xs text-warning">{tx('Turn this plugin on first.')}</p>
            ) : (
              dirty && <p className="text-xs text-muted">{tx('Save your changes first.')}</p>
            )}
          </div>
        )}
      </Card.Content>
    </Card>
  );
}

export function NightNewsPage() {
  const { guildId, data, setData, loading, saving, dirty, save, reset } =
    useSectionConfig<NightNewsConfig>('nightNews');
  const { hasPagePerm } = useAuth();
  const [tab, setTab] = useState<IssueListState | 'settings'>('drafts');
  const [editing, setEditing] = useState<{ input: NightNewsIssueInput; issue: NightNewsIssue | null } | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);

  useEffect(() => {
    if (!guildId) return;
    apiFetch<Overview>(`/api/v1/guilds/${guildId}/nightnews`)
      .then(setOverview)
      .catch(() => null); // apiFetch already showed the reason
  }, [guildId, tab, saving]);

  const open = (issue: NightNewsIssue) => setEditing({ input: inputOf(issue), issue });
  const copy = (issue: NightNewsIssue) => {
    setEditing({ input: { ...inputOf(issue), schedule: newIssue().schedule }, issue: null });
    setTab('drafts');
  };
  const list = (state: IssueListState) =>
    guildId && <NightNewsList guildId={guildId} state={state} onOpen={open} onCopy={copy} />;

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="nightnews" />
      {overview && (
        <div className="mb-4 space-y-1 text-sm">
          <p className="flex items-center gap-2">
            <Users className="h-4 w-4 text-accent" /> {tx('Subscribers: {count}', { count: overview.subscribers })}
          </p>
          {overview.restingUntil && (
            <p className="text-warning">
              {tx('Discord asked NightBot to slow down. Sending goes on by itself at {date}.', {
                date: txDate(overview.restingUntil),
              })}
            </p>
          )}
        </div>
      )}
      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) => setTab(key as IssueListState | 'settings')}
        className="space-y-4 pb-20"
      >
        <Tabs.ListContainer>
          <Tabs.List>
            <Tabs.Tab id="drafts">
              {tx('Drafts')}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="active" className="whitespace-nowrap">
              {tx('Planned and Sending')}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="history">
              {tx('History')}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="settings">
              {tx('Settings')}
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel id="drafts" className="space-y-4">
          {editing && guildId ? (
            <NightNewsEditor
              guildId={guildId}
              initial={editing.input}
              issue={editing.issue}
              onClose={() => setEditing(null)}
              onSent={() => {
                setEditing(null);
                setTab('active');
              }}
            />
          ) : (
            <>
              {hasPagePerm('nightnews', 'create') && (
                <Button variant="primary" onPress={() => setEditing({ input: newIssue(), issue: null })}>
                  <Plus className="h-4 w-4 me-1" /> {tx('New Issue')}
                </Button>
              )}
              {list('drafts')}
            </>
          )}
        </Tabs.Panel>
        <Tabs.Panel id="active">{list('active')}</Tabs.Panel>
        <Tabs.Panel id="history">{list('history')}</Tabs.Panel>
        <Tabs.Panel id="settings" className="space-y-4">
          {loading || !data || !guildId ? (
            <p className="py-10 text-center text-sm text-muted">{tx('Loading NightNews...')}</p>
          ) : (
            <>
              <SubscribeSettings
                guildId={guildId}
                data={data}
                dirty={dirty}
                blocked={overview?.blockedRoles ?? []}
                onChange={setData}
              />
              <Card className="nb-glow-card">
                <Card.Header>
                  <Card.Title>{tx('Speed')}</Card.Title>
                </Card.Header>
                <Card.Content className="grid gap-4 sm:grid-cols-2">
                  <SelectField
                    label={tx('How Fast')}
                    hint={tx('NightBot always slows down when Discord asks for it.')}
                    value={data.speed.mode}
                    onChange={(mode) => setData({ ...data, speed: { ...data.speed, mode } })}
                    options={[
                      ['auto', tx('As Fast as Discord Accepts')],
                      ['fixed', tx('Slower')],
                    ]}
                  />
                  {data.speed.mode === 'fixed' && (
                    <NumberField
                      label={tx('At Most This Many DMs a Minute')}
                      min={1}
                      max={NIGHT_NEWS_LIMITS.MAX_PER_MINUTE}
                      value={data.speed.perMinute}
                      onChange={(perMinute) => setData({ ...data, speed: { ...data.speed, perMinute } })}
                    />
                  )}
                </Card.Content>
              </Card>
              {hasPagePerm('settings', 'edit') && <PagePermissionsCard guildId={guildId} pageKey="nightnews" />}
            </>
          )}
        </Tabs.Panel>
      </Tabs>
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
