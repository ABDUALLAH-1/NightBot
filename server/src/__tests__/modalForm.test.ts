import { ComponentType, type ModalSubmitInteraction } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { buildModal, readModal, type ModalField } from '../bot/modalForm.js';

const field = (over: Partial<ModalField>): ModalField => ({
  id: 'f1',
  type: 'short',
  label: 'Question',
  required: true,
  ...over,
});
const options = (n: number) => Array.from({ length: n }, (_, i) => `Option ${i + 1}`);
type Json = { title: string; components: Array<{ label: string; component: Record<string, unknown> }> };
const build = (fields: ModalField[], prefill?: string) =>
  buildModal('nb_x', 'Title', fields, prefill).toJSON() as unknown as Json;
const kind = (f: ModalField) => build([f]).components[0]!.component.type;

describe('pop-up forms', () => {
  it.each([
    ['short', {}, ComponentType.TextInput],
    ['paragraph', {}, ComponentType.TextInput],
    ['dropdown', { options: options(3) }, ComponentType.StringSelect],
    ['radio', { options: options(3) }, ComponentType.RadioGroup],
    ['checkbox', { options: options(3) }, ComponentType.CheckboxGroup],
    ['file_upload', {}, ComponentType.FileUpload],
  ] as const)('%s fields use the matching Discord control', (type, over, expected) => {
    expect(kind(field({ type, ...over }))).toBe(expected);
  });

  it('choices beyond what radio buttons and checkboxes allow become a dropdown', () => {
    expect(kind(field({ type: 'radio', options: options(11) }))).toBe(ComponentType.StringSelect);
    expect(kind(field({ type: 'radio', options: options(1) }))).toBe(ComponentType.StringSelect);
    const many = build([field({ type: 'checkbox', options: options(12) })]).components[0]!.component;
    expect(many).toMatchObject({ type: ComponentType.StringSelect, max_values: 12 });
  });

  it('a choice field with no choices becomes a text box instead of breaking the form', () => {
    expect(kind(field({ type: 'dropdown', options: [] }))).toBe(ComponentType.TextInput);
  });

  it("fits long names and too many fields into Discord's limits", () => {
    const json = buildModal(
      'nb_x',
      'T'.repeat(100),
      Array.from({ length: 8 }, (_, i) => field({ id: `f${i}`, label: 'L'.repeat(100) }))
    ).toJSON() as unknown as Json;
    expect(json.title).toHaveLength(45);
    expect(json.components).toHaveLength(5);
    expect(json.components[0]!.label).toHaveLength(45);
  });

  it('puts text the member already typed into the first text box', () => {
    const json = build(
      [field({ id: 'a', type: 'radio', options: options(2) }), field({ id: 'b', type: 'paragraph' })],
      'my idea'
    );
    expect(json.components[1]!.component.value).toBe('my idea');
  });

  it('reads every kind of answer back as text', () => {
    const fields = [
      field({ id: 'a', type: 'short', label: 'Name' }),
      field({ id: 'b', type: 'dropdown', label: 'Pick', options: ['Red', 'Blue'] }),
      field({ id: 'c', type: 'checkbox', label: 'Many', options: ['X', 'Y', 'Z'] }),
      field({ id: 'd', type: 'radio', label: 'One', options: ['Yes', 'No'] }),
      field({ id: 'e', type: 'file_upload', label: 'Files' }),
    ];
    const submitted = {
      getTextInputValue: () => ' Sam ',
      getStringSelectValues: () => ['1'],
      getCheckboxGroup: () => ['0', '2'],
      getRadioGroup: () => '1',
      getUploadedFiles: () => new Map([['1', { name: 'a.png', url: 'https://cdn.test/a.png' }]]),
    } as unknown as ModalSubmitInteraction['fields'];

    const { answers, files } = readModal(fields, submitted);
    expect(answers).toEqual([
      { label: 'Name', answer: 'Sam', choices: [] },
      { label: 'Pick', answer: 'Blue', choices: ['Blue'] },
      { label: 'Many', answer: 'X, Z', choices: ['X', 'Z'] },
      { label: 'One', answer: 'No', choices: ['No'] },
      { label: 'Files', answer: 'a.png', choices: [] },
    ]);
    expect(files).toEqual([{ name: 'a.png', url: 'https://cdn.test/a.png' }]);
  });
});
