import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Chip, Input, Label, Modal, Switch, toast } from '@heroui/react';
import { Edit, Plus, Trash2 } from 'lucide-react';
import { AUTO_REPLY_TRIGGERS, type MessagePayload } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { EmojiPicker } from '../../components/common/EmojiPicker.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { apiFetch } from '../../lib/api.js';
import { tx, txListed, txWord } from '../../i18n/tx.js';

interface AutoReplyDoc {
  _id?: string;
  name: string;
  enabled: boolean;
  triggers: Array<{ type: string; value: string; wildcard: boolean }>;
  responseType: 'message' | 'reaction';
  reactions: string[];
  message?: MessagePayload;
  useReply: boolean;
  deleteTrigger: boolean;
  allowMentions: boolean;
}

const newAutoReply = (): AutoReplyDoc => ({
  name: '',
  enabled: true,
  triggers: [{ type: 'text', value: 'hello', wildcard: true }],
  responseType: 'message',
  reactions: [],
  message: { mode: 'text', content: tx('Hi {user}!') },
  useReply: true,
  deleteTrigger: false,
  allowMentions: false,
});

const placeholderFor = (type: string) => AUTO_REPLY_TRIGGERS.find((t) => t.type === type)?.placeholder ?? null;

export function AutoReplyPage() {
  const { guildId } = useParams();
  const [items, setItems] = useState<AutoReplyDoc[]>([]);
  const [editing, setEditing] = useState<AutoReplyDoc | null>(null);

  const load = async () => {
    if (!guildId) return;
    const res = await apiFetch<{ items: AutoReplyDoc[] }>(`/api/v1/guilds/${guildId}/auto-replies`);
    setItems(res.items);
  };

  useEffect(() => {
    void load();
  }, [guildId]);

  const saveRule = async () => {
    if (!guildId || !editing) return;
    if (editing._id) {
      await apiFetch(`/api/v1/guilds/${guildId}/auto-replies/${editing._id}`, {
        method: 'PUT',
        body: JSON.stringify(editing),
      });
    } else {
      await apiFetch(`/api/v1/guilds/${guildId}/auto-replies`, {
        method: 'POST',
        body: JSON.stringify(editing),
      });
    }
    toast.success(tx('Saved Auto Reply rule'));
    setEditing(null);
    await load();
  };

  return (
    <AppShell showSidebar>
      <PluginHeader
        pluginId="auto-reply"
        extraActions={
          <Button size="sm" variant="primary" onPress={() => setEditing(newAutoReply())}>
            <Plus className="h-3.5 w-3.5 me-1" /> {tx('New Auto Reply')}
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <Card key={item._id} className="nb-glow-card flex flex-col justify-between">
            <Card.Header className="pb-2">
              <div className="flex items-center justify-between">
                <Card.Title className="text-base">{item.name}</Card.Title>
                <Chip size="sm" color={item.enabled ? 'success' : 'default'} variant="soft">
                  <Chip.Label>{tx('{count} trigger(s)', { count: item.triggers.length })}</Chip.Label>
                </Chip>
              </div>
              <Card.Description className="text-xs capitalize">
                {tx('Response: {responseType}', { responseType: txWord(item.responseType) })}
              </Card.Description>
            </Card.Header>
            <Card.Footer className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onPress={() => setEditing(JSON.parse(JSON.stringify(item)))}>
                <Edit className="h-3.5 w-3.5 me-1" /> {tx('Edit')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                onPress={async () => {
                  if (!guildId || !item._id) return;
                  await apiFetch(`/api/v1/guilds/${guildId}/auto-replies/${item._id}`, { method: 'DELETE' });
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
              <Modal.Heading>{tx('Auto Reply Rule')}</Modal.Heading>
            </Modal.Header>
            {editing && (
              <Modal.Body className="space-y-4 max-h-[75vh] overflow-y-auto">
                <div className="grid gap-3 sm:grid-cols-2 items-center">
                  <div>
                    <Label>{tx('Rule Name')}</Label>
                    <Input
                      value={editing.name}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      placeholder={tx('Boost Thanks')}
                    />
                  </div>
                  <Switch isSelected={editing.enabled} onChange={(enabled) => setEditing({ ...editing, enabled })}>
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Enabled')}
                    </Switch.Content>
                  </Switch>
                </div>

                {/* Triggers up to 10 */}
                <div className="space-y-2 rounded-xl border border-border bg-surface-secondary/40 p-3">
                  <div className="flex items-center justify-between">
                    <Label>{tx('Triggers ({count}/10)', { count: editing.triggers.length })}</Label>
                    {editing.triggers.length < 10 && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() =>
                          setEditing({
                            ...editing,
                            triggers: [...editing.triggers, { type: 'text', value: '', wildcard: true }],
                          })
                        }
                      >
                        {tx('+ Add Trigger')}
                      </Button>
                    )}
                  </div>
                  {editing.triggers.map((tr, idx) => (
                    <div key={idx} className="grid gap-2 sm:grid-cols-4 items-center">
                      <select
                        value={tr.type}
                        onChange={(e) => {
                          const copy = [...editing.triggers];
                          copy[idx] = { ...tr, type: e.target.value };
                          setEditing({ ...editing, triggers: copy });
                        }}
                        className="rounded-xl border border-field-border bg-field-background px-2 py-2 text-xs"
                      >
                        {AUTO_REPLY_TRIGGERS.map((t) => (
                          <option key={t.type} value={t.type}>
                            {txListed(t.label)}
                          </option>
                        ))}
                      </select>
                      <Input
                        className="sm:col-span-2"
                        value={tr.value}
                        disabled={!placeholderFor(tr.type)}
                        placeholder={txListed(placeholderFor(tr.type) ?? 'Nothing to fill in')}
                        onChange={(e) => {
                          const copy = [...editing.triggers];
                          copy[idx] = { ...tr, value: e.target.value };
                          setEditing({ ...editing, triggers: copy });
                        }}
                      />
                      <div className="flex items-center justify-between">
                        <label className="text-xs inline-flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={tr.wildcard}
                            onChange={(e) => {
                              const copy = [...editing.triggers];
                              copy[idx] = { ...tr, wildcard: e.target.checked };
                              setEditing({ ...editing, triggers: copy });
                            }}
                          />
                          {tx('Wildcard')}
                        </label>
                        {editing.triggers.length > 1 && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onPress={() =>
                              setEditing({ ...editing, triggers: editing.triggers.filter((_, i) => i !== idx) })
                            }
                          >
                            ×
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant={editing.responseType === 'message' ? 'primary' : 'outline'}
                    onPress={() => setEditing({ ...editing, responseType: 'message' })}
                  >
                    {tx('Send Message')}
                  </Button>
                  <Button
                    size="sm"
                    variant={editing.responseType === 'reaction' ? 'primary' : 'outline'}
                    onPress={() => setEditing({ ...editing, responseType: 'reaction' })}
                  >
                    {tx('Add Reactions (max 10)')}
                  </Button>
                </div>

                {editing.responseType === 'reaction' ? (
                  <div className="space-y-2">
                    <EmojiPicker
                      label={tx('Add Reaction Emoji')}
                      onSelect={(em) =>
                        editing.reactions.length < 10 &&
                        setEditing({ ...editing, reactions: [...editing.reactions, em] })
                      }
                    />
                    <div className="flex flex-wrap gap-2">
                      {editing.reactions.map((em, i) => (
                        <Chip key={i} size="sm" variant="soft" color="accent">
                          <Chip.Label>{em}</Chip.Label>
                          <button
                            type="button"
                            onClick={() =>
                              setEditing({ ...editing, reactions: editing.reactions.filter((_, j) => j !== i) })
                            }
                          >
                            ×
                          </button>
                        </Chip>
                      ))}
                    </div>
                  </div>
                ) : (
                  <UnifiedMessageEditor
                    value={editing.message ?? { mode: 'text', content: '' }}
                    onChange={(message) => setEditing({ ...editing, message })}
                  />
                )}
              </Modal.Body>
            )}
            <Modal.Footer className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onPress={() => setEditing(null)}>
                {tx('Cancel')}
              </Button>
              <Button variant="primary" size="sm" onPress={() => void saveRule()}>
                {tx('Save Rule')}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </AppShell>
  );
}
