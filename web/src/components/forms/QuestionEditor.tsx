import React from 'react';
import { Button, Card, Label } from '@heroui/react';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { isBoxQuestion, isChoiceQuestion } from '@nightbot/shared';
import { withType, type EditableQuestion } from '../../lib/formDraft.js';
import { NumberField, SelectField, SwitchField, TextField } from '../common/fields.js';
import { TagInput } from '../common/TagInput.js';
import { tx, txListed } from '../../i18n/tx.js';

/** Edits a list of questions. `extras` adds settings only one of the pages has, such as quiz points. */
export function QuestionEditor<Q extends EditableQuestion>(props: {
  questions: Q[];
  types: ReadonlyArray<{ type: string; label: string }>;
  onChange: (next: Q[]) => void;
  extras?: (question: Q, update: (patch: Partial<Q>) => void) => React.ReactNode;
}) {
  const { questions, types, onChange, extras } = props;
  const move = (from: number, to: number) => {
    const next = [...questions];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    onChange(next);
  };

  return (
    <div className="space-y-3">
      {questions.map((q, idx) => {
        const replace = (next: Q) => onChange(questions.map((old, i) => (i === idx ? next : old)));
        const update = (patch: Partial<Q>) => replace({ ...q, ...patch });
        const shared = (patch: Partial<EditableQuestion>) => update(patch as Partial<Q>);
        const isBox = isBoxQuestion(q.type);

        return (
          <Card key={q.id} className="nb-glow-card">
            <Card.Content className="space-y-3">
              <div className="grid items-end gap-3 sm:grid-cols-[2fr_1fr_auto]">
                <TextField
                  label={isBox ? tx('Heading') : tx('Question')}
                  maxLength={500}
                  value={q.title}
                  onChange={(title) => shared({ title })}
                />
                <SelectField
                  label={tx('Type')}
                  value={q.type}
                  options={types.map((t) => [t.type, txListed(t.label)] as const)}
                  onChange={(type) => replace(withType(q, type as Q['type']))}
                />
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    isIconOnly
                    aria-label={tx('Move up')}
                    isDisabled={idx === 0}
                    onPress={() => move(idx, idx - 1)}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    isIconOnly
                    aria-label={tx('Move down')}
                    isDisabled={idx === questions.length - 1}
                    onPress={() => move(idx, idx + 1)}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    isIconOnly
                    aria-label={tx('Remove {title}', { title: q.title })}
                    onPress={() => onChange(questions.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="h-4 w-4 text-red-400" />
                  </Button>
                </div>
              </div>

              <TextField
                label={isBox ? tx('Text') : tx('Extra Explanation (Optional)')}
                maxLength={1000}
                value={q.description ?? ''}
                onChange={(description) => shared({ description })}
              />

              {isChoiceQuestion(q.type) && (
                <div>
                  <Label>{tx('Choices')}</Label>
                  <TagInput values={q.options ?? []} maxItems={25} onChange={(options) => shared({ options })} />
                </div>
              )}

              {q.type === 'linear_scale' && (
                <div className="grid gap-3 sm:grid-cols-4">
                  <NumberField
                    label={tx('From')}
                    max={10}
                    value={q.scaleMin ?? 1}
                    onChange={(scaleMin) => shared({ scaleMin })}
                  />
                  <NumberField
                    label={tx('To')}
                    min={1}
                    max={10}
                    value={q.scaleMax ?? 5}
                    onChange={(scaleMax) => shared({ scaleMax })}
                  />
                  <TextField
                    label={tx('Low End Label')}
                    maxLength={64}
                    value={q.scaleMinLabel ?? ''}
                    onChange={(scaleMinLabel) => shared({ scaleMinLabel })}
                  />
                  <TextField
                    label={tx('High End Label')}
                    maxLength={64}
                    value={q.scaleMaxLabel ?? ''}
                    onChange={(scaleMaxLabel) => shared({ scaleMaxLabel })}
                  />
                </div>
              )}

              {!isBox && (
                <SwitchField
                  label={tx('Required')}
                  value={Boolean(q.required)}
                  onChange={(required) => shared({ required })}
                />
              )}
              {!isBox && extras?.(q, update)}
            </Card.Content>
          </Card>
        );
      })}
    </div>
  );
}
