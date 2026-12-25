import React, { useState } from 'react';
import { Button, Card, Chip, Label, TextArea } from '@heroui/react';
import { ChevronDown, Plus, Send, Trash2 } from 'lucide-react';
import { TICKET_LIMITS, type TicketPanel, type TicketsConfig, type TicketType } from '@nightbot/shared';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { EmojiPicker } from '../../components/common/EmojiPicker.js';
import { SelectField, SwitchField, TextField } from '../../components/common/fields.js';
import { AddQuestionButton, QuestionList } from '../../components/common/QuestionList.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { tx, txOptions } from '../../i18n/tx.js';

interface SettingsProps {
  data: TicketsConfig;
  onChange: (next: TicketsConfig) => void;
}

const BUTTON_STYLES = [
  ['blurple', 'Blue'],
  ['grey', 'Grey'],
  ['green', 'Green'],
  ['red', 'Red'],
] as const;

const BOX = 'rounded-xl border border-border bg-surface-secondary/40';
const newId = (prefix: string) => `${prefix}_${Date.now()}`;

function GeneralCard({ data, onChange }: SettingsProps) {
  return (
    <Card className="nb-glow-card">
      <Card.Header>
        <Card.Title>{tx('Closing and Access')}</Card.Title>
      </Card.Header>
      <Card.Content className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label>{tx('Transcript Channel')}</Label>
          <SingleChannelPicker
            value={data.transcriptChannelId}
            onChange={(transcriptChannelId) => onChange({ ...data, transcriptChannelId })}
          />
          <p className={`mt-1 text-xs ${data.transcriptChannelId ? 'text-muted' : 'text-warning'}`}>
            {data.transcriptChannelId
              ? tx('The conversation of every closed ticket is posted here. Pick a channel only staff can see.')
              : tx('Without this channel, staff keep nothing of a ticket after it closes.')}
          </p>
        </div>
        <div>
          <Label>{tx('Roles That Cannot Open Tickets')}</Label>
          <MultiRolePicker
            values={data.blockedRoles}
            onChange={(blockedRoles) => onChange({ ...data, blockedRoles })}
          />
        </div>
        <SwitchField
          label={tx('Send the Conversation to the Member')}
          hint={tx('As a DM, when the ticket closes.')}
          value={data.sendTranscriptToMember}
          onChange={(sendTranscriptToMember) => onChange({ ...data, sendTranscriptToMember })}
        />
        <SwitchField
          label={tx('Members Can Close Their Own Ticket')}
          value={data.membersCanClose}
          onChange={(membersCanClose) => onChange({ ...data, membersCanClose })}
        />
      </Card.Content>
    </Card>
  );
}

function TypeFields({ type, onChange }: { type: TicketType; onChange: (patch: Partial<TicketType>) => void }) {
  const questions = {
    questions: type.questions,
    onChange: (next: TicketType['questions']) => onChange({ questions: next }),
  };
  return (
    <div className="space-y-4 border-t border-separator p-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={tx('Name on the Button')}
          maxLength={80}
          value={type.name}
          onChange={(name) => onChange({ name })}
        />
        <SelectField
          label={tx('Button Color')}
          value={type.style}
          options={txOptions(BUTTON_STYLES)}
          onChange={(style) => onChange({ style })}
        />
      </div>
      <EmojiPicker value={type.emoji} onSelect={(emoji) => onChange({ emoji })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label>{tx('Staff Roles')}</Label>
          <MultiRolePicker values={type.staffRoles} onChange={(staffRoles) => onChange({ staffRoles })} />
          <p className="mt-1 text-xs text-muted">
            {tx('Only these roles see and answer this kind of ticket. Empty means all moderators.')}
          </p>
        </div>
        <div>
          <Label>{tx('Category for New Tickets')}</Label>
          <SingleChannelPicker
            filter="category"
            placeholder={tx('Select category...')}
            value={type.categoryId}
            onChange={(categoryId) => onChange({ categoryId: categoryId ?? null })}
          />
          <p className="mt-1 text-xs text-muted">{tx('Ticket channels are made inside this category.')}</p>
        </div>
      </div>
      <SwitchField
        label={tx('Ping the Staff Roles When a Ticket Opens')}
        value={type.pingStaff}
        onChange={(pingStaff) => onChange({ pingStaff })}
      />
      <div>
        <Label htmlFor={`opening-${type.id}`}>{tx('First Message in the Ticket')}</Label>
        <TextArea
          id={`opening-${type.id}`}
          className="w-full"
          rows={3}
          maxLength={TICKET_LIMITS.OPENING_TEXT}
          value={type.openingText}
          onChange={(e) => onChange({ openingText: e.target.value })}
        />
        <p className="mt-1 text-xs text-muted">
          {tx('Write {user} for the member and {server} for the server name.', {
            user: '{user}',
            server: '{server.name}',
          })}
        </p>
      </div>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">
            {tx('Questions Before Opening ({count}/{max})', {
              count: type.questions.length,
              max: TICKET_LIMITS.QUESTIONS,
            })}
          </p>
          <AddQuestionButton {...questions} max={TICKET_LIMITS.QUESTIONS} />
        </div>
        <QuestionList {...questions} />
      </div>
    </div>
  );
}

function TypesCard({ data, onChange }: SettingsProps) {
  const [openId, setOpenId] = useState<string | null>(null);

  const add = () => {
    const id = newId('t');
    const type: TicketType = {
      id,
      name: tx('New ticket type'),
      style: 'blurple',
      staffRoles: [],
      pingStaff: true,
      openingText: data.types[0]?.openingText ?? '',
      questions: [],
    };
    // With a single panel there is no doubt where the new button belongs.
    const panels =
      data.panels.length === 1 ? data.panels.map((p) => ({ ...p, typeIds: [...p.typeIds, id] })) : data.panels;
    onChange({ ...data, types: [...data.types, type], panels });
    setOpenId(id);
  };
  const remove = (id: string) =>
    onChange({
      ...data,
      types: data.types.filter((t) => t.id !== id),
      panels: data.panels.map((p) => ({ ...p, typeIds: p.typeIds.filter((t) => t !== id) })),
    });

  return (
    <Card className="nb-glow-card">
      <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <Card.Title>{tx('Ticket Types')}</Card.Title>
          <Card.Description>
            {tx('Each type has its own button, staff, and questions. A member can have one open ticket of each type.')}
          </Card.Description>
        </div>
        {data.types.length < TICKET_LIMITS.TYPES && (
          <Button size="sm" variant="secondary" onPress={add}>
            <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Type')}
          </Button>
        )}
      </Card.Header>
      <Card.Content className="space-y-3">
        {data.types.length === 0 && (
          <p className="text-sm text-muted">{tx('Add a type first, so members have something to press.')}</p>
        )}
        {data.types.map((type) => {
          const isOpen = openId === type.id;
          return (
            <div key={type.id} className={BOX}>
              <div className="flex items-center gap-2 p-2">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenId(isOpen ? null : type.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm font-medium"
                >
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`}
                  />
                  <bdi className="truncate">
                    {type.emoji && !type.emoji.includes(':') ? `${type.emoji} ` : ''}
                    {type.name}
                  </bdi>
                  {type.questions.length > 0 && (
                    <Chip size="sm" variant="soft">
                      <Chip.Label>{tx('Questions: {count}', { count: type.questions.length })}</Chip.Label>
                    </Chip>
                  )}
                </button>
                <Button
                  size="sm"
                  variant="ghost"
                  isIconOnly
                  aria-label={tx('Remove ticket type {name}', { name: type.name })}
                  onPress={() => remove(type.id)}
                >
                  <Trash2 className="h-4 w-4 text-red-400" />
                </Button>
              </div>
              {isOpen && (
                <TypeFields
                  type={type}
                  onChange={(patch) =>
                    onChange({ ...data, types: data.types.map((t) => (t.id === type.id ? { ...t, ...patch } : t)) })
                  }
                />
              )}
            </div>
          );
        })}
      </Card.Content>
    </Card>
  );
}

function PanelsCard({
  data,
  onChange,
  dirty,
  onPublish,
}: SettingsProps & { dirty: boolean; onPublish: (panelId: string) => void }) {
  const update = (id: string, patch: Partial<TicketPanel>) =>
    onChange({ ...data, panels: data.panels.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const add = () =>
    onChange({
      ...data,
      panels: [
        ...data.panels,
        {
          id: newId('p'),
          typeIds: data.types.map((t) => t.id),
          message: data.panels[0]?.message ?? { mode: 'text', content: '', allowMentions: false },
        },
      ],
    });

  return (
    <Card className="nb-glow-card">
      <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <Card.Title>{tx('Panels')}</Card.Title>
          <Card.Description>
            {tx('A panel is a message with buttons. Members press one to open a ticket.')}
          </Card.Description>
        </div>
        {data.panels.length < TICKET_LIMITS.PANELS && (
          <Button size="sm" variant="secondary" onPress={add}>
            <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Panel')}
          </Button>
        )}
      </Card.Header>
      <Card.Content className="space-y-4">
        {data.panels.map((panel, idx) => (
          <div key={panel.id} className={`${BOX} space-y-4 p-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">{tx('Panel {number}', { number: idx + 1 })}</p>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  isDisabled={dirty || !panel.channelId || panel.typeIds.length === 0}
                  onPress={() => onPublish(panel.id)}
                >
                  <Send className="h-3.5 w-3.5 me-1" /> {tx('Post or Update')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  isIconOnly
                  aria-label={tx('Remove panel {number}', { number: idx + 1 })}
                  onPress={() => onChange({ ...data, panels: data.panels.filter((p) => p.id !== panel.id) })}
                >
                  <Trash2 className="h-4 w-4 text-red-400" />
                </Button>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{tx('Post In')}</Label>
                <SingleChannelPicker
                  value={panel.channelId}
                  onChange={(channelId) => update(panel.id, { channelId: channelId ?? null })}
                />
              </div>
              <div>
                <p className="text-sm font-medium">{tx('Buttons')}</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {data.types.map((type) => {
                    const shown = panel.typeIds.includes(type.id);
                    return (
                      <Button
                        key={type.id}
                        size="sm"
                        variant={shown ? 'primary' : 'outline'}
                        aria-pressed={shown}
                        onPress={() =>
                          update(panel.id, {
                            typeIds: shown ? panel.typeIds.filter((t) => t !== type.id) : [...panel.typeIds, type.id],
                          })
                        }
                      >
                        <bdi>{type.name}</bdi>
                      </Button>
                    );
                  })}
                </div>
              </div>
            </div>
            <UnifiedMessageEditor value={panel.message} onChange={(message) => update(panel.id, { message })} />
          </div>
        ))}
        <p className="text-xs text-muted">
          {tx(
            'Save first, then post. After a change, press the button again to update the message. Removing a panel here does not delete its message in Discord.'
          )}
        </p>
      </Card.Content>
    </Card>
  );
}

export function TicketSettings(props: SettingsProps & { dirty: boolean; onPublish: (panelId: string) => void }) {
  return (
    <div className="space-y-6">
      <TypesCard {...props} />
      <PanelsCard {...props} />
      <GeneralCard {...props} />
    </div>
  );
}
