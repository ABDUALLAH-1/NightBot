import React from 'react';
import { Button, Card, Input, Label } from '@heroui/react';
import { Plus, Trash2 } from 'lucide-react';
import { DISCORD_LIMITS, type SuggestionsConfig } from '@nightbot/shared';
import { MultiChannelPicker, SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { EmojiPicker } from '../../components/common/EmojiPicker.js';
import { SelectField, SwitchField, TextField } from '../../components/common/fields.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { TagInput } from '../../components/common/TagInput.js';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import {
  addReviewButton,
  removeReviewButton,
  updateReviewAction,
  updateReviewButton,
} from '../../lib/reviewButtons.js';
import { tx, txOptions } from '../../i18n/tx.js';

type Field = SuggestionsConfig['modalFields'][number];
type Action = SuggestionsConfig['actions'][number];
type VoteButton = SuggestionsConfig['upvoteButton'];

interface SettingsProps {
  data: SuggestionsConfig;
  onChange: (next: SuggestionsConfig) => void;
  columns: Array<{ _id: string; name: string }>;
}

const FIELD_TYPES = [
  ['short', 'Short answer'],
  ['paragraph', 'Long answer'],
  ['dropdown', 'Dropdown'],
  ['radio', 'Pick one'],
  ['checkbox', 'Pick several'],
  ['file_upload', 'File upload'],
] as const;

const BUTTON_STYLES = [
  ['blurple', 'Blue'],
  ['grey', 'Grey'],
  ['green', 'Green'],
  ['red', 'Red'],
] as const;

const MESSAGE_MODES = [
  ['none', 'Only update the status'],
  ['edit_original', 'Replace the suggestion message'],
  ['send_original', 'Reply under the suggestion'],
  ['send_channel', 'Post in another channel'],
] as const;

const hasOptions = (type: Field['type']) => type === 'dropdown' || type === 'radio' || type === 'checkbox';

function FormFields({ data, onChange }: SettingsProps) {
  const update = (idx: number, patch: Partial<Field>) =>
    onChange({ ...data, modalFields: data.modalFields.map((f, i) => (i === idx ? { ...f, ...patch } : f)) });
  const max = DISCORD_LIMITS.SUGGESTION_MAX_MODAL_FIELDS;

  return (
    <Card className="nb-glow-card">
      <Card.Header className="flex flex-row items-center justify-between">
        <Card.Title>{tx('Form Questions ({count}/{max})', { count: data.modalFields.length, max })}</Card.Title>
        {data.modalFields.length < max && (
          <Button
            size="sm"
            variant="secondary"
            onPress={() =>
              onChange({
                ...data,
                modalFields: [
                  ...data.modalFields,
                  { id: `f_${Date.now()}`, type: 'short', label: tx('New question'), required: false },
                ],
              })
            }
          >
            <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Question')}
          </Button>
        )}
      </Card.Header>
      <Card.Content className="space-y-3">
        <TextField
          label={tx('Form Title')}
          maxLength={45}
          value={data.modalTitle}
          onChange={(modalTitle) => onChange({ ...data, modalTitle })}
        />
        {data.modalFields.map((f, idx) => (
          <div key={f.id} className="space-y-3 rounded-xl border border-border bg-surface-secondary/40 p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={tx('Question')}
                maxLength={45}
                value={f.label}
                onChange={(label) => update(idx, { label })}
              />
              <SelectField
                label={tx('Answer Type')}
                value={f.type}
                options={txOptions(FIELD_TYPES)}
                onChange={(type) => update(idx, { type })}
              />
            </div>
            {hasOptions(f.type) ? (
              <div>
                <Label>{tx('Choices')}</Label>
                <TagInput values={f.options ?? []} maxItems={25} onChange={(options) => update(idx, { options })} />
              </div>
            ) : (
              f.type !== 'file_upload' && (
                <TextField
                  label={tx('Hint Inside the Box')}
                  maxLength={100}
                  value={f.placeholder ?? ''}
                  onChange={(placeholder) => update(idx, { placeholder })}
                />
              )
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-6">
                <SwitchField
                  label={tx('Required')}
                  value={f.required}
                  onChange={(required) => update(idx, { required })}
                />
                {f.type === 'dropdown' && (
                  <SwitchField
                    label={tx('Allow Several Choices')}
                    value={Boolean(f.allowMultiple)}
                    onChange={(allowMultiple) => update(idx, { allowMultiple })}
                  />
                )}
              </div>
              <Button
                variant="ghost"
                size="sm"
                isIconOnly
                aria-label={tx('Remove question {label}', { label: f.label })}
                onPress={() => onChange({ ...data, modalFields: data.modalFields.filter((_, i) => i !== idx) })}
              >
                <Trash2 className="h-4 w-4 text-red-400" />
              </Button>
            </div>
          </div>
        ))}
        <p className="text-xs text-muted">
          {tx('In a forum channel, a chosen answer that has the same name as a forum tag adds that tag to the post.')}
        </p>
      </Card.Content>
    </Card>
  );
}

function VoteButtonFields(props: { title: string; value: VoteButton; onChange: (next: VoteButton) => void }) {
  const { title, value, onChange } = props;
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface-secondary/40 p-3">
      <p className="text-sm font-medium">{title}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={tx('Text')}
          maxLength={60}
          value={value.label}
          onChange={(label) => onChange({ ...value, label })}
        />
        <SelectField
          label={tx('Color')}
          value={value.style}
          options={txOptions(BUTTON_STYLES)}
          onChange={(style) => onChange({ ...value, style })}
        />
      </div>
      <EmojiPicker value={value.emoji} onSelect={(emoji) => onChange({ ...value, emoji })} />
    </div>
  );
}

function ActionFields(props: {
  action: Action;
  columns: SettingsProps['columns'];
  onChange: (patch: Partial<Action>) => void;
}) {
  const { action, columns, onChange } = props;
  return (
    <div className="space-y-3 border-t border-separator pt-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={tx('New Status')}
          maxLength={50}
          placeholder={tx('Approved')}
          value={action.newStatus ?? ''}
          onChange={(newStatus) => onChange({ newStatus })}
        />
        <SelectField
          label={tx('Move Board Card To')}
          value={action.moveToColumnId ?? ''}
          options={[['', tx('Leave it where it is')], ...columns.map((c) => [c._id, c.name] as const)]}
          onChange={(moveToColumnId) => onChange({ moveToColumnId })}
        />
        <SelectField
          label={tx('Message')}
          value={action.messageMode}
          options={txOptions(MESSAGE_MODES)}
          onChange={(messageMode) => onChange({ messageMode })}
        />
        {action.messageMode === 'send_channel' && (
          <div>
            <Label>{tx('Post In')}</Label>
            <SingleChannelPicker
              value={action.targetChannelId}
              onChange={(targetChannelId) => onChange({ targetChannelId })}
            />
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-6">
        <SwitchField
          label={tx('Ask the Reviewer for a Reason')}
          value={action.askReason}
          onChange={(askReason) => onChange({ askReason })}
        />
        <SwitchField
          label={tx('Remove All Buttons Afterwards')}
          value={action.removeButtonsAfter}
          onChange={(removeButtonsAfter) => onChange({ removeButtonsAfter })}
        />
      </div>
      {action.messageMode !== 'none' && (
        <UnifiedMessageEditor
          value={action.message ?? { mode: 'text', content: '' }}
          onChange={(message) => onChange({ message })}
        />
      )}
    </div>
  );
}

function ReviewButtons({ data, onChange, columns }: SettingsProps) {
  return (
    <Card className="nb-glow-card">
      <Card.Header className="flex flex-row items-center justify-between">
        <Card.Title>{tx('Review Buttons ({count}/5)', { count: data.reviewButtons.length })}</Card.Title>
        {data.reviewButtons.length < 5 && (
          <Button size="sm" variant="secondary" onPress={() => onChange(addReviewButton(data, String(Date.now())))}>
            <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Button')}
          </Button>
        )}
      </Card.Header>
      <Card.Content className="space-y-3">
        {data.reviewButtons.length === 0 && (
          <p className="text-sm text-muted">
            {tx('Add a button such as Approve or Deny so managers can review in Discord.')}
          </p>
        )}
        {data.reviewButtons.map((b) => {
          const action = data.actions.find((a) => a.id === b.actionId);
          return (
            <div key={b.id} className="space-y-3 rounded-xl border border-border bg-surface-secondary/40 p-3">
              <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto_auto]">
                <TextField
                  label={tx('Button Text')}
                  maxLength={80}
                  value={b.label}
                  onChange={(label) => onChange(updateReviewButton(data, b.id, { label }))}
                />
                <SelectField
                  label={tx('Color')}
                  value={b.style}
                  options={[...txOptions(BUTTON_STYLES), ['link', tx('Opens a link')]]}
                  onChange={(style) => onChange(updateReviewButton(data, b.id, { style }))}
                />
                <EmojiPicker
                  value={b.emoji}
                  onSelect={(emoji) => onChange(updateReviewButton(data, b.id, { emoji }))}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  isIconOnly
                  aria-label={tx('Remove button {label}', { label: b.label })}
                  onPress={() => onChange(removeReviewButton(data, b.id))}
                >
                  <Trash2 className="h-4 w-4 text-red-400" />
                </Button>
              </div>
              {b.style === 'link' ? (
                <div>
                  <Label>{tx('Link')}</Label>
                  <Input
                    value={b.linkUrl ?? ''}
                    placeholder="https://"
                    onChange={(e) => onChange(updateReviewButton(data, b.id, { linkUrl: e.target.value }))}
                  />
                </div>
              ) : (
                <>
                  <div>
                    <Label>{tx('Roles That May Use It (Besides Managers)')}</Label>
                    <MultiRolePicker
                      values={b.allowedRoles}
                      onChange={(allowedRoles) => onChange(updateReviewButton(data, b.id, { allowedRoles }))}
                    />
                  </div>
                  {action && (
                    <ActionFields
                      action={action}
                      columns={columns}
                      onChange={(patch) => onChange(updateReviewAction(data, action.id, patch))}
                    />
                  )}
                </>
              )}
            </div>
          );
        })}
      </Card.Content>
    </Card>
  );
}

export function SuggestionSettings(props: SettingsProps) {
  const { data, onChange, columns } = props;
  const setExclusions = (patch: Partial<SuggestionsConfig['exclusions']>) =>
    onChange({ ...data, exclusions: { ...data.exclusions, ...patch } });

  return (
    <>
      <Card className="nb-glow-card">
        <Card.Content className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label>{tx('Suggestions Channel (Text or Forum)')}</Label>
            <SingleChannelPicker
              filter="postable"
              value={data.channelId}
              onChange={(channelId) => onChange({ ...data, channelId })}
            />
          </div>
          <SelectField
            label={tx('How Members Submit')}
            value={data.submissionStyle}
            options={[
              ['slash', tx('Type it after /suggest')],
              ['modal', tx('Fill in a pop-up form')],
            ]}
            onChange={(submissionStyle) => onChange({ ...data, submissionStyle })}
          />
          <div>
            <Label>{tx('Manager Roles')}</Label>
            <MultiRolePicker
              values={data.managerRoles}
              onChange={(managerRoles) => onChange({ ...data, managerRoles })}
            />
          </div>
          <div>
            <Label>{tx('Ping These Roles for New Suggestions')}</Label>
            <MultiRolePicker values={data.notifyRoles} onChange={(notifyRoles) => onChange({ ...data, notifyRoles })} />
          </div>
          <SelectField
            label={tx('New Suggestions Start In')}
            value={data.defaultBoardColumnId ?? ''}
            options={[['', tx('First board column')], ...columns.map((c) => [c._id, c.name] as const)]}
            onChange={(id) => onChange({ ...data, defaultBoardColumnId: id || undefined })}
          />
          <div className="space-y-2 self-end pb-1">
            <SwitchField
              label={tx('Also Ping the Manager Roles')}
              value={Boolean(data.notifyManagers)}
              onChange={(notifyManagers) => onChange({ ...data, notifyManagers })}
            />
            <SwitchField
              label={tx('Let Members Vote')}
              value={data.allowMemberVoting}
              onChange={(allowMemberVoting) => onChange({ ...data, allowMemberVoting })}
            />
          </div>
        </Card.Content>
      </Card>

      {data.submissionStyle === 'modal' && <FormFields {...props} />}

      <UnifiedMessageEditor
        value={data.newSuggestionMessage}
        onChange={(newSuggestionMessage) => onChange({ ...data, newSuggestionMessage })}
      />

      {data.allowMemberVoting && (
        <Card className="nb-glow-card">
          <Card.Header>
            <Card.Title>{tx('Vote Buttons')}</Card.Title>
          </Card.Header>
          <Card.Content className="grid gap-3 sm:grid-cols-2">
            <VoteButtonFields
              title={tx('Upvote')}
              value={data.upvoteButton}
              onChange={(upvoteButton) => onChange({ ...data, upvoteButton })}
            />
            <VoteButtonFields
              title={tx('Downvote')}
              value={data.downvoteButton}
              onChange={(downvoteButton) => onChange({ ...data, downvoteButton })}
            />
          </Card.Content>
        </Card>
      )}

      <ReviewButtons {...props} />

      <Card className="nb-glow-card">
        <Card.Header>
          <Card.Title>{tx('Who and What Is Blocked')}</Card.Title>
        </Card.Header>
        <Card.Content className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label>{tx('Ignored Channels')}</Label>
            <MultiChannelPicker
              values={data.exclusions.ignoredChannels}
              onChange={(ignoredChannels) => setExclusions({ ignoredChannels })}
            />
          </div>
          <div>
            <Label>{tx('Ignored Roles')}</Label>
            <MultiRolePicker
              values={data.exclusions.ignoredRoles}
              onChange={(ignoredRoles) => setExclusions({ ignoredRoles })}
            />
          </div>
          <div>
            <Label>{tx('Blocked Members (IDs)')}</Label>
            <TagInput
              values={data.exclusions.ignoredUsers}
              onChange={(ignoredUsers) => setExclusions({ ignoredUsers })}
            />
          </div>
          <div>
            <Label>{tx('Blocked Phrases')}</Label>
            <TagInput
              values={data.exclusions.excludedPhrases}
              onChange={(excludedPhrases) => setExclusions({ excludedPhrases })}
            />
          </div>
          <SwitchField
            label={tx("Also Block Automod's Bad Words")}
            value={data.exclusions.filterAutomodBadWords}
            onChange={(filterAutomodBadWords) => setExclusions({ filterAutomodBadWords })}
          />
          <SwitchField
            label={tx('Tell the Member Which Phrase Was Blocked')}
            value={data.exclusions.showMatchedPhrases}
            onChange={(showMatchedPhrases) => setExclusions({ showMatchedPhrases })}
          />
        </Card.Content>
      </Card>
    </>
  );
}
