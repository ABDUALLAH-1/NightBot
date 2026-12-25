import { isChoiceQuestion, type FormDefinition, type FormQuestion } from '@nightbot/shared';
import { tx } from '../i18n/tx.js';

/** The parts of a question that Forms and Ban Appeals share. */
export interface EditableQuestion {
  id: string;
  type: string;
  title: string;
  description?: string;
  required?: boolean;
  options?: string[];
  allowMultiple?: boolean;
  scaleMin?: number;
  scaleMax?: number;
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
}

export function newQuestion(id: string): FormQuestion {
  return { id, pageId: 'page_1', type: 'short_answer', title: tx('New Question'), required: true };
}

/** Switches a question to another type, keeping only the settings that type uses. */
export function withType<Q extends EditableQuestion, T extends Q['type']>(question: Q, type: T): Q {
  const next: Q = { ...question, type };
  if (isChoiceQuestion(type))
    next.options ??= [tx('Option {number}', { number: 1 }), tx('Option {number}', { number: 2 })];
  else delete next.options;
  if (type === 'checkboxes') next.allowMultiple ??= true;
  else delete next.allowMultiple;
  if (type === 'linear_scale') {
    next.scaleMin ??= 1;
    next.scaleMax ??= 5;
  } else {
    delete next.scaleMin;
    delete next.scaleMax;
    delete next.scaleMinLabel;
    delete next.scaleMaxLabel;
  }
  return next;
}

export function newForm(): Pick<FormDefinition, 'name' | 'description' | 'isOpen' | 'questions'> {
  return {
    name: tx('Staff Application'),
    description: tx('Apply to join our server moderation team.'),
    isOpen: false,
    questions: [
      { ...newQuestion('q1'), title: tx('What is your age and time zone?') },
      { ...newQuestion('q2'), type: 'paragraph', title: tx('Why would you like to help moderate this community?') },
    ],
  };
}
