import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Chip, Input, Label, Modal, Switch, TextArea, toast } from '@heroui/react';
import { Download, Edit, Plus, Trash2, Upload } from 'lucide-react';
import type { MessagePayload } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { MultiChannelPicker, SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { apiFetch } from '../../lib/api.js';
import { tx } from '../../i18n/tx.js';

interface CustomCmdDoc {
  _id?: string;
  name: string;
  description: string;
  enabled: boolean;
  response: MessagePayload;
  responseChannelId?: string | null;
  deleteAfterSec?: number | null;
  requiredArgs: number;
  trigger?: 'typed' | 'slash' | 'both';
  allowMentions: boolean;
  deleteTrigger: boolean;
  suppressCommandOutput: boolean;
  permissions: {
    requiredRoles: string[];
    ignoredRoles: string[];
    requiredChannels: string[];
    ignoredChannels: string[];
  };
  cooldown: {
    seconds: number;
    type: 'user' | 'global';
    message?: string;
  };
}

const newCommand = (): CustomCmdDoc => ({
  name: '',
  description: '',
  enabled: true,
  response: { mode: 'text', content: tx('Hello {user}!'), allowMentions: false },
  responseChannelId: null,
  deleteAfterSec: null,
  requiredArgs: 0,
  trigger: 'typed',
  allowMentions: false,
  deleteTrigger: false,
  suppressCommandOutput: false,
  permissions: { requiredRoles: [], ignoredRoles: [], requiredChannels: [], ignoredChannels: [] },
  cooldown: { seconds: 0, type: 'user', message: '' },
});

export function CustomCommandsPage() {
  const { guildId } = useParams();
  const [commands, setCommands] = useState<CustomCmdDoc[]>([]);
  const [editing, setEditing] = useState<CustomCmdDoc | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importCode, setImportCode] = useState('');

  const load = async () => {
    if (!guildId) return;
    const res = await apiFetch<{ commands: CustomCmdDoc[] }>(`/api/v1/guilds/${guildId}/custom-commands`);
    setCommands(res.commands);
  };

  useEffect(() => {
    void load();
  }, [guildId]);

  const saveCmd = async () => {
    if (!guildId || !editing) return;
    if (editing._id) {
      await apiFetch(`/api/v1/guilds/${guildId}/custom-commands/${editing._id}`, {
        method: 'PUT',
        body: JSON.stringify(editing),
      });
    } else {
      await apiFetch(`/api/v1/guilds/${guildId}/custom-commands`, {
        method: 'POST',
        body: JSON.stringify(editing),
      });
    }
    toast.success(tx('Saved custom command "{name}"', { name: editing.name }));
    setEditing(null);
    await load();
  };

  const removeCmd = async (id: string) => {
    if (!guildId) return;
    await apiFetch(`/api/v1/guilds/${guildId}/custom-commands/${id}`, { method: 'DELETE' });
    toast.success(tx('Deleted custom command'));
    await load();
  };

  const exportCmd = async (id: string) => {
    if (!guildId) return;
    const res = await apiFetch<{ code: string }>(`/api/v1/guilds/${guildId}/custom-commands/${id}/export`, {
      method: 'POST',
    });
    await navigator.clipboard.writeText(res.code).catch(() => null);
    toast.success(tx('Share code copied: {code}', { code: res.code }));
  };

  const doImport = async () => {
    if (!guildId || !importCode.trim()) return;
    const res = await apiFetch<{ template: Partial<CustomCmdDoc> }>(
      `/api/v1/guilds/${guildId}/custom-commands/import`,
      {
        method: 'POST',
        body: JSON.stringify({ code: importCode.trim() }),
      }
    );
    setImportOpen(false);
    setImportCode('');
    setEditing({ ...newCommand(), ...res.template, _id: undefined });
  };

  return (
    <AppShell showSidebar>
      <PluginHeader
        pluginId="custom-commands"
        extraActions={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onPress={() => setImportOpen(true)}>
              <Upload className="h-3.5 w-3.5 me-1" /> {tx('Import Code')}
            </Button>
            <Button size="sm" variant="primary" onPress={() => setEditing(newCommand())}>
              <Plus className="h-3.5 w-3.5 me-1" /> {tx('New Command')}
            </Button>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {commands.map((cmd) => (
          <Card key={cmd._id} className="nb-glow-card flex flex-col justify-between">
            <Card.Header className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-accent">{cmd.name}</span>
                <Chip size="sm" color={cmd.enabled ? 'success' : 'default'} variant="soft">
                  <Chip.Label>{cmd.enabled ? tx('Active') : tx('Disabled')}</Chip.Label>
                </Chip>
              </div>
              <p className="text-xs text-muted">{cmd.description || tx('Custom server command')}</p>
            </Card.Header>
            <Card.Footer className="flex justify-end gap-1.5 pt-2">
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                aria-label={tx('Export Code')}
                onPress={() => cmd._id && void exportCmd(cmd._id)}
              >
                <Download className="h-3.5 w-3.5" />
              </Button>
              <Button size="sm" variant="outline" onPress={() => setEditing(JSON.parse(JSON.stringify(cmd)))}>
                <Edit className="h-3.5 w-3.5 me-1" /> {tx('Edit')}
              </Button>
              <Button size="sm" variant="ghost" isIconOnly onPress={() => cmd._id && void removeCmd(cmd._id)}>
                <Trash2 className="h-3.5 w-3.5 text-red-400" />
              </Button>
            </Card.Footer>
          </Card>
        ))}
      </div>

      {/* Editor Modal */}
      <Modal.Backdrop isOpen={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)} isDismissable>
        <Modal.Container size="lg" className="max-w-5xl">
          <Modal.Dialog>
            <Modal.Header>
              <Modal.Heading>
                {editing?._id ? tx('Edit Command: {name}', { name: editing.name }) : tx('Create Custom Command')}
              </Modal.Heading>
            </Modal.Header>
            {editing && (
              <Modal.Body className="space-y-4 max-h-[75vh] overflow-y-auto">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>{tx('Command Trigger Name')}</Label>
                    <Input
                      value={editing.name}
                      placeholder="rules"
                      onChange={(e) =>
                        setEditing({ ...editing, name: e.target.value.toLowerCase().replace(/\s+/g, '') })
                      }
                    />
                  </div>
                  <div>
                    <Label>{tx('Description')}</Label>
                    <Input
                      value={editing.description}
                      onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>{tx('How to Run It')}</Label>
                    <select
                      value={editing.trigger ?? 'typed'}
                      onChange={(e) => setEditing({ ...editing, trigger: e.target.value as CustomCmdDoc['trigger'] })}
                      className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                    >
                      <option value="typed">{tx('Typed Command')}</option>
                      <option value="slash">{tx('Slash Command')}</option>
                      <option value="both">{tx('Both')}</option>
                    </select>
                    <p className="mt-1 text-xs text-muted">
                      {tx('Up to 50 slash commands. A new one can take a minute to show in Discord.')}
                    </p>
                  </div>
                  <div>
                    <Label>{tx('Cooldown (Seconds)')}</Label>
                    <Input
                      type="number"
                      min={0}
                      value={String(editing.cooldown.seconds)}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          cooldown: { ...editing.cooldown, seconds: Number(e.target.value) || 0 },
                        })
                      }
                    />
                  </div>
                  <div>
                    <Label>{tx('Cooldown Scope')}</Label>
                    <select
                      value={editing.cooldown.type}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          cooldown: { ...editing.cooldown, type: e.target.value as 'user' | 'global' },
                        })
                      }
                      className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                    >
                      <option value="user">{tx('Per User')}</option>
                      <option value="global">{tx('Per Server')}</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-4">
                  <Switch isSelected={editing.enabled} onChange={(enabled) => setEditing({ ...editing, enabled })}>
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Enabled')}
                    </Switch.Content>
                  </Switch>
                  <Switch
                    isSelected={editing.deleteTrigger}
                    onChange={(deleteTrigger) => setEditing({ ...editing, deleteTrigger })}
                  >
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Delete Trigger Message')}
                    </Switch.Content>
                  </Switch>
                  <Switch
                    isSelected={editing.suppressCommandOutput}
                    onChange={(suppressCommandOutput) => setEditing({ ...editing, suppressCommandOutput })}
                  >
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Silent Execution ({c!...} only)')}
                    </Switch.Content>
                  </Switch>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>{tx('Response Channel Override')}</Label>
                    <SingleChannelPicker
                      value={editing.responseChannelId}
                      onChange={(v) => setEditing({ ...editing, responseChannelId: v ?? null })}
                    />
                  </div>
                  <div>
                    <Label>{tx('Required Roles (Never bypassed)')}</Label>
                    <MultiRolePicker
                      values={editing.permissions.requiredRoles}
                      onChange={(requiredRoles) =>
                        setEditing({ ...editing, permissions: { ...editing.permissions, requiredRoles } })
                      }
                    />
                  </div>
                  <div>
                    <Label>{tx('Ignored Roles')}</Label>
                    <MultiRolePicker
                      values={editing.permissions.ignoredRoles}
                      onChange={(ignoredRoles) =>
                        setEditing({ ...editing, permissions: { ...editing.permissions, ignoredRoles } })
                      }
                    />
                  </div>
                  <div>
                    <Label>{tx('Required Channels')}</Label>
                    <MultiChannelPicker
                      values={editing.permissions.requiredChannels}
                      onChange={(requiredChannels) =>
                        setEditing({ ...editing, permissions: { ...editing.permissions, requiredChannels } })
                      }
                    />
                  </div>
                </div>

                <UnifiedMessageEditor
                  value={editing.response}
                  onChange={(response) => setEditing({ ...editing, response })}
                />
              </Modal.Body>
            )}
            <Modal.Footer className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onPress={() => setEditing(null)}>
                {tx('Cancel')}
              </Button>
              <Button variant="primary" size="sm" onPress={() => void saveCmd()}>
                {tx('Save Command')}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      {/* Import Modal */}
      <Modal.Backdrop isOpen={importOpen} onOpenChange={setImportOpen} isDismissable>
        <Modal.Container size="sm">
          <Modal.Dialog>
            <Modal.Header>
              <Modal.Heading>{tx('Import Shared Command')}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-2">
              <Label>{tx('NightBot Share Code')}</Label>
              <TextArea
                rows={2}
                value={importCode}
                onChange={(e) => setImportCode(e.target.value)}
                placeholder="nb_a1b2c3d4e5"
              />
            </Modal.Body>
            <Modal.Footer className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onPress={() => setImportOpen(false)}>
                {tx('Cancel')}
              </Button>
              <Button variant="primary" size="sm" onPress={() => void doImport()}>
                {tx('Load Template')}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </AppShell>
  );
}
