/** Question types for Forms and Ban Appeals. The editor, the public pages and the validation all read these. */
export const FORM_QUESTION_TYPES = [
  { type: 'short_answer', label: 'Short Answer' },
  { type: 'paragraph', label: 'Paragraph' },
  { type: 'multiple_choice', label: 'Multiple Choice (pick one)' },
  { type: 'checkboxes', label: 'Checkboxes (pick several)' },
  { type: 'dropdown', label: 'Dropdown' },
  { type: 'linear_scale', label: 'Scale' },
  { type: 'date', label: 'Date' },
  { type: 'time', label: 'Time' },
  { type: 'info_box', label: 'Info Box' },
  { type: 'warning_box', label: 'Warning Box' },
  { type: 'danger_box', label: 'Danger Box' },
] as const;
export type FormQuestionType = (typeof FORM_QUESTION_TYPES)[number]['type'];

export const APPEAL_QUESTION_TYPES = [
  { type: 'short_answer', label: 'Short Answer' },
  { type: 'long_answer', label: 'Long Answer' },
  { type: 'multiple_choice', label: 'Multiple Choice (pick one)' },
  { type: 'checkboxes', label: 'Checkboxes (pick several)' },
  { type: 'dropdown', label: 'Dropdown' },
  { type: 'linear_scale', label: 'Scale' },
  { type: 'info_box', label: 'Info Box' },
  { type: 'warning_box', label: 'Warning Box' },
  { type: 'danger_box', label: 'Danger Box' },
] as const;

export const FORM_VALIDATION_RULES = [
  { rule: 'none', label: 'Anything', needsText: false },
  { rule: 'discord_id', label: 'Discord ID', needsText: false },
  { rule: 'whole_number', label: 'Whole number', needsText: false },
  { rule: 'decimal_number', label: 'Number', needsText: false },
  { rule: 'positive_number', label: 'Number above 0', needsText: false },
  { rule: 'numbers_only', label: 'Digits only', needsText: false },
  { rule: 'letters_only', label: 'Letters only', needsText: false },
  { rule: 'letters_spaces_only', label: 'Letters and spaces', needsText: false },
  { rule: 'letters_numbers_only', label: 'Letters and digits', needsText: false },
  { rule: 'no_letters', label: 'No letters', needsText: false },
  { rule: 'no_numbers', label: 'No digits', needsText: false },
  { rule: 'url', label: 'Web link', needsText: false },
  { rule: 'contains_text', label: 'Contains...', needsText: true },
  { rule: 'not_contains_text', label: 'Does not contain...', needsText: true },
  { rule: 'starts_with', label: 'Starts with...', needsText: true },
  { rule: 'ends_with', label: 'Ends with...', needsText: true },
  { rule: 'exact_text', label: 'Is exactly...', needsText: true },
] as const;

const BOX_TYPES: readonly string[] = ['info_box', 'warning_box', 'danger_box'];
const CHOICE_TYPES: readonly string[] = ['multiple_choice', 'checkboxes', 'dropdown'];

/** Boxes only show text; they have no answer. */
export const isBoxQuestion = (type: string) => BOX_TYPES.includes(type);
export const isChoiceQuestion = (type: string) => CHOICE_TYPES.includes(type);
/** Whether the answer is a list. */
export const allowsSeveral = (q: { type: string; allowMultiple?: boolean }) =>
  q.type === 'checkboxes' && q.allowMultiple !== false;
