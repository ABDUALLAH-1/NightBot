import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Chip, Input, Label, Modal, Switch, toast } from '@heroui/react';
import { Edit, Plus, Trash2 } from 'lucide-react';
import type { MessagePayload } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { apiFetch } from '../../lib/api.js';
import { tx, txListed, txWord } from '../../i18n/tx.js';

interface ReminderDoc {
  _id?: string;
  name: string;
  channelId: string;
  payload: MessagePayload;
  intervalValue: number;
  intervalUnit: 'minutes' | 'hours' | 'days' | 'weeks' | 'months';
  daysOfWeek: number[];
  autoDeleteMode: 'none' | 'sticky_if_not_bottom' | 'always_delete_resend';
  enabled: boolean;
}

const newReminder = (): ReminderDoc => ({
  name: tx('Rules Reminder'),
  channelId: '',
  payload: { mode: 'text', content: tx('Remember to check out the server guidelines!') },
  intervalValue: 6,
  intervalUnit: 'hours',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  autoDeleteMode: 'sticky_if_not_bottom',
  enabled: true,
});

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function RecurringRemindersPage() {
  const { guildId } = useParams();
  const [items, setItems] = useState<ReminderDoc[]>([]);
  const [editing, setEditing] = useState<ReminderDoc | null>(null);

  const load = async () => {
    if (!guildId) return;
    const res = await apiFetch<{ items: ReminderDoc[] }>(`/api/v1/guilds/${guildId}/reminders`);
    setItems(res.items);
  };

  useEffect(() => {
    void load();
  }, [guildId]);

  const saveReminder = async () => {
    if (!guildId || !editing) return;
    if (editing._id) {
      await apiFetch(`/api/v1/guilds/${guildId}/reminders/${editing._id}`, {
        method: 'PUT',
        body: JSON.stringify(editing),
      });
    } else {
      await apiFetch(`/api/v1/guilds/${guildId}/reminders`, {
        method: 'POST',
        body: JSON.stringify(editing),
      });
    }
    toast.success(tx('Saved recurring reminder'));
    setEditing(null);
    await load();
  };

  return (
    <AppShell showSidebar>
      <PluginHeader
        pluginId="recurring-reminders"
        extraActions={
          <Button size="sm" variant="primary" onPress={() => setEditing(newReminder())}>
            <Plus className="h-3.5 w-3.5 me-1" /> {tx('New Reminder')}
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((r) => (
          <Card key={r._id} className="nb-glow-card flex flex-col justify-between">
            <Card.Header className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <Card.Title className="text-base">{r.name}</Card.Title>
                <Chip size="sm" color={r.enabled ? 'success' : 'default'} variant="soft">
                  <Chip.Label>
                    {tx('Every {intervalValue} {intervalUnit}', {
                      intervalValue: r.intervalValue,
                      intervalUnit: txListed(r.intervalUnit),
                    })}
                  </Chip.Label>
                </Chip>
              </div>
              <Card.Description className="text-xs capitalize">
                {tx('Sticky mode: {autoDeleteMode}', { autoDeleteMode: txWord(r.autoDeleteMode) })}
              </Card.Description>
            </Card.Header>
            <Card.Footer className="flex justify-end gap-1.5">
              <Button size="sm" variant="outline" onPress={() => setEditing(JSON.parse(JSON.stringify(r)))}>
                <Edit className="h-3.5 w-3.5 me-1" /> {tx('Edit')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                onPress={async () => {
                  if (!guildId || !r._id) return;
                  await apiFetch(`/api/v1/guilds/${guildId}/reminders/${r._id}`, { method: 'DELETE' });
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
              <Modal.Heading>{tx('Recurring Reminder')}</Modal.Heading>
            </Modal.Header>
            {editing && (
              <Modal.Body className="space-y-4 max-h-[75vh] overflow-y-auto">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>{tx('Reminder Name')}</Label>
                    <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                  </div>
                  <div>
                    <Label>{tx('Channel')}</Label>
                    <SingleChannelPicker
                      value={editing.channelId}
                      onChange={(c) => setEditing({ ...editing, channelId: c ?? '' })}
                    />
                  </div>
                  <div>
                    <Label>{tx('Interval')}</Label>
                    <div className="flex gap-2">
                      <Input
                        type="number"
                        min={1}
                        value={String(editing.intervalValue)}
                        onChange={(e) => setEditing({ ...editing, intervalValue: Number(e.target.value) || 1 })}
                      />
                      <select
                        value={editing.intervalUnit}
                        onChange={(e) =>
                          setEditing({ ...editing, intervalUnit: e.target.value as ReminderDoc['intervalUnit'] })
                        }
                        className="rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                      >
                        <option value="minutes">{tx('Minutes')}</option>
                        <option value="hours">{tx('Hours')}</option>
                        <option value="days">{tx('Days')}</option>
                        <option value="weeks">{tx('Weeks')}</option>
                        <option value="months">{tx('Months')}</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <Label>{tx('Auto-Delete / Sticky Behavior')}</Label>
                    <select
                      value={editing.autoDeleteMode}
                      onChange={(e) =>
                        setEditing({ ...editing, autoDeleteMode: e.target.value as ReminderDoc['autoDeleteMode'] })
                      }
                      className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                    >
                      <option value="none">{tx('Do Not Delete Previous')}</option>
                      <option value="sticky_if_not_bottom">{tx('Sticky (Resend Only If Not At Bottom)')}</option>
                      <option value="always_delete_resend">{tx('Always Delete & Resend')}</option>
                    </select>
                  </div>
                </div>

                <div>
                  <Label className="mb-1.5 block">{tx('Allowed Days of Week')}</Label>
                  <div className="flex flex-wrap gap-2">
                    {DAYS.map((day, idx) => {
                      const on = editing.daysOfWeek.includes(idx);
                      return (
                        <button
                          key={txListed(day)}
                          type="button"
                          onClick={() =>
                            setEditing({
                              ...editing,
                              daysOfWeek: on
                                ? editing.daysOfWeek.filter((d) => d !== idx)
                                : [...editing.daysOfWeek, idx].sort(),
                            })
                          }
                          className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                            on ? 'bg-accent text-white' : 'border border-border bg-surface text-muted'
                          }`}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <Switch isSelected={editing.enabled} onChange={(enabled) => setEditing({ ...editing, enabled })}>
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Reminder Enabled')}
                  </Switch.Content>
                </Switch>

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
              <Button variant="primary" size="sm" onPress={() => void saveReminder()}>
                {tx('Save Reminder')}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </AppShell>
  );
}
