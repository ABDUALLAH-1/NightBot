import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Label, TextArea, toast } from '@heroui/react';
import { Copy, Plus } from 'lucide-react';
import {
  DISCORD_LIMITS,
  FORM_QUESTION_TYPES,
  FORM_VALIDATION_RULES,
  type FormDefinition,
  type FormQuestion,
} from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { NumberField, SelectField, SwitchField, TextField } from '../../components/common/fields.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { TagInput } from '../../components/common/TagInput.js';
import { QuestionEditor } from '../../components/forms/QuestionEditor.js';
import { apiFetch } from '../../lib/api.js';
import { readFormActions, writeFormActions, type FormActionsDraft } from '../../lib/formActions.js';
import { newQuestion } from '../../lib/formDraft.js';
import { tx, txListed } from '../../i18n/tx.js';

type FormDoc = FormDefinition & { _id: string };

function DecisionActions(props: {
  title: string;
  value: FormDefinition['approvalActions'];
  onChange: (next: FormDefinition['approvalActions']) => void;
}) {
  // Kept as typed, so a message can be written before its channel is picked.
  const [draft, setDraft] = useState(() => readFormActions(props.value));
  const update = (patch: Partial<FormActionsDraft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    props.onChange(writeFormActions(next));
  };
  return (
    <Card className="nb-glow-card">
      <Card.Header>
        <Card.Title>{props.title}</Card.Title>
      </Card.Header>
      <Card.Content className="space-y-3">
        <div>
          <Label>{tx('Give Roles')}</Label>
          <MultiRolePicker values={draft.addRoles} onChange={(addRoles) => update({ addRoles })} />
        </div>
        <div>
          <Label>{tx('Take Roles Away')}</Label>
          <MultiRolePicker values={draft.removeRoles} onChange={(removeRoles) => update({ removeRoles })} />
        </div>
        <TextField
          label={tx('DM to the Member')}
          hint={tx('{user}, {form}, {decision} and {comment} are filled in. Empty sends a standard message.')}
          maxLength={2000}
          value={draft.dm}
          onChange={(dm) => update({ dm })}
        />
        <div>
          <Label>{tx('Also Post in a Channel')}</Label>
          <SingleChannelPicker value={draft.channelId} onChange={(channelId) => update({ channelId })} />
        </div>
        {draft.channelId && (
          <TextField
            label={tx('Channel Message')}
            maxLength={2000}
            value={draft.channelMessage}
            onChange={(channelMessage) => update({ channelMessage })}
          />
        )}
      </Card.Content>
    </Card>
  );
}

function AnswerRules(props: {
  question: FormQuestion;
  isQuiz: boolean;
  update: (patch: Partial<FormQuestion>) => void;
}) {
  const { question: q, isQuiz, update } = props;
  const isText = q.type === 'short_answer' || q.type === 'paragraph';
  const rule = q.validation?.rule ?? 'none';
  const setRule = (patch: Partial<NonNullable<FormQuestion['validation']>>) =>
    update({ validation: { ...q.validation, rule, ...patch } });

  return (
    <>
      {isText && (
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField
            label={tx('Answer Must Be')}
            value={rule}
            options={FORM_VALIDATION_RULES.map((r) => [r.rule, txListed(r.label)] as const)}
            onChange={(next) => setRule({ rule: next })}
          />
          {FORM_VALIDATION_RULES.find((r) => r.rule === rule)?.needsText && (
            <TextField
              label={tx('Text to Check For')}
              maxLength={256}
              value={q.validation?.param ?? ''}
              onChange={(param) => setRule({ param })}
            />
          )}
          {rule !== 'none' && (
            <TextField
              label={tx('Message When It Is Wrong')}
              maxLength={300}
              value={q.validation?.errorMessage ?? ''}
              onChange={(errorMessage) => setRule({ errorMessage })}
            />
          )}
        </div>
      )}
      {isQuiz && (
        <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
          <NumberField
            label={tx('Points')}
            max={1000}
            value={q.points ?? 0}
            onChange={(points) => update({ points })}
          />
          <div>
            <Label>{tx('Correct Answers')}</Label>
            <TagInput
              values={q.correctAnswers ?? []}
              onChange={(correctAnswers) => update({ correctAnswers })}
              placeholder={tx('Exactly as the member would pick or type it')}
            />
          </div>
        </div>
      )}
    </>
  );
}

/** `datetime-local` inputs use the reader's own time zone; the server stores a moment in UTC. */
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export function FormEditorPage() {
  const { guildId, formId } = useParams();
  const [form, setForm] = useState<FormDoc | null>(null);
  const [saved, setSaved] = useState<FormDoc | null>(null);
  const [saving, setSaving] = useState(false);
  // Remounts the action editors when changes are discarded.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!guildId || !formId) return;
    void apiFetch<{ forms: FormDoc[] }>(`/api/v1/guilds/${guildId}/forms`).then((res) => {
      const match = res.forms.find((f) => f._id === formId) ?? null;
      setForm(match);
      setSaved(match);
    });
  }, [guildId, formId]);

  const save = async () => {
    if (!guildId || !formId || !form) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ form: FormDoc }>(`/api/v1/guilds/${guildId}/forms/${formId}`, {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setForm(res.form);
      setSaved(res.form);
      toast.success(tx('Form saved'));
    } catch {
      // apiFetch already showed the reason; keep the edits so they can be corrected.
    } finally {
      setSaving(false);
    }
  };

  if (!form) {
    return (
      <AppShell showSidebar>
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Form Editor...')}</p>
      </AppShell>
    );
  }

  const rules = form.responseSettings;
  const submission = form.submissionSettings;
  const setRules = (patch: Partial<FormDoc['responseSettings']>) =>
    setForm({ ...form, responseSettings: { ...rules, ...patch } });
  const setSubmission = (patch: Partial<FormDoc['submissionSettings']>) =>
    setForm({ ...form, submissionSettings: { ...submission, ...patch } });
  const setAutoClose = (patch: Partial<FormDoc['autoClose']>) =>
    setForm({ ...form, autoClose: { ...form.autoClose, ...patch } });
  const publicUrl = `${window.location.origin}/forms/${form._id}`;
  const maxQuestions = DISCORD_LIMITS.FORM_MAX_QUESTIONS;

  return (
    <AppShell showSidebar>
      <div className="space-y-6 pb-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{form.name || tx('Form')}</h1>
          <Button
            variant="outline"
            size="sm"
            onPress={() => {
              void navigator.clipboard.writeText(publicUrl);
              toast.success(tx('Copied the form link'));
            }}
          >
            <Copy className="h-4 w-4 me-1.5" /> {tx('Copy Form Link')}
          </Button>
        </div>

        <Card className="nb-glow-card">
          <Card.Content className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={tx('Form Title')}
              maxLength={120}
              value={form.name}
              onChange={(name) => setForm({ ...form, name })}
            />
            <div className="flex items-end pb-1">
              <SwitchField
                label={tx('Accepting Responses')}
                value={form.isOpen}
                onChange={(isOpen) => setForm({ ...form, isOpen })}
              />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="form-description">{tx('Description')}</Label>
              <TextArea
                id="form-description"
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div>
              <Label>{tx('Post New Responses In')}</Label>
              <SingleChannelPicker
                value={submission.channelId}
                onChange={(channelId) => setSubmission({ channelId: channelId ?? null })}
              />
            </div>
            <div>
              <Label>{tx('Ping These Roles')}</Label>
              <MultiRolePicker
                values={submission.alertRoles}
                onChange={(alertRoles) => setSubmission({ alertRoles })}
              />
            </div>
            <TextField
              label={tx('Message After Sending')}
              maxLength={1000}
              value={submission.confirmationMessage}
              onChange={(confirmationMessage) => setSubmission({ confirmationMessage })}
            />
            <TextField
              label={tx('Message While Closed')}
              maxLength={1000}
              value={submission.closedMessage}
              onChange={(closedMessage) => setSubmission({ closedMessage })}
            />
          </Card.Content>
        </Card>

        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">
            {tx('Questions ({count}/{maxQuestions})', { count: form.questions.length, maxQuestions })}
          </h2>
          {form.questions.length < maxQuestions && (
            <Button
              size="sm"
              variant="primary"
              onPress={() => setForm({ ...form, questions: [...form.questions, newQuestion(`q_${Date.now()}`)] })}
            >
              <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Question')}
            </Button>
          )}
        </div>
        <QuestionEditor
          questions={form.questions}
          types={FORM_QUESTION_TYPES}
          onChange={(questions) => setForm({ ...form, questions })}
          extras={(q, update) => <AnswerRules question={q} isQuiz={rules.isQuiz} update={update} />}
        />

        <Card className="nb-glow-card">
          <Card.Header>
            <Card.Title>{tx('Who Can Answer')}</Card.Title>
          </Card.Header>
          <Card.Content className="grid gap-4 sm:grid-cols-2">
            <SwitchField
              label={tx('Only Members of This Server')}
              value={rules.serverMembersOnly}
              onChange={(serverMembersOnly) => setRules({ serverMembersOnly })}
            />
            <SwitchField
              label={tx('Allow Answers Without Logging In')}
              hint={tx('Limits per member cannot be checked for these.')}
              value={rules.allowAnonymous}
              onChange={(allowAnonymous) => setRules({ allowAnonymous })}
            />
            <SwitchField
              label={tx('One Response per Member')}
              value={rules.onePerMember}
              onChange={(onePerMember) => setRules({ onePerMember })}
            />
            <NumberField
              label={tx('Days Between Responses')}
              max={365}
              value={rules.cooldownDays}
              onChange={(cooldownDays) => setRules({ cooldownDays })}
            />
            <NumberField
              label={tx('Discord Account Must Be This Old (Days)')}
              max={3650}
              value={rules.minAccountAgeDays}
              onChange={(minAccountAgeDays) => setRules({ minAccountAgeDays })}
            />
            <NumberField
              label={tx('Must Be in the Server for (Days)')}
              max={3650}
              value={rules.minMemberAgeDays}
              onChange={(minMemberAgeDays) => setRules({ minMemberAgeDays })}
            />
          </Card.Content>
        </Card>

        <Card className="nb-glow-card">
          <Card.Header>
            <Card.Title>{tx('Close Automatically')}</Card.Title>
          </Card.Header>
          <Card.Content className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <SwitchField
                label={tx('Close This Form by Itself')}
                value={form.autoClose.enabled}
                onChange={(enabled) => setAutoClose({ enabled })}
              />
            </div>
            {form.autoClose.enabled && (
              <>
                <div>
                  <Label htmlFor="close-at">{tx('On This Date')}</Label>
                  <input
                    id="close-at"
                    type="datetime-local"
                    className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                    value={toLocalInput(form.autoClose.closeAt)}
                    onChange={(e) =>
                      setAutoClose({ closeAt: e.target.value ? new Date(e.target.value).toISOString() : null })
                    }
                  />
                </div>
                <NumberField
                  label={tx('After This Many Responses')}
                  hint={tx('0 means no limit.')}
                  max={10_000}
                  value={form.autoClose.maxResponses ?? 0}
                  onChange={(max) => setAutoClose({ maxResponses: max || null })}
                />
              </>
            )}
          </Card.Content>
        </Card>

        <Card className="nb-glow-card">
          <Card.Header>
            <Card.Title>{tx('Review and Quiz')}</Card.Title>
          </Card.Header>
          <Card.Content className="grid gap-4 sm:grid-cols-2">
            <SwitchField
              label={tx('Staff Approve or Reject Responses')}
              hint={tx('Off just collects the answers.')}
              value={rules.isApplication}
              onChange={(isApplication) => setRules({ isApplication })}
            />
            <SwitchField
              label={tx('Score It Like a Quiz')}
              hint={tx('Adds points and correct answers to each question.')}
              value={rules.isQuiz}
              onChange={(isQuiz) => setRules({ isQuiz })}
            />
            {rules.isQuiz && (
              <>
                <NumberField
                  label={tx('Points Needed to Pass')}
                  value={rules.passingPoints}
                  onChange={(passingPoints) => setRules({ passingPoints })}
                />
                <SwitchField
                  label={tx('Show Members How Many Points a Question Gives')}
                  value={rules.showPointValues}
                  onChange={(showPointValues) => setRules({ showPointValues })}
                />
                {rules.isApplication && (
                  <SwitchField
                    label={tx('Approve or Reject by Score Automatically')}
                    value={rules.autoReviewQuiz}
                    onChange={(autoReviewQuiz) => setRules({ autoReviewQuiz })}
                  />
                )}
              </>
            )}
          </Card.Content>
        </Card>

        {rules.isApplication && (
          <div key={version} className="grid gap-4 lg:grid-cols-2">
            <DecisionActions
              title={tx('When Approved')}
              value={form.approvalActions}
              onChange={(approvalActions) => setForm({ ...form, approvalActions })}
            />
            <DecisionActions
              title={tx('When Rejected')}
              value={form.rejectionActions}
              onChange={(rejectionActions) => setForm({ ...form, rejectionActions })}
            />
          </div>
        )}
      </div>
      <UnsavedChangesBar
        dirty={JSON.stringify(form) !== JSON.stringify(saved)}
        saving={saving}
        onSave={save}
        onDiscard={() => {
          setForm(saved);
          setVersion((v) => v + 1);
        }}
      />
    </AppShell>
  );
}
