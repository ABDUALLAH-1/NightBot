import React from 'react';
import { Input, Label, TextArea } from '@heroui/react';
import { AlertTriangle, Info, OctagonAlert } from 'lucide-react';
import { allowsSeveral, isBoxQuestion } from '@nightbot/shared';
import type { EditableQuestion } from '../../lib/formDraft.js';
import { tx } from '../../i18n/tx.js';

export type Answer = string | string[];

const BOX = {
  info_box: { icon: Info, className: 'border-blue-500/30 bg-blue-500/10 text-blue-200' },
  warning_box: { icon: AlertTriangle, className: 'border-amber-500/30 bg-amber-500/10 text-amber-200' },
  danger_box: { icon: OctagonAlert, className: 'border-red-500/30 bg-red-500/10 text-red-200' },
} as const;

function Choices(props: {
  question: EditableQuestion;
  options: string[];
  value: Answer;
  onChange: (v: Answer) => void;
}) {
  const { question, options, value, onChange } = props;
  const several = allowsSeveral(question);
  const picked = Array.isArray(value) ? value : value ? [value] : [];
  return (
    <div className="space-y-1.5">
      {options.map((option) => (
        <label key={option} className="flex cursor-pointer items-center gap-2.5 text-sm">
          <input
            type={several ? 'checkbox' : 'radio'}
            name={question.id}
            className="h-4 w-4 accent-[var(--accent)]"
            // The browser cannot require "at least one checkbox"; the server checks that.
            required={!several && question.required}
            checked={picked.includes(option)}
            onChange={(e) => {
              if (!several) onChange(option);
              else onChange(e.target.checked ? [...picked, option] : picked.filter((p) => p !== option));
            }}
          />
          {option}
        </label>
      ))}
    </div>
  );
}

function Scale({
  question: q,
  value,
  onChange,
}: {
  question: EditableQuestion;
  value: Answer;
  onChange: (v: string) => void;
}) {
  const min = q.scaleMin ?? 1;
  const max = Math.max(min, q.scaleMax ?? 5);
  const steps = Array.from({ length: max - min + 1 }, (_, i) => String(min + i));
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      {q.scaleMinLabel && <span className="text-muted">{q.scaleMinLabel}</span>}
      {steps.map((step) => (
        <label key={step} className="flex cursor-pointer flex-col items-center gap-1">
          <input
            type="radio"
            name={q.id}
            className="h-4 w-4 accent-[var(--accent)]"
            required={q.required}
            checked={value === step}
            onChange={() => onChange(step)}
          />
          {step}
        </label>
      ))}
      {q.scaleMaxLabel && <span className="text-muted">{q.scaleMaxLabel}</span>}
    </div>
  );
}

/** One question on a public form or ban appeal page. */
export function QuestionInput(props: { question: EditableQuestion; value: Answer; onChange: (next: Answer) => void }) {
  const { question: q, value, onChange } = props;
  const text = Array.isArray(value) ? value.join(', ') : value;

  if (isBoxQuestion(q.type)) {
    const box = BOX[q.type as keyof typeof BOX];
    return (
      <div className={`flex gap-3 rounded-xl border p-3 text-sm ${box.className}`}>
        <box.icon className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-medium">{q.title}</p>
          {q.description && <p className="mt-1 whitespace-pre-line">{q.description}</p>}
        </div>
      </div>
    );
  }

  const id = `question-${q.id}`;
  const field = () => {
    switch (q.type) {
      case 'paragraph':
      case 'long_answer':
        return (
          <TextArea id={id} required={q.required} rows={4} value={text} onChange={(e) => onChange(e.target.value)} />
        );
      case 'multiple_choice':
      case 'checkboxes':
        return <Choices question={q} options={q.options ?? []} value={value} onChange={onChange} />;
      case 'dropdown':
        return (
          <select
            id={id}
            required={q.required}
            value={text}
            onChange={(e) => onChange(e.target.value)}
            className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
          >
            <option value="">{tx('Choose...')}</option>
            {(q.options ?? []).map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        );
      case 'linear_scale':
        return <Scale question={q} value={value} onChange={onChange} />;
      default: {
        const type = q.type === 'date' || q.type === 'time' ? q.type : 'text';
        return (
          <Input id={id} type={type} required={q.required} value={text} onChange={(e) => onChange(e.target.value)} />
        );
      }
    }
  };

  const grouped = q.type === 'multiple_choice' || q.type === 'checkboxes' || q.type === 'linear_scale';
  const title = (
    <>
      {q.title}
      {q.required && <span className="ms-1 text-red-400">*</span>}
    </>
  );
  const hint = q.description && <p className="whitespace-pre-line text-xs text-muted">{q.description}</p>;

  return grouped ? (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{title}</legend>
      {hint}
      {field()}
    </fieldset>
  ) : (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{title}</Label>
      {hint}
      {field()}
    </div>
  );
}
