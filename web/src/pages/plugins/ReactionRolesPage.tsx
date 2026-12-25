import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Input, Label, Modal, toast } from '@heroui/react';
import { Edit, Plus, Send, Trash2 } from 'lucide-react';
import type { MessagePayload } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { EmojiPicker } from '../../components/common/EmojiPicker.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { SwitchField } from '../../components/common/fields.js';
import { MultiRolePicker, SingleRolePicker } from '../../components/common/RolePicker.js';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { apiFetch } from '../../lib/api.js';
import { tx, txWord } from '../../i18n/tx.js';

interface PanelDoc {
  _id?: string;
  name: string;
  creationType: 'buttons' | 'reactions' | 'dropdown' | 'custom_message';
  maxOne?: boolean;
  channelId: string;
  messageId?: string | null;
  message: MessagePayload;
  roles: Array<{ roleId: string; label?: string; emoji?: string; style?: string; mode: string }>;
  globalAllowedRoles?: string[];
  globalIgnoredRoles?: string[];
  dmOnToggle?: boolean;
}

const newPanel = (): PanelDoc => ({
  name: tx('Self Roles Panel'),
  creationType: 'buttons',
  channelId: '',
  message: {
    mode: 'components_v2',
    componentsV2: [
      {
        type: 'container',
        accentColor: '#006fee',
        items: [
          {
            type: 'text_display',
            content: tx('## Choose Your Server Roles\nClick a button below to toggle your roles.'),
          },
        ],
      },
    ],
  },
  roles: [],
});

export function ReactionRolesPage() {
  const { guildId } = useParams();
  const [panels, setPanels] = useState<PanelDoc[]>([]);
  const [editing, setEditing] = useState<PanelDoc | null>(null);

  const load = async () => {
    if (!guildId) return;
    const res = await apiFetch<{ items: PanelDoc[] }>(`/api/v1/guilds/${guildId}/reaction-roles`);
    setPanels(res.items);
  };

  useEffect(() => {
    void load();
  }, [guildId]);

  const savePanel = async () => {
    if (!guildId || !editing) return;
    if (editing._id) {
      await apiFetch(`/api/v1/guilds/${guildId}/reaction-roles/${editing._id}`, {
        method: 'PUT',
        body: JSON.stringify(editing),
      });
    } else {
      await apiFetch(`/api/v1/guilds/${guildId}/reaction-roles`, {
        method: 'POST',
        body: JSON.stringify(editing),
      });
    }
    toast.success(tx('Saved Reaction Roles panel'));
    setEditing(null);
    await load();
  };

  const publish = async (id: string) => {
    if (!guildId) return;
    await apiFetch(`/api/v1/guilds/${guildId}/reaction-roles/${id}/publish`, { method: 'POST' });
    toast.success(tx('Published Reaction Roles panel to Discord!'));
    await load();
  };

  return (
    <AppShell showSidebar>
      <PluginHeader
        pluginId="reaction-roles"
        extraActions={
          <Button size="sm" variant="primary" onPress={() => setEditing(newPanel())}>
            <Plus className="h-3.5 w-3.5 me-1" /> {tx('New Panel')}
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {panels.map((p) => (
          <Card key={p._id} className="nb-glow-card flex flex-col justify-between">
            <Card.Header className="pb-2">
              <Card.Title className="text-base">{p.name}</Card.Title>
              <Card.Description className="text-xs capitalize">
                {tx('Type: {creationType} • {count} roles', {
                  creationType: txWord(p.creationType),
                  count: p.roles.length,
                })}
              </Card.Description>
            </Card.Header>
            <Card.Footer className="flex flex-wrap justify-end gap-1.5">
              <Button size="sm" variant="primary" onPress={() => p._id && void publish(p._id)}>
                <Send className="h-3.5 w-3.5 me-1" /> {tx('Publish')}
              </Button>
              <Button size="sm" variant="outline" onPress={() => setEditing(JSON.parse(JSON.stringify(p)))}>
                <Edit className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                onPress={async () => {
                  if (!guildId || !p._id) return;
                  await apiFetch(`/api/v1/guilds/${guildId}/reaction-roles/${p._id}`, { method: 'DELETE' });
                  await load();
                }}
              >
                <Trash2 className="h-3.5 w-3.5 text-red-400" />
              </Button>
            </Card.Footer>
          </Card>
        ))}
      </div>

      <Modal.Backdrop isOpen={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)} isDismissable>
        <Modal.Container size="lg" className="max-w-5xl">
          <Modal.Dialog>
            <Modal.Header>
              <Modal.Heading>{tx('Reaction Roles Panel')}</Modal.Heading>
            </Modal.Header>
            {editing && (
              <Modal.Body className="space-y-4 max-h-[75vh] overflow-y-auto">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <Label>{tx('Panel Name')}</Label>
                    <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                  </div>
                  <div>
                    <Label>{tx('Mode')}</Label>
                    <select
                      value={editing.creationType}
                      onChange={(e) =>
                        setEditing({ ...editing, creationType: e.target.value as PanelDoc['creationType'] })
                      }
                      className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                    >
                      <option value="buttons">{tx('Buttons')}</option>
                      <option value="reactions">{tx('Message Reactions')}</option>
                      <option value="dropdown">{tx('Dropdown Menu')}</option>
                      <option value="custom_message">{tx('Components V2 Message')}</option>
                    </select>
                  </div>
                  <div>
                    <Label>{tx('Target Channel')}</Label>
                    <SingleChannelPicker
                      value={editing.channelId}
                      onChange={(c) => setEditing({ ...editing, channelId: c ?? '' })}
                    />
                  </div>
                </div>

                <div className="space-y-2 rounded-xl border border-border bg-surface-secondary/40 p-3">
                  <div className="flex justify-between items-center">
                    <Label>{tx('Assigned Roles ({count})', { count: editing.roles.length })}</Label>
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() =>
                        setEditing({
                          ...editing,
                          roles: [...editing.roles, { roleId: '', emoji: '⭐', mode: 'toggle' }],
                        })
                      }
                    >
                      {tx('+ Add Role Mapping')}
                    </Button>
                  </div>
                  {editing.roles.map((r, idx) => (
                    <div key={idx} className="grid gap-2 sm:grid-cols-4 items-center">
                      <SingleRolePicker
                        value={r.roleId}
                        onChange={(roleId) => {
                          const copy = [...editing.roles];
                          copy[idx] = { ...r, roleId: roleId ?? '' };
                          setEditing({ ...editing, roles: copy });
                        }}
                      />
                      <EmojiPicker
                        value={r.emoji}
                        onSelect={(emoji) => {
                          const copy = [...editing.roles];
                          copy[idx] = { ...r, emoji };
                          setEditing({ ...editing, roles: copy });
                        }}
                      />
                      <select
                        value={r.mode}
                        onChange={(e) => {
                          const copy = [...editing.roles];
                          copy[idx] = { ...r, mode: e.target.value };
                          setEditing({ ...editing, roles: copy });
                        }}
                        className="rounded-xl border border-field-border bg-field-background px-2 py-2 text-xs"
                      >
                        <option value="toggle">{tx('Toggle')}</option>
                        <option value="add_only">{tx('Add Only')}</option>
                        <option value="remove_only">{tx('Remove Only')}</option>
                        <option value="permanent">{tx('Permanent')}</option>
                      </select>
                      <Button
                        size="sm"
                        variant="ghost"
                        onPress={() => setEditing({ ...editing, roles: editing.roles.filter((_, i) => i !== idx) })}
                      >
                        {tx('Remove')}
                      </Button>
                      {(editing.creationType === 'buttons' || editing.creationType === 'dropdown') && (
                        <>
                          <Input
                            className="sm:col-span-2"
                            maxLength={80}
                            aria-label={tx('Button text')}
                            placeholder={tx('Button text (default: role name)')}
                            value={r.label ?? ''}
                            onChange={(e) => {
                              const copy = [...editing.roles];
                              copy[idx] = { ...r, label: e.target.value };
                              setEditing({ ...editing, roles: copy });
                            }}
                          />
                          {editing.creationType === 'buttons' && (
                            <select
                              aria-label={tx('Button color')}
                              value={r.style ?? 'grey'}
                              onChange={(e) => {
                                const copy = [...editing.roles];
                                copy[idx] = { ...r, style: e.target.value };
                                setEditing({ ...editing, roles: copy });
                              }}
                              className="rounded-xl border border-field-border bg-field-background px-2 py-2 text-xs"
                            >
                              <option value="grey">{tx('Grey')}</option>
                              <option value="blurple">{tx('Blue')}</option>
                              <option value="green">{tx('Green')}</option>
                              <option value="red">{tx('Red')}</option>
                            </select>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>{tx('Only These Roles Can Use It')}</Label>
                    <MultiRolePicker
                      values={editing.globalAllowedRoles ?? []}
                      onChange={(globalAllowedRoles) => setEditing({ ...editing, globalAllowedRoles })}
                    />
                  </div>
                  <div>
                    <Label>{tx('These Roles Cannot Use It')}</Label>
                    <MultiRolePicker
                      values={editing.globalIgnoredRoles ?? []}
                      onChange={(globalIgnoredRoles) => setEditing({ ...editing, globalIgnoredRoles })}
                    />
                  </div>
                  {editing.creationType === 'dropdown' && (
                    <SwitchField
                      label={tx('Only One Role at a Time')}
                      value={Boolean(editing.maxOne)}
                      onChange={(maxOne) => setEditing({ ...editing, maxOne })}
                    />
                  )}
                  <SwitchField
                    label={tx('DM Members When Their Role Changes')}
                    value={Boolean(editing.dmOnToggle)}
                    onChange={(dmOnToggle) => setEditing({ ...editing, dmOnToggle })}
                  />
                </div>

                <UnifiedMessageEditor
                  value={editing.message}
                  onChange={(message) => setEditing({ ...editing, message })}
                />
              </Modal.Body>
            )}
            <Modal.Footer className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onPress={() => setEditing(null)}>
                {tx('Cancel')}
              </Button>
              <Button variant="primary" size="sm" onPress={() => void savePanel()}>
                {tx('Save Panel')}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </AppShell>
  );
}
