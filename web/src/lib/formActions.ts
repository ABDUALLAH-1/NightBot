import type { FormDefinition } from '@nightbot/shared';

type FormActions = FormDefinition['approvalActions'];

/** What happens after a decision, as one set of fields instead of a list of actions. */
export interface FormActionsDraft {
  addRoles: string[];
  removeRoles: string[];
  dm: string;
  channelId: string | undefined;
  channelMessage: string;
}

export function readFormActions(actions: FormActions): FormActionsDraft {
  const find = (type: FormActions[number]['type']) => actions.find((a) => a.type === type);
  return {
    addRoles: find('add_roles')?.roleIds ?? [],
    removeRoles: find('remove_roles')?.roleIds ?? [],
    dm: find('send_dm')?.message ?? '',
    channelId: find('send_message')?.channelId,
    channelMessage: find('send_message')?.message ?? '',
  };
}

export function writeFormActions(draft: FormActionsDraft): FormActions {
  const actions: FormActions = [];
  if (draft.addRoles.length > 0) actions.push({ type: 'add_roles', roleIds: draft.addRoles });
  if (draft.removeRoles.length > 0) actions.push({ type: 'remove_roles', roleIds: draft.removeRoles });
  if (draft.dm) actions.push({ type: 'send_dm', message: draft.dm });
  if (draft.channelId && draft.channelMessage) {
    actions.push({ type: 'send_message', channelId: draft.channelId, message: draft.channelMessage });
  }
  return actions;
}
