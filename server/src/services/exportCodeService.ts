import crypto from 'node:crypto';
import { CommandExportModel } from '../db/models/Automation.js';

export async function createCommandExport(
  sourceCommandId: string | undefined,
  payload: Record<string, unknown>
): Promise<string> {
  const code = `nb_${crypto.randomBytes(5).toString('hex')}`;
  await CommandExportModel.create({ code, sourceCommandId, payload });
  return code;
}

export async function resolveCommandExport(code: string): Promise<Record<string, unknown> | null> {
  const doc = await CommandExportModel.findOne({ code }).lean<{ payload: Record<string, unknown> } | null>();
  return doc?.payload ?? null;
}
