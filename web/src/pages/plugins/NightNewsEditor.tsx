import React, { useEffect, useState } from 'react';
import { Button, Card, Label, toast } from '@heroui/react';
import { ArrowLeft, Save, Send, UserRound } from 'lucide-react';
import { NIGHT_NEWS_LIMITS, type MessagePayload, type NightNewsIssueInput } from '@nightbot/shared';
import { DiscordMarkdown } from '../../components/builders/DiscordMarkdown.js';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { ConfirmModal } from '../../components/common/ConfirmModal.js';
import { NumberField, SelectField, SwitchField, TextField } from '../../components/common/fields.js';
import { MultiRolePicker, SingleRolePicker } from '../../components/common/RolePicker.js';
import { tx, txDate } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { useAuth } from '../../lib/authContext.js';
import { toLocalInput } from '../../lib/localInput.js';
import type { NightNewsIssue } from './NightNewsList.js';

export const newIssue = (): NightNewsIssueInput => ({
  name: '',
  message: { mode: 'text', content: '', allowMentions: false },
  audience: { kind: 'all', requiredRoles: [], excludedRoles: [] },
  channelPost: { enabled: false, channelId: null, ping: 'none', pingRoleId: null, subscribeButton: true },
  schedule: { mode: 'now', at: null, every: 1, unit: 'weeks' },
});

/** The parts of an Issue that can be written, without what the server adds. */
export const inputOf = ({ name, message, audience, channelPost, schedule }: NightNewsIssueInput) => ({
  name,
  message,
  audience,
  channelPost,
  schedule,
});

/** How many members would get it, a moment after the last change. */
function useRecipientCount(base: string, audience: NightNewsIssueInput['audience']): number | null {
  const [count, setCount] = useState<number | null>(null);
  const body = JSON.stringify(audience);
  const incomplete = audience.kind === 'roles' && audience.requiredRoles.length === 0;
  useEffect(() => {
    setCount(null);
    if (incomplete) return;
    let current = true;
    const timer = setTimeout(() => {
      apiFetch<{ count: number }>(`${base}/recipients`, { method: 'POST', body, silent: true })
        .then((res) => current && setCount(res.count))
        .catch(() => null);
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [base, body, incomplete]);
  return count;
}

export function NightNewsEditor({
  guildId,
  initial,
  issue,
  onClose,
  onSent,
}: {
  guildId: string;
  initial: NightNewsIssueInput;
  /** The saved draft, if there is one. */
  issue: NightNewsIssue | null;
  onClose: () => void;
  onSent: () => void;
}) {
  const base = `/api/v1/guilds/${guildId}/nightnews`;
  const { guildSummary, hasPagePerm } = useAuth();
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState(issue);
  const [savedText, setSavedText] = useState(issue ? JSON.stringify(inputOf(initial)) : '');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<NightNewsIssue | null>(null);
  const [leaving, setLeaving] = useState(false);
  const count = useRecipientCount(base, draft.audience);

  const change = (patch: Partial<NightNewsIssueInput>) => setDraft((d) => ({ ...d, ...patch }));
  const { audience, channelPost: post, schedule } = draft;
  const setAudience = (patch: Partial<typeof audience>) => change({ audience: { ...audience, ...patch } });
  const setPost = (patch: Partial<typeof post>) => change({ channelPost: { ...post, ...patch } });
  const setSchedule = (patch: Partial<typeof schedule>) => change({ schedule: { ...schedule, ...patch } });

  const enabled = Boolean(guildSummary?.enabledPlugins?.nightnews);
  const dirty = JSON.stringify(inputOf(draft)) !== savedText;
  const canSave = hasPagePerm('nightnews', saved ? 'edit' : 'create');
  const canSend = hasPagePerm('nightnews', 'send');

  /** Null after an error, which apiFetch already showed. */
  const save = async (): Promise<NightNewsIssue | null> => {
    const text = JSON.stringify(inputOf(draft));
    const path = saved ? `${base}/issues/${saved.number}` : `${base}/issues`;
    const res = await apiFetch<{ issue: NightNewsIssue }>(path, { method: saved ? 'PUT' : 'POST', body: text }).catch(
      () => null
    );
    if (!res) return null;
    setSaved(res.issue);
    setSavedText(text);
    return res.issue;
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    await work();
    setBusy(false);
  };

  const saveDraft = () =>
    run(async () => {
      if (await save()) toast.success(tx('Draft saved'));
    });
  const test = () =>
    run(async () => {
      await apiFetch(`${base}/test`, { method: 'POST', body: JSON.stringify({ message: draft.message }) })
        .then(() => toast.success(tx('Sent. Look at your DMs.')))
        .catch(() => null);
    });
  const review = () =>
    run(async () => {
      setConfirming(dirty ? await save() : saved);
    });
  const send = () =>
    run(async () => {
      const sent = await apiFetch(`${base}/issues/${confirming!.number}/send`, {
        method: 'POST',
        body: JSON.stringify({ version: confirming!.version }),
      }).catch(() => null);
      setConfirming(null);
      if (!sent) return;
      toast.success(schedule.mode === 'at' || schedule.at ? tx('It is planned') : tx('Sending has started'));
      onSent();
    });

  const later = schedule.mode !== 'now' && schedule.at;
  const channelName = guildSummary?.channels.find((c) => c.id === post.channelId)?.name ?? '';
  const summary = [
    count === null
      ? tx('It goes to everyone who fits when it is sent.')
      : tx('Members who get a DM now: {count}.', { count }),
    post.enabled ? tx('It is also posted in #{channel}.', { channel: channelName }) : '',
    post.enabled && post.ping === 'everyone' ? tx('That post pings @everyone.') : '',
    later ? tx('It is sent on {date}.', { date: txDate(schedule.at!) }) : tx('It is sent right away.'),
    schedule.mode === 'repeat' ? tx('It repeats until you stop it.') : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="space-y-4">
      <Button size="sm" variant="ghost" onPress={() => (dirty && canSave ? setLeaving(true) : onClose())}>
        <ArrowLeft className="h-4 w-4 me-1 rtl:rotate-180" /> {tx('Back to the Drafts')}
      </Button>

      <Card className="nb-glow-card">
        <Card.Header>
          <Card.Title>{saved ? tx('Issue #{number}', { number: saved.number }) : tx('New Issue')}</Card.Title>
        </Card.Header>
        <Card.Content className="space-y-4">
          <TextField
            label={tx('Name')}
            hint={tx('Only staff see it.')}
            maxLength={NIGHT_NEWS_LIMITS.NAME}
            value={draft.name}
            onChange={(name) => change({ name })}
          />
          <UnifiedMessageEditor
            extras={false}
            value={draft.message as MessagePayload}
            onChange={(message) => change({ message: message as NightNewsIssueInput['message'] })}
          />
          {draft.message.mode !== 'components_v2' && draft.message.content && (
            <div>
              <Label>{tx('Preview of the Text')}</Label>
              <div className="discord-preview-dark rounded-2xl p-4">
                <DiscordMarkdown text={draft.message.content} />
              </div>
            </div>
          )}
          <p className="text-xs text-muted">
            {tx('Every DM also shows the name of your server and an Unsubscribe button. DMs only allow link buttons.')}
          </p>
        </Card.Content>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card className="nb-glow-card">
          <Card.Header>
            <Card.Title>{tx('Who Gets It')}</Card.Title>
          </Card.Header>
          <Card.Content className="space-y-4">
            <SelectField
              label={tx('Send To')}
              value={audience.kind}
              onChange={(kind) => setAudience({ kind, ...(kind === 'all' && { requiredRoles: [] }) })}
              options={[
                ['all', tx('All Subscribers')],
                ['roles', tx('Subscribers With Certain Roles')],
              ]}
            />
            {audience.kind === 'roles' && (
              <div>
                <Label>{tx('Only for These Roles')}</Label>
                <MultiRolePicker
                  values={audience.requiredRoles}
                  onChange={(requiredRoles) => setAudience({ requiredRoles })}
                />
                <p className="mt-1 text-xs text-muted">{tx('One of them is enough.')}</p>
              </div>
            )}
            <div>
              <Label>{tx('Leave Out These Roles')}</Label>
              <MultiRolePicker
                values={audience.excludedRoles}
                onChange={(excludedRoles) => setAudience({ excludedRoles })}
              />
            </div>
            <p className="flex items-center gap-2 text-sm" aria-live="polite">
              <UserRound className="h-4 w-4 text-accent" />
              {count === null ? tx('Counting...') : tx('Members who get a DM now: {count}.', { count })}
            </p>
          </Card.Content>
        </Card>

        <Card className="nb-glow-card">
          <Card.Header>
            <Card.Title>{tx('When')}</Card.Title>
          </Card.Header>
          <Card.Content className="space-y-4">
            <SelectField
              label={tx('Send Time')}
              value={schedule.mode}
              onChange={(mode) => setSchedule({ mode, ...(mode === 'now' && { at: null }) })}
              options={[
                ['now', tx('Now')],
                ['at', tx('At a Date and Time')],
                ['repeat', tx('Again and Again')],
              ]}
            />
            {schedule.mode !== 'now' && (
              <div>
                <Label htmlFor="nightnews-at">
                  {schedule.mode === 'at' ? tx('Date and Time') : tx('First Time (Empty Means Now)')}
                </Label>
                <input
                  id="nightnews-at"
                  type="datetime-local"
                  className="h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm"
                  value={toLocalInput(schedule.at)}
                  onChange={(e) => setSchedule({ at: e.target.value ? new Date(e.target.value).toISOString() : null })}
                />
                <p className="mt-1 text-xs text-muted">{tx('In your own time zone.')}</p>
              </div>
            )}
            {schedule.mode === 'repeat' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <NumberField
                  label={tx('Every')}
                  min={1}
                  max={365}
                  value={schedule.every}
                  onChange={(every) => setSchedule({ every })}
                />
                <SelectField
                  label={tx('Unit')}
                  value={schedule.unit}
                  onChange={(unit) => setSchedule({ unit })}
                  options={[
                    ['hours', tx('Hours')],
                    ['days', tx('Days')],
                    ['weeks', tx('Weeks')],
                    ['months', tx('Months')],
                  ]}
                />
              </div>
            )}
          </Card.Content>
        </Card>
      </div>

      <Card className="nb-glow-card">
        <Card.Header>
          <Card.Title>{tx('Channel Post')}</Card.Title>
          <Card.Description>
            {tx('Reaches members who did not subscribe, and invites them to. They get no DM.')}
          </Card.Description>
        </Card.Header>
        <Card.Content className="space-y-4">
          <SwitchField
            label={tx('Also Post It in a Channel')}
            value={post.enabled}
            onChange={(on) => setPost({ enabled: on })}
          />
          {post.enabled && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{tx('Post In')}</Label>
                <SingleChannelPicker value={post.channelId} onChange={(id) => setPost({ channelId: id ?? null })} />
              </div>
              <SelectField
                label={tx('Ping')}
                value={post.ping}
                onChange={(ping) => setPost({ ping, ...(ping !== 'role' && { pingRoleId: null }) })}
                options={[
                  ['none', tx('Nobody')],
                  ['everyone', '@everyone'],
                  ['role', tx('A Role')],
                ]}
              />
              {post.ping === 'role' && (
                <div>
                  <Label>{tx('Ping This Role')}</Label>
                  <SingleRolePicker value={post.pingRoleId} onChange={(id) => setPost({ pingRoleId: id ?? null })} />
                </div>
              )}
              <SwitchField
                label={tx('Show the Subscribe Button')}
                value={post.subscribeButton}
                onChange={(subscribeButton) => setPost({ subscribeButton })}
              />
            </div>
          )}
        </Card.Content>
      </Card>

      <div className="flex flex-wrap items-center gap-2 pb-20">
        {canSend && (
          <Button
            variant="primary"
            isDisabled={busy || !enabled || !draft.name.trim() || (dirty && !canSave)}
            onPress={() => void review()}
          >
            <Send className="h-4 w-4 me-1" /> {schedule.mode === 'now' ? tx('Send...') : tx('Plan...')}
          </Button>
        )}
        {canSave && (
          <Button
            variant="secondary"
            isDisabled={busy || !dirty || !draft.name.trim()}
            onPress={() => void saveDraft()}
          >
            <Save className="h-4 w-4 me-1" /> {tx('Save Draft')}
          </Button>
        )}
        {hasPagePerm('nightnews', 'create') && (
          <Button variant="outline" isDisabled={busy} onPress={() => void test()}>
            {tx('Send a Test to Me')}
          </Button>
        )}
        {!enabled && <p className="text-sm text-warning">{tx('Turn this plugin on first.')}</p>}
        {enabled && !draft.name.trim() && <p className="text-sm text-muted">{tx('Give it a name first.')}</p>}
      </div>

      <ConfirmModal
        isOpen={Boolean(confirming)}
        onClose={() => setConfirming(null)}
        onConfirm={send}
        busy={busy}
        danger={false}
        title={schedule.mode === 'now' ? tx('Send This Issue?') : tx('Plan This Issue?')}
        description={summary}
        confirmLabel={schedule.mode === 'now' ? tx('Send Now') : tx('Plan It')}
      />
      <ConfirmModal
        isOpen={leaving}
        onClose={() => setLeaving(false)}
        onConfirm={onClose}
        title={tx('Leave Without Saving?')}
        description={tx('Your latest changes to this Issue will be lost.')}
        confirmLabel={tx('Leave')}
      />
    </div>
  );
}
