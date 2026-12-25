import React, { useEffect, useState } from 'react';
import { Button, Card, Chip, Input, toast } from '@heroui/react';
import { Plus } from 'lucide-react';
import {
  DISCORD_LIMITS,
  RBAC_ACTIONS,
  type DashboardPageKey,
  type DashboardPermissionsConfig,
  type RbacAction,
  type RbacEntry,
} from '@nightbot/shared';
import { tx, txWord } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { useAuth } from '../../lib/authContext.js';
import { SingleRolePicker } from './RolePicker.js';

type PagePerms = Partial<Record<RbacAction, boolean>>;

/** Only NightNews has something to send. */
const actionsOf = (pageKey: DashboardPageKey) => RBAC_ACTIONS.filter((a) => a !== 'send' || pageKey === 'nightnews');

export function ActionBoxes({
  pageKey,
  value,
  onChange,
}: {
  pageKey: DashboardPageKey;
  value: PagePerms;
  onChange: (next: PagePerms) => void;
}) {
  return actionsOf(pageKey).map((action) => (
    <label key={action} className="inline-flex cursor-pointer items-center gap-1">
      <input
        type="checkbox"
        checked={Boolean(value[action])}
        onChange={(e) => onChange({ ...value, [action]: e.target.checked })}
      />
      <span>{txWord(action)}</span>
    </label>
  ));
}

/** Adds a rule that can see one page, unless there is already one for this role or person. */
export function withRule(
  config: DashboardPermissionsConfig,
  targetType: RbacEntry['targetType'],
  targetId: string,
  page: DashboardPageKey
): DashboardPermissionsConfig {
  const known = config.entries.find((e) => e.targetType === targetType && e.targetId === targetId);
  if (known) {
    const entries = config.entries.map((e) =>
      e === known ? { ...e, pages: { ...e.pages, [page]: { ...e.pages[page], view: true } } } : e
    );
    return { ...config, entries };
  }
  if (config.entries.length >= DISCORD_LIMITS.DASHBOARD_MAX_RBAC_ENTRIES) return config;
  const entry: RbacEntry = {
    id: `rb_${Date.now()}`,
    targetType,
    targetId,
    pages: { overview: { view: true }, [page]: { view: true } },
  };
  return { ...config, entries: [...config.entries, entry] };
}

export function AddRule({ onAdd }: { onAdd: (targetType: RbacEntry['targetType'], targetId: string) => void }) {
  const [userId, setUserId] = useState('');
  const isId = /^\d{17,21}$/.test(userId.trim());
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-64">
        <SingleRolePicker
          value={undefined}
          onChange={(roleId) => roleId && onAdd('role', roleId)}
          placeholder={tx('+ Add role RBAC entry...')}
        />
      </div>
      <Input
        className="w-52"
        inputMode="numeric"
        aria-label={tx('Member ID')}
        placeholder={tx('Member ID')}
        value={userId}
        onChange={(e) => setUserId(e.target.value)}
      />
      <Button
        size="sm"
        variant="secondary"
        isDisabled={!isId}
        onPress={() => {
          onAdd('user', userId.trim());
          setUserId('');
        }}
      >
        <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Person')}
      </Button>
    </div>
  );
}

/** Who may do what on one page. Saved on its own, because only administrators can change it. */
export function PagePermissionsCard({ guildId, pageKey }: { guildId: string; pageKey: DashboardPageKey }) {
  const { guildSummary } = useAuth();
  const [config, setConfig] = useState<DashboardPermissionsConfig | null>(null);
  const [saved, setSaved] = useState<DashboardPermissionsConfig | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<{ dashboardPermissions: DashboardPermissionsConfig }>(`/api/v1/guilds/${guildId}/settings`)
      .then((res) => {
        setConfig(res.dashboardPermissions);
        setSaved(res.dashboardPermissions);
      })
      .catch(() => null); // apiFetch already showed the reason
  }, [guildId]);

  const save = async () => {
    setSaving(true);
    await apiFetch<{ dashboardPermissions: DashboardPermissionsConfig }>(
      `/api/v1/guilds/${guildId}/settings/permissions`,
      { method: 'PUT', body: JSON.stringify(config) }
    )
      .then((res) => {
        setConfig(res.dashboardPermissions);
        setSaved(res.dashboardPermissions);
        toast.success(tx('Permissions saved'));
      })
      .catch(() => null);
    setSaving(false);
  };

  if (!config) return null;
  const nameOf = (entry: RbacEntry) =>
    entry.targetType === 'role'
      ? (guildSummary?.roles.find((r) => r.id === entry.targetId)?.name ?? entry.targetId)
      : entry.targetId;
  const rules = config.entries.filter((e) => Object.values(e.pages[pageKey] ?? {}).some(Boolean));

  return (
    <Card className="nb-glow-card">
      <Card.Header>
        <Card.Title>{tx('Who Can Do What')}</Card.Title>
        <Card.Description>
          {tx('The owner, administrators and Manager Roles can do everything. Only administrators can change this.')}
        </Card.Description>
      </Card.Header>
      <Card.Content className="space-y-3">
        <AddRule onAdd={(targetType, targetId) => setConfig(withRule(config, targetType, targetId, pageKey))} />
        {rules.map((entry) => (
          <div
            key={entry.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-secondary/40 p-3"
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <Chip size="sm" color="accent" variant="soft">
                <Chip.Label>{txWord(entry.targetType)}</Chip.Label>
              </Chip>
              <bdi>{nameOf(entry)}</bdi>
            </span>
            <span className="flex flex-wrap gap-3 text-sm">
              <ActionBoxes
                pageKey={pageKey}
                value={entry.pages[pageKey] ?? {}}
                onChange={(perms) =>
                  setConfig({
                    ...config,
                    entries: config.entries.map((e) =>
                      e.id === entry.id ? { ...e, pages: { ...e.pages, [pageKey]: perms } } : e
                    ),
                  })
                }
              />
            </span>
          </div>
        ))}
        <Button
          size="sm"
          variant="primary"
          isDisabled={saving || JSON.stringify(config) === JSON.stringify(saved)}
          onPress={() => void save()}
        >
          {tx('Save Permissions')}
        </Button>
      </Card.Content>
    </Card>
  );
}
