import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Chip, Input, Label, Modal, Switch, toast } from '@heroui/react';
import { SlidersHorizontal, Terminal } from 'lucide-react';
import { ARABIC_COMMAND_NAMES, type CommandMeta, type CommandOverrideConfig } from '@nightbot/shared';
import { AppShell } from '../components/layout/AppShell.js';
import { MultiChannelPicker } from '../components/common/ChannelPicker.js';
import { MultiRolePicker } from '../components/common/RolePicker.js';
import { TagInput } from '../components/common/TagInput.js';
import { apiFetch } from '../lib/api.js';
import { useTranslation } from 'react-i18next';
import { tx, txListed, txWord } from '../i18n/tx.js';

interface CommandEntry {
  meta: CommandMeta;
  override: CommandOverrideConfig;
}

export function CommandsPage() {
  const { guildId } = useParams();
  const { t, i18n } = useTranslation();

  const [commands, setCommands] = useState<CommandEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [cat, setCat] = useState<string>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<CommandEntry | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkEnabled, setBulkEnabled] = useState<boolean>(true);
  const [bulkReqRoles, setBulkReqRoles] = useState<string[]>([]);

  const load = async () => {
    if (!guildId) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ commands: CommandEntry[] }>(`/api/v1/guilds/${guildId}/commands`);
      setCommands(res.commands);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [guildId]);

  const counts = useMemo(() => {
    const map: Record<string, number> = {
      all: commands.length,
      information: 0,
      moderation: 0,
      admin: 0,
      roblox: 0,
      utility: 0,
    };
    for (const c of commands) map[c.meta.category] = (map[c.meta.category] ?? 0) + 1;
    return map;
  }, [commands]);

  const filtered = useMemo(() => {
    const clean = q.trim().toLowerCase();
    return commands.filter((c) => {
      if (cat !== 'all' && c.meta.category !== cat) return false;
      if (!clean) return true;
      return (
        c.meta.name.toLowerCase().includes(clean) ||
        c.meta.description.toLowerCase().includes(clean) ||
        c.override.aliases.some((a) => a.toLowerCase().includes(clean))
      );
    });
  }, [commands, cat, q]);

  const saveCommand = async () => {
    if (!guildId || !editing) return;
    await apiFetch(`/api/v1/guilds/${guildId}/commands/${editing.meta.name}`, {
      method: 'PUT',
      body: JSON.stringify(editing.override),
    });
    toast.success(tx('Saved /{name}', { name: editing.meta.name }));
    setEditing(null);
    await load();
  };

  const toggleQuick = async (entry: CommandEntry, enabled: boolean) => {
    if (!guildId) return;
    await apiFetch(`/api/v1/guilds/${guildId}/commands/${entry.meta.name}`, {
      method: 'PUT',
      body: JSON.stringify({ ...entry.override, enabled }),
    });
    await load();
  };

  const applyBulk = async () => {
    if (!guildId || selected.size === 0) return;
    await apiFetch(`/api/v1/guilds/${guildId}/commands/bulk`, {
      method: 'POST',
      body: JSON.stringify({
        commandNames: [...selected],
        enabled: bulkEnabled,
        requiredRoles: bulkReqRoles.length > 0 ? bulkReqRoles : undefined,
      }),
    });
    toast.success(tx('Updated {count} commands', { count: selected.size }));
    setBulkOpen(false);
    setSelected(new Set());
    await load();
  };

  return (
    <AppShell showSidebar>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/20 text-accent">
              <Terminal className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-2xl font-bold">
                {t('nav.commands')} ({commands.length})
              </h1>
              <p className="text-sm text-muted">
                {tx('Configure per-command permissions, aliases (max 10), ignored channels, or bulk-edit commands.')}
              </p>
            </div>
          </div>

          {selected.size > 0 && (
            <Button variant="primary" size="sm" onPress={() => setBulkOpen(true)}>
              {tx('Bulk Edit ({count})', { count: selected.size })}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', tx('All ({all})', { all: counts.all })],
                ['information', tx('Info ({information})', { information: counts.information })],
                ['moderation', tx('Mod ({moderation})', { moderation: counts.moderation })],
                ['admin', tx('Admin ({admin})', { admin: counts.admin })],
                ['roblox', tx('Roblox ({roblox})', { roblox: counts.roblox })],
                ['utility', tx('Utility ({utility})', { utility: counts.utility })],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCat(key)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  cat === key
                    ? 'bg-accent text-white'
                    : 'border border-border bg-surface text-muted hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <Input
            className="max-w-xs"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('common.search')}
          />
        </div>

        {loading ? (
          <p className="py-10 text-center text-sm text-muted">{t('common.loading')}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((entry) => {
              const checked = selected.has(entry.meta.name);
              return (
                <Card key={entry.meta.name} className="nb-glow-card flex flex-col justify-between">
                  <Card.Header className="flex flex-row items-start justify-between gap-2 pb-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        aria-label={tx('Select {name}', { name: entry.meta.name })}
                        checked={checked}
                        onChange={(e) => {
                          const next = new Set(selected);
                          if (e.target.checked) next.add(entry.meta.name);
                          else next.delete(entry.meta.name);
                          setSelected(next);
                        }}
                        className="mt-1"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-bold text-accent">/{entry.meta.name}</span>
                          {!entry.meta.canDisable && (
                            <Chip size="sm" variant="soft" color="accent">
                              <Chip.Label>{tx('Core')}</Chip.Label>
                            </Chip>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-muted line-clamp-2">{txListed(entry.meta.description)}</p>
                        {i18n.language === 'ar' && ARABIC_COMMAND_NAMES[entry.meta.name] && (
                          <p className="mt-1 text-xs text-accent">
                            {tx('Also typed as: {names}', { names: ARABIC_COMMAND_NAMES[entry.meta.name]!.join('، ') })}
                          </p>
                        )}
                      </div>
                    </div>
                    {entry.meta.canDisable && (
                      <Switch
                        aria-label={`/${entry.meta.name}`}
                        isSelected={entry.override.enabled}
                        onChange={(v) => void toggleQuick(entry, v)}
                      >
                        <Switch.Content>
                          <Switch.Control>
                            <Switch.Thumb />
                          </Switch.Control>
                        </Switch.Content>
                      </Switch>
                    )}
                  </Card.Header>

                  <Card.Footer className="flex items-center justify-between pt-2">
                    <Chip size="sm" variant="soft" color="default">
                      <Chip.Label className="capitalize">{txWord(entry.meta.category)}</Chip.Label>
                    </Chip>
                    <Button
                      variant="outline"
                      size="sm"
                      onPress={() => setEditing(JSON.parse(JSON.stringify(entry)) as CommandEntry)}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 me-1" />
                      {tx('Permissions')}
                    </Button>
                  </Card.Footer>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit Command Modal */}
      <Modal.Backdrop isOpen={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)} isDismissable>
        <Modal.Container size="lg">
          <Modal.Dialog>
            <Modal.Header>
              <Modal.Heading>{tx('Command Settings: /{name}', { name: editing?.meta.name })}</Modal.Heading>
            </Modal.Header>
            {editing && (
              <Modal.Body className="space-y-4 max-h-[70vh] overflow-y-auto">
                {editing.meta.canDisable && (
                  <Switch
                    isSelected={editing.override.enabled}
                    onChange={(enabled) => setEditing({ ...editing, override: { ...editing.override, enabled } })}
                  >
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Command Enabled')}
                    </Switch.Content>
                  </Switch>
                )}

                <div className="space-y-1.5">
                  <Label>{tx('Custom Aliases (max 10)')}</Label>
                  <TagInput
                    maxItems={10}
                    values={editing.override.aliases}
                    onChange={(aliases) => setEditing({ ...editing, override: { ...editing.override, aliases } })}
                    placeholder={tx('Type alias & press Enter')}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>{tx('Required Roles')}</Label>
                    <MultiRolePicker
                      values={editing.override.requiredRoles}
                      onChange={(requiredRoles) =>
                        setEditing({ ...editing, override: { ...editing.override, requiredRoles } })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{tx('Ignored Roles')}</Label>
                    <MultiRolePicker
                      values={editing.override.ignoredRoles}
                      onChange={(ignoredRoles) =>
                        setEditing({ ...editing, override: { ...editing.override, ignoredRoles } })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{tx('Required Channels')}</Label>
                    <MultiChannelPicker
                      values={editing.override.requiredChannels}
                      onChange={(requiredChannels) =>
                        setEditing({ ...editing, override: { ...editing.override, requiredChannels } })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{tx('Ignored Channels')}</Label>
                    <MultiChannelPicker
                      values={editing.override.ignoredChannels}
                      onChange={(ignoredChannels) =>
                        setEditing({ ...editing, override: { ...editing.override, ignoredChannels } })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>{tx('No-Permission Message (Optional)')}</Label>
                  <Input
                    value={editing.override.noPermissionMessage ?? ''}
                    onChange={(e) =>
                      setEditing({ ...editing, override: { ...editing.override, noPermissionMessage: e.target.value } })
                    }
                  />
                </div>
              </Modal.Body>
            )}
            <Modal.Footer className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onPress={() => setEditing(null)}>
                {t('common.cancel')}
              </Button>
              <Button variant="primary" size="sm" onPress={() => void saveCommand()}>
                {t('common.save')}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      {/* Bulk Edit Modal */}
      <Modal.Backdrop isOpen={bulkOpen} onOpenChange={setBulkOpen} isDismissable>
        <Modal.Container size="md">
          <Modal.Dialog>
            <Modal.Header>
              <Modal.Heading>{tx('Bulk Edit {count} Commands', { count: selected.size })}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4">
              <Switch isSelected={bulkEnabled} onChange={setBulkEnabled}>
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  {tx('Set Enabled State')}
                </Switch.Content>
              </Switch>
              <div className="space-y-1.5">
                <Label>{tx('Set Required Roles (Optional)')}</Label>
                <MultiRolePicker values={bulkReqRoles} onChange={setBulkReqRoles} />
              </div>
            </Modal.Body>
            <Modal.Footer className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onPress={() => setBulkOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button variant="primary" size="sm" onPress={() => void applyBulk()}>
                {t('common.save')}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </AppShell>
  );
}
