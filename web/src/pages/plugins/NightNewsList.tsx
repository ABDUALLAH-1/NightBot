import React, { useCallback, useEffect, useState } from 'react';
import { Button, Chip, Modal, toast } from '@heroui/react';
import { Copy, Edit, ExternalLink, Pause, Play, RotateCcw, Trash2, Users } from 'lucide-react';
import type { NightNewsIssueInput } from '@nightbot/shared';
import { useTranslation } from 'react-i18next';
import { ConfirmModal } from '../../components/common/ConfirmModal.js';
import { SelectField } from '../../components/common/fields.js';
import { tx, txDate, txListed } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { useAuth } from '../../lib/authContext.js';

export type IssueListState = 'drafts' | 'active' | 'history';
type Results = Record<string, number>;

export interface NightNewsIssue extends NightNewsIssueInput {
  number: number;
  version: number;
  status: 'draft' | 'scheduled' | 'preparing' | 'sending' | 'paused' | 'done' | 'cancelled';
  pausedReason: 'staff' | 'plugin_off' | 'flagged' | 'rejected' | null;
  repeated: boolean;
  createdByName: string;
  sentByName: string | null;
  sendAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  total: number;
  results: Results | null;
  post: 'waiting' | 'claimed' | 'done' | 'failed' | null;
  postUrl: string | null;
}

const REFRESH_MS = 4000;

/** What happened to a DM, in the order staff care about. */
const RESULT_LABELS = [
  ['sent', 'Sent'],
  ['waiting', 'Waiting'],
  ['claimed', 'Being Sent'],
  ['closed', 'DMs Closed'],
  ['left', 'Left the Server'],
  ['skipped', 'No Longer Subscribed'],
  ['failed', 'Failed'],
  ['unknown', 'Not Sure'],
  ['cancelled', 'Cancelled'],
] as const;

const STATUS_LABELS: Record<
  NightNewsIssue['status'],
  { label: string; color: 'default' | 'accent' | 'success' | 'warning' }
> = {
  draft: { label: 'Draft', color: 'default' },
  scheduled: { label: 'Planned', color: 'accent' },
  preparing: { label: 'Getting Ready', color: 'accent' },
  sending: { label: 'Sending', color: 'accent' },
  paused: { label: 'Paused', color: 'warning' },
  done: { label: 'Done', color: 'success' },
  cancelled: { label: 'Cancelled', color: 'default' },
};

const PAUSE_REASONS: Record<NonNullable<NightNewsIssue['pausedReason']>, { label: string }> = {
  staff: { label: 'Staff paused it.' },
  plugin_off: { label: 'The plugin was turned off. Turn it on, then resume.' },
  flagged: { label: 'Discord stopped NightBot from sending DMs for now. Wait some hours before you resume.' },
  rejected: { label: 'Discord did not accept this message. Cancel it, correct it in a new draft and send that.' },
};

type Action = 'unschedule' | 'pause' | 'resume' | 'cancel' | 'retry' | 'delete';

function Counts({ results }: { results: Results }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {RESULT_LABELS.filter(([state]) => state === 'sent' || results[state]).map(([state, label]) => (
        <li key={state}>
          <span className="text-muted">{txListed(label)}:</span> <strong>{results[state] ?? 0}</strong>
        </li>
      ))}
    </ul>
  );
}

function IssueCard({
  issue,
  onOpen,
  onCopy,
  onAct,
  onResults,
}: {
  issue: NightNewsIssue;
  onOpen: () => void;
  onCopy: () => void;
  onAct: (action: Action) => void;
  onResults: () => void;
}) {
  const { hasPagePerm } = useAuth();
  const canSend = hasPagePerm('nightnews', 'send');
  const canDelete = hasPagePerm('nightnews', 'delete');
  const { status, results } = issue;
  const over = status === 'done' || status === 'cancelled';
  const open = (results?.waiting ?? 0) + (results?.claimed ?? 0);
  const percent = issue.total > 0 && results ? Math.round(((issue.total - open) / issue.total) * 100) : 0;
  const when = over ? issue.finishedAt : status === 'scheduled' ? issue.sendAt : issue.startedAt;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface-secondary/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            <span className="text-muted">
              <bdi>#{issue.number}</bdi>
            </span>
            <bdi>{issue.name}</bdi>
            <Chip size="sm" variant="soft" color={STATUS_LABELS[status].color}>
              <Chip.Label>{txListed(STATUS_LABELS[status].label)}</Chip.Label>
            </Chip>
            {(issue.repeated || issue.schedule.mode === 'repeat') && (
              <Chip size="sm" variant="soft">
                <Chip.Label>{tx('Repeats')}</Chip.Label>
              </Chip>
            )}
          </p>
          <p className="text-xs text-muted">
            <bdi>{tx('Written by {name}', { name: issue.createdByName })}</bdi>
            {issue.sentByName && (
              <>
                {' '}
                · <bdi>{tx('Sent by {name}', { name: issue.sentByName })}</bdi>
              </>
            )}
            {when && (
              <>
                {' '}
                · <bdi>{txDate(when)}</bdi>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {issue.postUrl && (
            <a
              href={issue.postUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm text-accent hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" /> {tx('Open in Discord')}
            </a>
          )}
          {status === 'draft' && (
            <Button size="sm" variant="outline" onPress={onOpen}>
              <Edit className="h-3.5 w-3.5 me-1" /> {tx('Open the Draft')}
            </Button>
          )}
          {canSend && status === 'scheduled' && (
            <Button size="sm" variant="outline" onPress={() => onAct('unschedule')}>
              {tx('Stop and Make It a Draft')}
            </Button>
          )}
          {canSend && status === 'sending' && (
            <Button size="sm" variant="outline" onPress={() => onAct('pause')}>
              <Pause className="h-3.5 w-3.5 me-1" /> {tx('Pause')}
            </Button>
          )}
          {canSend && status === 'paused' && (
            <Button size="sm" variant="primary" onPress={() => onAct('resume')}>
              <Play className="h-3.5 w-3.5 me-1" /> {tx('Resume')}
            </Button>
          )}
          {canSend && ['preparing', 'sending', 'paused'].includes(status) && (
            <Button size="sm" variant="ghost" onPress={() => onAct('cancel')}>
              {tx('Stop for Good')}
            </Button>
          )}
          {canSend && status === 'done' && Boolean(results?.failed) && (
            <Button size="sm" variant="outline" onPress={() => onAct('retry')}>
              <RotateCcw className="h-3.5 w-3.5 me-1" /> {tx('Try the Failed Ones Again')}
            </Button>
          )}
          {issue.total > 0 && status !== 'draft' && (
            <Button size="sm" variant="ghost" onPress={onResults}>
              <Users className="h-3.5 w-3.5 me-1" /> {tx('Results')}
            </Button>
          )}
          {over && hasPagePerm('nightnews', 'create') && (
            <Button size="sm" variant="ghost" onPress={onCopy}>
              <Copy className="h-3.5 w-3.5 me-1" /> {tx('Copy to a New Draft')}
            </Button>
          )}
          {canDelete && (over || status === 'draft' || status === 'scheduled') && (
            <Button
              size="sm"
              variant="ghost"
              isIconOnly
              aria-label={tx('Delete Issue #{number}', { number: issue.number })}
              onPress={() => onAct('delete')}
            >
              <Trash2 className="h-4 w-4 text-red-400" />
            </Button>
          )}
        </div>
      </div>
      {status === 'paused' && issue.pausedReason && (
        <p className="text-sm text-warning">{txListed(PAUSE_REASONS[issue.pausedReason].label)}</p>
      )}
      {(status === 'sending' || status === 'paused') && results && (
        <div
          role="progressbar"
          aria-label={tx('Progress of Issue #{number}', { number: issue.number })}
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 overflow-hidden rounded-full bg-default"
        >
          <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
        </div>
      )}
      {results && <Counts results={results} />}
      {issue.post === 'failed' && (
        <p className="text-sm text-warning">
          {tx("The channel post did not work. Check NightBot's permissions in that channel.")}
        </p>
      )}
      {issue.post === 'claimed' && issue.status !== 'preparing' && (
        <p className="text-sm text-warning">
          {tx('NightBot stopped while posting in the channel. Check if the post is there.')}
        </p>
      )}
    </div>
  );
}

function ResultsModal({ base, issue, onClose }: { base: string; issue: NightNewsIssue; onClose: () => void }) {
  const [state, setState] = useState<string>('all');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{
    hasMore: boolean;
    results: Array<{ userId: string; name: string; state: string; at: string | null }>;
  } | null>(null);

  useEffect(() => {
    apiFetch<NonNullable<typeof data>>(`${base}/issues/${issue.number}/results?state=${state}&page=${page}`)
      .then(setData)
      .catch(() => null); // apiFetch already showed the reason
  }, [base, issue.number, state, page]);

  const labelOf = (value: string) => txListed(RESULT_LABELS.find(([key]) => key === value)?.[1] ?? value);
  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => !o && onClose()} isDismissable>
      <Modal.Container size="lg">
        <Modal.Dialog>
          <Modal.Header>
            <Modal.Heading>{tx('Results of Issue #{number}', { number: issue.number })}</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="max-h-[65vh] space-y-3 overflow-y-auto">
            <SelectField
              label={tx('Show')}
              value={state}
              onChange={(next) => {
                setState(next);
                setPage(0);
              }}
              options={[['all', tx('Everyone')], ...RESULT_LABELS.map(([key]) => [key, labelOf(key)] as const)]}
            />
            {data?.results.length === 0 && (
              <p className="py-6 text-center text-sm text-muted">
                {tx('Nothing here. The list of people is deleted 30 days after the end; the totals stay.')}
              </p>
            )}
            <ul className="divide-y divide-separator">
              {data?.results.map((r) => (
                <li key={r.userId} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                  <bdi>{r.name}</bdi>
                  <span className="text-muted">
                    {labelOf(r.state)}
                    {r.at && <> · {txDate(r.at)}</>}
                  </span>
                </li>
              ))}
            </ul>
          </Modal.Body>
          <Modal.Footer className="flex justify-end gap-2">
            <Button size="sm" variant="outline" isDisabled={page === 0} onPress={() => setPage((p) => p - 1)}>
              {tx('Previous')}
            </Button>
            <Button size="sm" variant="outline" isDisabled={!data?.hasMore} onPress={() => setPage((p) => p + 1)}>
              {tx('Next')}
            </Button>
            <Button size="sm" variant="ghost" onPress={onClose}>
              {tx('Close')}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

export function NightNewsList({
  guildId,
  state,
  onOpen,
  onCopy,
}: {
  guildId: string;
  state: IssueListState;
  onOpen: (issue: NightNewsIssue) => void;
  onCopy: (issue: NightNewsIssue) => void;
}) {
  const { t } = useTranslation();
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ issues: NightNewsIssue[]; hasMore: boolean } | null>(null);
  const [asking, setAsking] = useState<{ issue: NightNewsIssue; action: 'cancel' | 'delete' } | null>(null);
  const [showing, setShowing] = useState<NightNewsIssue | null>(null);
  const base = `/api/v1/guilds/${guildId}/nightnews`;

  const load = useCallback(
    (silent = false) =>
      apiFetch<{ issues: NightNewsIssue[]; hasMore: boolean }>(`${base}/issues?state=${state}&page=${page}`, { silent })
        .then(setData)
        .catch(() => null), // apiFetch already showed the reason
    [base, state, page]
  );
  useEffect(() => {
    void load();
    if (state !== 'active') return;
    const timer = setInterval(() => !document.hidden && void load(true), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, state]);

  const act = async (issue: NightNewsIssue, action: Action) => {
    const url = `${base}/issues/${issue.number}`;
    await (action === 'delete' ? apiFetch(url, { method: 'DELETE' }) : apiFetch(`${url}/${action}`, { method: 'POST' }))
      .then(() => toast.success(tx('Done')))
      .catch(() => null);
    setAsking(null);
    await load();
  };

  if (!data) return <p className="py-10 text-center text-sm text-muted">{t('common.loading')}</p>;
  return (
    <div className="space-y-3">
      {data.issues.length === 0 && (
        <p className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted">
          {state === 'drafts'
            ? tx('No drafts yet.')
            : state === 'active'
              ? tx('Nothing is planned or being sent.')
              : tx('Nothing has been sent yet.')}
        </p>
      )}
      {data.issues.map((issue) => (
        <IssueCard
          key={issue.number}
          issue={issue}
          onOpen={() => onOpen(issue)}
          onCopy={() => onCopy(issue)}
          onResults={() => setShowing(issue)}
          onAct={(action) =>
            action === 'cancel' || action === 'delete' ? setAsking({ issue, action }) : void act(issue, action)
          }
        />
      ))}
      {(page > 0 || data.hasMore) && (
        <div className="flex items-center justify-center gap-2">
          <Button size="sm" variant="outline" isDisabled={page === 0} onPress={() => setPage((p) => p - 1)}>
            {tx('Newer')}
          </Button>
          <Button size="sm" variant="outline" isDisabled={!data.hasMore} onPress={() => setPage((p) => p + 1)}>
            {tx('Older')}
          </Button>
        </div>
      )}
      {showing && <ResultsModal base={base} issue={showing} onClose={() => setShowing(null)} />}
      <ConfirmModal
        isOpen={Boolean(asking)}
        onClose={() => setAsking(null)}
        onConfirm={() => act(asking!.issue, asking!.action)}
        title={asking?.action === 'cancel' ? tx('Stop This Issue for Good?') : tx('Delete This Issue?')}
        description={
          asking?.action === 'cancel'
            ? tx('Members who are still waiting get no DM. DMs that were already sent stay.')
            : tx('Its message and results are deleted. DMs that were already sent stay.')
        }
        confirmLabel={asking?.action === 'cancel' ? tx('Stop for Good') : tx('Delete')}
      />
    </div>
  );
}
