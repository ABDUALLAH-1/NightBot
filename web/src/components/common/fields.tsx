import React, { useId, useState } from 'react';
import { Input, Label, Switch } from '@heroui/react';
import { DURATION_UNIT_MS, joinDuration, splitDuration, type DurationUnit } from '../../lib/duration.js';
import { tx } from '../../i18n/tx.js';

const SELECT_CLASS = 'w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm';

function Hint({ children }: { children?: React.ReactNode }) {
  return children ? <p className="mt-1 text-xs text-muted">{children}</p> : null;
}

export function SwitchField(props: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div>
      <Switch isSelected={props.value} onChange={props.onChange}>
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          {props.label}
        </Switch.Content>
      </Switch>
      <Hint>{props.hint}</Hint>
    </div>
  );
}

export function TextField(props: {
  label: string;
  hint?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  maxLength?: number;
}) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id}>{props.label}</Label>
      <Input
        id={id}
        value={props.value}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        onChange={(e) => props.onChange(e.target.value)}
      />
      <Hint>{props.hint}</Hint>
    </div>
  );
}

export function ColorField(props: { label: string; value: string; onChange: (next: string) => void }) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id}>{props.label}</Label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="color"
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          className="h-9 w-12 cursor-pointer rounded-lg border border-border bg-transparent"
        />
        <code className="text-xs text-muted">{props.value.toUpperCase()}</code>
      </div>
    </div>
  );
}

export function NumberField(props: {
  label: string;
  hint?: string;
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
}) {
  const id = useId();
  const { min = 0, max = Number.MAX_SAFE_INTEGER } = props;
  // Holds what is being typed, so "10" can be entered in a field whose minimum is 5.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div>
      <Label htmlFor={id}>{props.label}</Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={props.max}
        value={draft ?? String(props.value)}
        onChange={(e) => {
          setDraft(e.target.value);
          const next = Number(e.target.value);
          if (e.target.value !== '' && next >= min && next <= max) props.onChange(next);
        }}
        onBlur={() => setDraft(null)}
      />
      <Hint>{props.hint}</Hint>
    </div>
  );
}

export function SelectField<T extends string>(props: {
  label: string;
  hint?: string;
  value: T;
  onChange: (next: T) => void;
  options: ReadonlyArray<readonly [value: T, label: string]>;
}) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id}>{props.label}</Label>
      <select
        id={id}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value as T)}
        className={SELECT_CLASS}
      >
        {props.options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <Hint>{props.hint}</Hint>
    </div>
  );
}

/** A length of time. Leaving it empty means "not set" (null). */
export function DurationField(props: {
  label: string;
  hint?: string;
  valueMs: number | null | undefined;
  onChange: (next: number | null) => void;
  placeholder?: string;
}) {
  const id = useId();
  const shown = splitDuration(props.valueMs);
  // Remembers the unit while the amount is empty.
  const [unit, setUnit] = useState<DurationUnit>(shown.unit);
  const activeUnit = shown.value === null || props.valueMs! % DURATION_UNIT_MS[unit] === 0 ? unit : shown.unit;
  const value = props.valueMs ? props.valueMs / DURATION_UNIT_MS[activeUnit] : '';

  return (
    <div>
      <Label htmlFor={id}>{props.label}</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          type="number"
          min={0}
          className="min-w-0 flex-1"
          placeholder={props.placeholder}
          value={String(value)}
          onChange={(e) => props.onChange(joinDuration(e.target.value, activeUnit))}
        />
        <select
          aria-label={tx('{label}: unit', { label: props.label })}
          value={activeUnit}
          onChange={(e) => {
            const next = e.target.value as DurationUnit;
            setUnit(next);
            if (value !== '') props.onChange(joinDuration(String(value), next));
          }}
          className="rounded-xl border border-field-border bg-field-background px-2 py-2 text-sm"
        >
          <option value="minutes">{tx('minutes')}</option>
          <option value="hours">{tx('hours')}</option>
          <option value="days">{tx('days')}</option>
        </select>
      </div>
      <Hint>{props.hint}</Hint>
    </div>
  );
}
