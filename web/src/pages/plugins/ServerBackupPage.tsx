import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Chip, Modal, toast } from '@heroui/react';
import { DatabaseBackup, RotateCcw, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ConfirmModal } from '../../components/common/ConfirmModal.js';
import { SwitchField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { AppShell } from '../../components/layout/AppShell.js';
import { tx, txDate } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { useAuth } from '../../lib/authContext.js';

interface Backup {
  _id: string;
  kind: 'daily' | 'manual';
  createdAt: string;
  roleCount: number;
  channelCount: number;
}

interface RestoreJob {
  state: 'running' | 'done';
  done: number;
  total: number;
  failed: string[];
}

interface Preview {
  roles: string[];
  channels: Array<{ name: string; isCategory: boolean }>;
  /** Channels that get lost permissions back. */
  permissions: number;
  /** The old server name, when it is different now. */
  serverName: string | null;
}

const LOOK_AGAIN_MS = 2_000;

export function ServerBackupPage() {
  const { guildId } = useParams();
  const { t } = useTranslation();
  const { guildSummary } = useAuth();
  const [backups, setBackups] = useState<Backup[] | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [job, setJob] = useState<RestoreJob | null>(null);
  const [copying, setCopying] = useState(false);
  const [deleting, setDeleting] = useState<Backup | null>(null);
  const [restoring, setRestoring] = useState<Backup | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [withSettings, setWithSettings] = useState(false);
  const base = `/api/v1/guilds/${guildId}/backups`;
  const enabled = Boolean(guildSummary?.enabledPlugins?.['server-backup']);

  const load = useCallback(async () => {
    const res = await apiFetch<{ backups: Backup[]; isOwner: boolean; job: RestoreJob | null }>(base);
    setBackups(res.backups);
    setIsOwner(res.isOwner);
    setJob(res.job);
  }, [base]);

  useEffect(() => {
    void load().catch(() => null); // apiFetch already showed the reason
  }, [load]);

  useEffect(() => {
    if (job?.state !== 'running') return;
    const timer = setTimeout(() => void load().catch(() => null), LOOK_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [job, load]);

  const copyNow = async () => {
    setCopying(true);
    await apiFetch(base, { method: 'POST' })
      .then(async () => {
        toast.success(tx('Backup saved'));
        await load();
      })
      .catch(() => null);
    setCopying(false);
  };

  const openRestore = async (backup: Backup) => {
    setPreview(null);
    setWithSettings(false);
    setRestoring(backup);
    await apiFetch<Preview>(`${base}/${backup._id}/preview`)
      .then(setPreview)
      .catch(() => setRestoring(null));
  };

  const restore = async () => {
    if (!restoring) return;
    await apiFetch<{ job: RestoreJob }>(`${base}/${restoring._id}/restore`, {
      method: 'POST',
      body: JSON.stringify({ settings: withSettings }),
    })
      .then((res) => setJob(res.job))
      .catch(() => null);
    setRestoring(null);
  };

  const remove = async () => {
    if (!deleting) return;
    await apiFetch(`${base}/${deleting._id}`, { method: 'DELETE' })
      .then(load)
      .catch(() => null);
    setDeleting(null);
  };

  const date = (backup: Backup) => txDate(backup.createdAt);
  const nothingMissing =
    preview && preview.roles.length + preview.channels.length + preview.permissions === 0 && !preview.serverName;

  return (
    <AppShell showSidebar>
      <PluginHeader
        pluginId="server-backup"
        extraActions={
          <Button size="sm" variant="primary" isDisabled={!enabled || copying} onPress={() => void copyNow()}>
            <DatabaseBackup className="h-3.5 w-3.5 me-1" /> {tx('Back Up Now')}
          </Button>
        }
      />
      <div className="space-y-6 pb-10">
        {job && (
          <Card className="nb-glow-card" role="status">
            <Card.Content className="space-y-2">
              <p className="font-medium">
                {job.state === 'running'
                  ? tx('Rebuilding: {done} of {total}', { done: job.done, total: job.total })
                  : tx('The last restore is finished')}
              </p>
              <div
                role="progressbar"
                aria-label={tx('Restore progress')}
                aria-valuenow={job.done}
                aria-valuemax={job.total}
                className="h-2 w-full overflow-hidden rounded-full bg-surface-tertiary"
              >
                <div
                  className="h-full rounded-full bg-accent transition-[width]"
                  style={{ width: `${Math.round((job.done / Math.max(1, job.total)) * 100)}%` }}
                />
              </div>
              {job.state === 'done' && (
                <p className="text-sm text-muted">
                  {tx(
                    'NightBot settings now use the new channels and roles. Messages are not part of a copy, so publish your panels again, such as Reaction Roles or the check for new members.'
                  )}
                </p>
              )}
              {job.failed.length > 0 && (
                <p dir="auto" className="text-sm text-warning">
                  {tx('Discord refused these: {names}. Check the NightBot role and its permissions, then try again.', {
                    names: job.failed.join(', '),
                  })}
                </p>
              )}
            </Card.Content>
          </Card>
        )}

        <Card className="nb-glow-card">
          <Card.Header>
            <Card.Title>{tx('Saved Copies')}</Card.Title>
            <Card.Description>
              {tx(
                'NightBot copies your server once a day and keeps the last 7 copies. A copy has the roles, channels, permissions, and settings. It does not have messages, or who had which role.'
              )}
            </Card.Description>
          </Card.Header>
          <Card.Content className="space-y-2">
            {!enabled && <p className="text-sm text-warning">{tx('Turn this plugin on to start the daily copies.')}</p>}
            {!backups ? (
              <p className="py-6 text-center text-sm text-muted">{t('common.loading')}</p>
            ) : backups.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">{tx('No copies yet.')}</p>
            ) : (
              backups.map((backup) => (
                <div
                  key={backup._id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-secondary/40 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {date(backup)}
                      <Chip size="sm" variant="soft" color={backup.kind === 'daily' ? 'default' : 'accent'}>
                        <Chip.Label>{backup.kind === 'daily' ? tx('Daily') : tx('By hand')}</Chip.Label>
                      </Chip>
                    </p>
                    <p className="text-xs text-muted">
                      {tx('{roles} roles, {channels} channels', {
                        roles: backup.roleCount,
                        channels: backup.channelCount,
                      })}
                    </p>
                  </div>
                  {isOwner && (
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        isDisabled={job?.state === 'running'}
                        onPress={() => void openRestore(backup)}
                      >
                        <RotateCcw className="h-3.5 w-3.5 me-1" /> {tx('Restore')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        isIconOnly
                        aria-label={tx('Delete the copy from {date}', { date: date(backup) })}
                        onPress={() => setDeleting(backup)}
                      >
                        <Trash2 className="h-4 w-4 text-red-400" />
                      </Button>
                    </div>
                  )}
                </div>
              ))
            )}
            {!isOwner && backups && (
              <p className="text-xs text-muted">{tx('Only the server owner can restore or delete copies.')}</p>
            )}
          </Card.Content>
        </Card>
      </div>

      <Modal.Backdrop isOpen={Boolean(restoring)} onOpenChange={(open) => !open && setRestoring(null)} isDismissable>
        <Modal.Container size="md">
          <Modal.Dialog>
            <Modal.Header>
              <Modal.Heading>{tx('Restore the Server')}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-3 text-sm">
              {!preview ? (
                <p className="text-muted">{tx('Comparing the copy with your server...')}</p>
              ) : (
                <>
                  <p className="text-muted">
                    {nothingMissing
                      ? tx('Nothing from this copy is missing in your server.')
                      : tx('This only adds what is missing. Nothing is deleted. Members do not get roles back.')}
                  </p>
                  {preview.roles.length > 0 && (
                    <p dir="auto">
                      <strong>{tx('Roles ({count})', { count: preview.roles.length })}</strong>{' '}
                      {preview.roles.join(', ')}
                    </p>
                  )}
                  {preview.channels.length > 0 && (
                    <p dir="auto">
                      <strong>{tx('Channels ({count})', { count: preview.channels.length })}</strong>{' '}
                      {preview.channels.map((c) => (c.isCategory ? `📁 ${c.name}` : `#${c.name}`)).join(', ')}
                    </p>
                  )}
                  {preview.permissions > 0 && (
                    <p>{tx('Lost permissions come back in {count} channels.', { count: preview.permissions })}</p>
                  )}
                  <SwitchField
                    label={tx('Also Put Back the Name and Safety Settings')}
                    hint={
                      preview.serverName
                        ? tx('The server was called {name}.', { name: preview.serverName })
                        : tx('Verification level, content filter, and notifications. This replaces what is set now.')
                    }
                    value={withSettings}
                    onChange={setWithSettings}
                  />
                </>
              )}
            </Modal.Body>
            <Modal.Footer className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onPress={() => setRestoring(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                isDisabled={!preview || Boolean(nothingMissing && !withSettings)}
                onPress={() => void restore()}
              >
                {tx('Add What Is Missing')}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      <ConfirmModal
        isOpen={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        title={tx('Delete This Copy?')}
        description={tx('You cannot get it back.')}
        confirmLabel={tx('Delete')}
      />
    </AppShell>
  );
}
