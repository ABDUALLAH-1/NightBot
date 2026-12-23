import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Input, Label, Switch, TextArea, toast } from '@heroui/react';
import { Plus, Save, Trash2 } from 'lucide-react';
import type { FormValidationRule } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { SingleRolePicker } from '../../components/common/RolePicker.js';
import { apiFetch } from '../../lib/api.js';

interface FormQuestionDraft {
  id: string;
  pageIndex: number;
  type: string;
  title: string;
  required: boolean;
  validationRule: FormValidationRule;
  options?: string[];
  points?: number;
  correctAnswers?: string[];
}

interface FormDoc {
  _id: string;
  name: string;
  description: string;
  isOpen: boolean;
  theme?: { accentColor?: string; style?: string };
  responseSettings?: {
    type?: string;
    logChannelId?: string;
    passingPoints?: number;
  };
  submissionSettings?: { requireDiscordLogin?: boolean };
  approvalActions?: Array<{ type: string; roleId?: string }>;
  questions: FormQuestionDraft[];
}

export function FormEditorPage() {
  const { guildId, formId } = useParams();
  const [form, setForm] = useState<FormDoc | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!guildId || !formId) return;
    void apiFetch<{ forms: FormDoc[] }>(`/api/v1/guilds/${guildId}/forms`).then((res) => {
      const match = res.forms.find((f) => f._id === formId);
      if (match) setForm(match);
    });
  }, [guildId, formId]);

  const saveForm = async () => {
    if (!guildId || !formId || !form) return;
    setSaving(true);
    try {
      await apiFetch(`/api/v1/guilds/${guildId}/forms/${formId}`, {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      toast.success('Form saved cleanly!');
    } finally {
      setSaving(false);
    }
  };

  if (!form) {
    return (
      <AppShell showSidebar>
        <p className="py-10 text-center text-sm text-muted">Loading Form Editor...</p>
      </AppShell>
    );
  }

  return (
    <AppShell showSidebar>
      <div className="space-y-6 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">Form Builder: {form.name}</h1>
          <Button variant="primary" size="sm" isDisabled={saving} onPress={() => void saveForm()}>
            <Save className="h-4 w-4 me-1.5" /> Save Form
          </Button>
        </div>

        <Card className="nb-glow-card">
          <Card.Content className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Form Title</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="flex items-end pb-1">
              <Switch isSelected={form.isOpen} onChange={(isOpen) => setForm({ ...form, isOpen })}>
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  Accepting Responses
                </Switch.Content>
              </Switch>
            </div>
            <div className="sm:col-span-2">
              <Label>Description</Label>
              <TextArea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div>
              <Label>Submissions Log Channel</Label>
              <SingleChannelPicker
                value={form.responseSettings?.logChannelId}
                onChange={(logChannelId) =>
                  setForm({ ...form, responseSettings: { ...form.responseSettings, logChannelId } })
                }
              />
            </div>
            <div>
              <Label>Quiz Passing Points</Label>
              <Input
                type="number"
                min={0}
                value={String(form.responseSettings?.passingPoints ?? 0)}
                onChange={(e) =>
                  setForm({
                    ...form,
                    responseSettings: { ...form.responseSettings, passingPoints: Number(e.target.value) || 0 },
                  })
                }
              />
            </div>
            <div>
              <Label>Add Role on Approval (Optional)</Label>
              <SingleRolePicker
                value={form.approvalActions?.[0]?.roleId}
                onChange={(roleId) =>
                  setForm({
                    ...form,
                    approvalActions: roleId ? [{ type: 'add_role', roleId }] : [],
                  })
                }
              />
            </div>
          </Card.Content>
        </Card>

        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Questions ({form.questions.length}/50)</h2>
          {form.questions.length < 50 && (
            <Button
              size="sm"
              variant="primary"
              onPress={() =>
                setForm({
                  ...form,
                  questions: [
                    ...form.questions,
                    {
                      id: `q_${Date.now()}`,
                      pageIndex: 0,
                      type: 'short_answer',
                      title: 'New Question',
                      required: true,
                      validationRule: 'none',
                    },
                  ],
                })
              }
            >
              <Plus className="h-3.5 w-3.5 me-1" /> Add Question
            </Button>
          )}
        </div>

        <div className="space-y-3">
          {form.questions.map((q, idx) => (
            <Card key={q.id} className="nb-glow-card">
              <Card.Content className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Input
                    className="sm:col-span-2"
                    value={q.title}
                    onChange={(e) => {
                      const copy = [...form.questions];
                      copy[idx] = { ...q, title: e.target.value };
                      setForm({ ...form, questions: copy });
                    }}
                  />
                  <select
                    value={q.type}
                    onChange={(e) => {
                      const copy = [...form.questions];
                      copy[idx] = { ...q, type: e.target.value };
                      setForm({ ...form, questions: copy });
                    }}
                    className="rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                  >
                    <option value="short_answer">Short Answer</option>
                    <option value="long_answer">Paragraph</option>
                    <option value="dropdown">Dropdown</option>
                    <option value="multiple_choice">Multiple Choice</option>
                    <option value="checkboxes">Checkboxes</option>
                    <option value="linear_scale">Linear Scale</option>
                    <option value="info_box">Info Box</option>
                    <option value="warning_box">Warning Box</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <Switch
                      isSelected={q.required}
                      onChange={(required) => {
                        const copy = [...form.questions];
                        copy[idx] = { ...q, required };
                        setForm({ ...form, questions: copy });
                      }}
                    >
                      <Switch.Content>
                        <Switch.Control>
                          <Switch.Thumb />
                        </Switch.Control>
                        Required
                      </Switch.Content>
                    </Switch>
                    <select
                      aria-label="Validation rule"
                      value={q.validationRule ?? 'none'}
                      onChange={(e) => {
                        const copy = [...form.questions];
                        copy[idx] = { ...q, validationRule: e.target.value as FormValidationRule };
                        setForm({ ...form, questions: copy });
                      }}
                      className="rounded-lg border border-field-border bg-field-background px-2 py-1 text-xs"
                    >
                      <option value="none">No Validation</option>
                      <option value="discord_id">Discord ID</option>
                      <option value="whole_number">Whole Number</option>
                      <option value="decimal_number">Decimal Number</option>
                      <option value="url">HTTP(S) URL</option>
                      <option value="letters_only">Letters Only</option>
                    </select>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    isIconOnly
                    onPress={() => setForm({ ...form, questions: form.questions.filter((_, i) => i !== idx) })}
                  >
                    <Trash2 className="h-4 w-4 text-red-400" />
                  </Button>
                </div>
              </Card.Content>
            </Card>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
