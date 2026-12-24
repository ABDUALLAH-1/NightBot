import { describe, expect, it } from 'vitest';
import {
  APPEAL_QUESTION_TYPES,
  AUTO_REPLY_TRIGGERS,
  AUTOMOD_FILTERS,
  BUILT_IN_COMMANDS,
  CONTEXT_MENU_COMMANDS,
  FORM_QUESTION_TYPES,
  FORM_VALIDATION_RULES,
  FUN_COMMANDS,
  LOG_EVENT_GROUPS,
  LOG_EVENTS,
  PLUGINS_REGISTRY,
} from '../index.js';
import { SHARED_ARABIC } from '../i18n/ar.js';
import { createTranslator, fillText } from '../i18n/text.js';

const { translate, translateLoose } = createTranslator({
  'Muted {user} for {time}.': 'تم كتم {user} لمدة {time}.',
  'Role "{role}" is too high.': 'الرتبة "{role}" أعلى من اللازم.',
  '"{a}" must be a list.': 'يجب أن يكون "{a}" قائمة.',
  Save: 'حفظ',
});

describe('translating interface text', () => {
  it('fills in the values in both languages', () => {
    const vars = { user: '@sam', time: '1h' };
    expect(translate('en', 'Muted {user} for {time}.', vars)).toBe('Muted @sam for 1h.');
    expect(translate('ar', 'Muted {user} for {time}.', vars)).toBe('تم كتم @sam لمدة 1h.');
  });

  it('never fills in values that came from another value', () => {
    expect(fillText('{a} {b}', { a: '{b}', b: 'x' })).toBe('{b} x');
  });

  it('leaves placeholders it was given nothing for, such as message variables', () => {
    expect(translate('en', 'Save', {})).toBe('Save');
    expect(fillText('{user} joined {server.name}', { user: 'sam' })).toBe('sam joined {server.name}');
  });

  it('recognizes a finished text and keeps its values', () => {
    expect(translateLoose('ar', 'Role "Boss (1)" is too high.')).toBe('الرتبة "Boss (1)" أعلى من اللازم.');
    expect(translateLoose('ar', 'Save')).toBe('حفظ');
  });

  it('returns unknown text and English readers untouched', () => {
    expect(translateLoose('ar', 'My own words')).toBe('My own words');
    expect(translateLoose('en', 'Role "x" is too high.')).toBe('Role "x" is too high.');
  });
});

describe('Arabic for the shared lists', () => {
  const used = new Set<string>([
    ...PLUGINS_REGISTRY.flatMap((p) => [p.defaultName, p.defaultDescription]),
    ...[...BUILT_IN_COMMANDS, ...FUN_COMMANDS].map((c) => c.description),
    ...CONTEXT_MENU_COMMANDS.map((c) => c.defaultName),
    ...AUTOMOD_FILTERS.flatMap((f) => [f.label, f.desc]),
    ...LOG_EVENT_GROUPS.map((g) => g.label),
    ...LOG_EVENTS.flatMap((e) => [e.label, ...(e.subEvents ?? []).map((s) => s.label)]),
    ...AUTO_REPLY_TRIGGERS.flatMap((t) => [t.label, ...(t.placeholder ? [t.placeholder] : [])]),
    ...[...FORM_QUESTION_TYPES, ...APPEAL_QUESTION_TYPES, ...FORM_VALIDATION_RULES].map((t) => t.label),
  ]);

  it('covers every text, and nothing that no longer exists', () => {
    expect(Object.keys(SHARED_ARABIC).sort()).toEqual([...used].sort());
  });
});
