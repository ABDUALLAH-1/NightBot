import React from 'react';
import { Button, Label } from '@heroui/react';
import { Plus, Trash2 } from 'lucide-react';
import type { SuggestionsConfig } from '@nightbot/shared';
import { tx, txOptions } from '../../i18n/tx.js';
import { SelectField, SwitchField, TextField } from './fields.js';
import { TagInput } from './TagInput.js';

export type Question = SuggestionsConfig['modalFields'][number];

const FIELD_TYPES = [
  ['short', 'Short answer'],
  ['paragraph', 'Long answer'],
  ['dropdown', 'Dropdown'],
  ['radio', 'Pick one'],
  ['checkbox', 'Pick several'],
  ['file_upload', 'File upload'],
] as const;

const hasOptions = (type: Question['type']) => type === 'dropdown' || type === 'radio' || type === 'checkbox';

/** The questions of a Discord pop-up form. */
export function QuestionList({ questions, onChange }: { questions: Question[]; onChange: (next: Question[]) => void }) {
  const update = (idx: number, patch: Partial<Question>) =>
    onChange(questions.map((q, i) => (i === idx ? { ...q, ...patch } : q)));

  return (
    <>
      {questions.map((f, idx) => (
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
              onPress={() => onChange(questions.filter((_, i) => i !== idx))}
            >
              <Trash2 className="h-4 w-4 text-red-400" />
            </Button>
          </div>
        </div>
      ))}
    </>
  );
}

export function AddQuestionButton({
  questions,
  onChange,
  max,
}: {
  questions: Question[];
  onChange: (next: Question[]) => void;
  max: number;
}) {
  if (questions.length >= max) return null;
  return (
    <Button
      size="sm"
      variant="secondary"
      onPress={() =>
        onChange([...questions, { id: `f_${Date.now()}`, type: 'short', label: tx('New question'), required: false }])
      }
    >
      <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Question')}
    </Button>
  );
}
