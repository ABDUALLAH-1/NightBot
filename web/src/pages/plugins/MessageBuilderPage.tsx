import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Chip, Input, Label, Modal, toast } from '@heroui/react';
import { Edit, Plus, Send, Trash2 } from 'lucide-react';
import type { MessagePayload } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { apiFetch } from '../../lib/api.js';
import { tx, txWord } from '../../i18n/tx.js';

interface SavedMsgDoc {
  _id?: string;
  name: string;
  channelId: string;
  publishedMessageId?: string | null;
  hasUnpublishedChanges: boolean;
  allowMentions: boolean;
  payload: MessagePayload;
}

const newMessage = (): SavedMsgDoc => ({
  name: tx('Server Rules Announcement'),
  channelId: '',
  hasUnpublishedChanges: true,
  allowMentions: false,
  payload: {
    mode: 'components_v2',
    componentsV2: [
      {
        type: 'container',
        accentColor: '#006fee',
        items: [{ type: 'text_display', content: tx('## Server Information\nWrite your message here.') }],
      },
    ],
  },
});

export function MessageBuilderPage() {
  const { guildId } = useParams();
  const [items, setItems] = useState<SavedMsgDoc[]>([]);
  const [editing, setEditing] = useState<SavedMsgDoc | null>(null);

  const load = async () => {
    if (!guildId) return;
    const res = await apiFetch<{ items: SavedMsgDoc[] }>(`/api/v1/guilds/${guildId}/messages`);
    setItems(res.items);
  };

  useEffect(() => {
    void load();
  }, [guildId]);

  const saveMsg = async () => {
    if (!guildId || !editing) return;
    if (editing._id) {
      await apiFetch(`/api/v1/guilds/${guildId}/messages/${editing._id}`, {
        method: 'PUT',
        body: JSON.stringify(editing),
      });
    } else {
      await apiFetch(`/api/v1/guilds/${guildId}/messages`, {
        method: 'POST',
        body: JSON.stringify(editing),
      });
    }
    toast.success(tx('Saved message template'));
    setEditing(null);
    await load();
  };

  const publish = async (id: string) => {
    if (!guildId) return;
    await apiFetch(`/api/v1/guilds/${guildId}/messages/${id}/publish`, { method: 'POST' });
    toast.success(tx('Published to Discord!'));
    await load();
  };

  return (
    <AppShell showSidebar>
      <PluginHeader
        pluginId="message-builder"
        extraActions={
          <Button size="sm" variant="primary" onPress={() => setEditing(newMessage())}>
            <Plus className="h-3.5 w-3.5 me-1" /> {tx('New Message')}
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((m) => (
          <Card key={m._id} className="nb-glow-card flex flex-col justify-between">
            <Card.Header className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <Card.Title className="text-base truncate">{m.name}</Card.Title>
                <Chip size="sm" color={m.hasUnpublishedChanges ? 'warning' : 'success'} variant="soft">
                  <Chip.Label>
                    {m.publishedMessageId
                      ? m.hasUnpublishedChanges
                        ? tx('Unpublished Edits')
                        : tx('Live')
                      : tx('Draft')}
                  </Chip.Label>
                </Chip>
              </div>
              <Card.Description className="text-xs capitalize">
                {tx('Mode: {mode}', { mode: txWord(m.payload.mode) })}
              </Card.Description>
            </Card.Header>
            <Card.Footer className="flex justify-end gap-1.5">
              <Button size="sm" variant="primary" onPress={() => m._id && void publish(m._id)}>
                <Send className="h-3.5 w-3.5 me-1" /> {m.publishedMessageId ? tx('Update') : tx('Publish')}
              </Button>
              <Button size="sm" variant="outline" onPress={() => setEditing(JSON.parse(JSON.stringify(m)))}>
                <Edit className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                onPress={async () => {
                  if (!guildId || !m._id) return;
                  await apiFetch(`/api/v1/guilds/${guildId}/messages/${m._id}`, { method: 'DELETE' });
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
              <Modal.Heading>{tx('Message Builder Studio')}</Modal.Heading>
            </Modal.Header>
            {editing && (
              <Modal.Body className="space-y-4 max-h-[75vh] overflow-y-auto">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>{tx('Template Name (max 100)')}</Label>
                    <Input
                      maxLength={100}
                      value={editing.name}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>{tx('Target Discord Channel')}</Label>
                    <SingleChannelPicker
                      value={editing.channelId}
                      onChange={(c) => setEditing({ ...editing, channelId: c ?? '' })}
                    />
                  </div>
                </div>
                <UnifiedMessageEditor
                  value={editing.payload}
                  onChange={(payload) => setEditing({ ...editing, payload })}
                />
              </Modal.Body>
            )}
            <Modal.Footer className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onPress={() => setEditing(null)}>
                {tx('Cancel')}
              </Button>
              <Button variant="primary" size="sm" onPress={() => void saveMsg()}>
                {tx('Save Draft')}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </AppShell>
  );
}
