import {
  CheckboxGroupBuilder,
  FileUploadBuilder,
  LabelBuilder,
  ModalBuilder,
  RadioGroupBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ModalSubmitInteraction,
} from 'discord.js';

export interface ModalField {
  id: string;
  type: 'short' | 'paragraph' | 'dropdown' | 'checkbox' | 'radio' | 'file_upload';
  label: string;
  placeholder?: string;
  required: boolean;
  allowMultiple?: boolean;
  options?: string[];
}

export interface ModalAnswer {
  label: string;
  answer: string;
  /** The options picked, for choice fields. */
  choices: string[];
}

export interface ModalFile {
  name: string;
  url: string;
}

const MAX_FIELDS = 5;
const MAX_TITLE = 45;
const MAX_CHOICE_BUTTONS = 10;

type Control = 'text' | 'select' | 'radio' | 'checkbox' | 'file';

/** The Discord control for a field. Radio buttons need 2-10 options and checkboxes 1-10; others use a dropdown. */
function controlFor(field: ModalField): Control {
  if (field.type === 'file_upload') return 'file';
  if (field.type === 'short' || field.type === 'paragraph') return 'text';
  const count = field.options?.length ?? 0;
  if (count === 0) return 'text';
  if (field.type === 'radio' && count >= 2 && count <= MAX_CHOICE_BUTTONS) return 'radio';
  if (field.type === 'checkbox' && count <= MAX_CHOICE_BUTTONS) return 'checkbox';
  return 'select';
}

/** Options are sent by position, so two equal or very long option names cannot clash. */
const choices = (field: ModalField) =>
  (field.options ?? []).slice(0, 25).map((label, i) => ({ label: label.slice(0, 100) || '-', value: String(i) }));

export function buildModal(customId: string, title: string, fields: ModalField[], prefill = ''): ModalBuilder {
  const modal = new ModalBuilder().setCustomId(customId).setTitle((title || 'Form').slice(0, MAX_TITLE));
  let remainingPrefill = prefill;

  for (const field of fields.slice(0, MAX_FIELDS)) {
    const label = new LabelBuilder().setLabel((field.label || 'Answer').slice(0, MAX_TITLE));
    const control = controlFor(field);

    if (control === 'text') {
      const input = new TextInputBuilder()
        .setCustomId(field.id)
        .setStyle(field.type === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short)
        .setMaxLength(field.type === 'paragraph' ? 2000 : 300)
        .setRequired(field.required);
      if (field.placeholder) input.setPlaceholder(field.placeholder.slice(0, 100));
      if (remainingPrefill) {
        input.setValue(remainingPrefill.slice(0, field.type === 'paragraph' ? 2000 : 300));
        remainingPrefill = '';
      }
      label.setTextInputComponent(input);
    } else if (control === 'file') {
      label.setFileUploadComponent(
        new FileUploadBuilder().setCustomId(field.id).setRequired(field.required).setMaxValues(5)
      );
    } else if (control === 'radio') {
      label.setRadioGroupComponent(
        new RadioGroupBuilder()
          .setCustomId(field.id)
          .setRequired(field.required)
          .addOptions(...choices(field))
      );
    } else if (control === 'checkbox') {
      label.setCheckboxGroupComponent(
        new CheckboxGroupBuilder()
          .setCustomId(field.id)
          .setRequired(field.required)
          .addOptions(...choices(field))
      );
    } else {
      const list = choices(field);
      const many = field.type === 'checkbox' || field.allowMultiple;
      const select = new StringSelectMenuBuilder()
        .setCustomId(field.id)
        .setRequired(field.required)
        .setMinValues(field.required ? 1 : 0)
        .setMaxValues(many ? list.length : 1)
        .addOptions(...list);
      if (field.placeholder) select.setPlaceholder(field.placeholder.slice(0, 100));
      label.setStringSelectMenuComponent(select);
    }
    modal.addLabelComponents(label);
  }
  return modal;
}

export function readModal(
  fields: ModalField[],
  submitted: ModalSubmitInteraction['fields']
): { answers: ModalAnswer[]; files: ModalFile[] } {
  const files: ModalFile[] = [];
  const answers = fields.slice(0, MAX_FIELDS).map((field): ModalAnswer => {
    const picked = (values: readonly string[]) =>
      values.map((v) => field.options?.[Number(v)]).filter((v): v is string => v !== undefined);
    const answered = (list: string[]) => ({ label: field.label, answer: list.join(', '), choices: list });

    switch (controlFor(field)) {
      case 'text':
        return { label: field.label, answer: submitted.getTextInputValue(field.id).trim(), choices: [] };
      case 'select':
        return answered(picked(submitted.getStringSelectValues(field.id)));
      case 'checkbox':
        return answered(picked(submitted.getCheckboxGroup(field.id)));
      case 'radio': {
        const value = submitted.getRadioGroup(field.id);
        return answered(value === null ? [] : picked([value]));
      }
      case 'file': {
        const uploaded = [...(submitted.getUploadedFiles(field.id)?.values() ?? [])];
        files.push(...uploaded.map((f) => ({ name: f.name, url: f.url })));
        return { label: field.label, answer: uploaded.map((f) => f.name).join(', '), choices: [] };
      }
    }
  });
  return { answers, files };
}
