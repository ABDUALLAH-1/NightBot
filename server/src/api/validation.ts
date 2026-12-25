import { PermissionsBitField, type Guild } from 'discord.js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { GuildActor } from './middleware/auth.js';

const RESERVED_KEYS = new Set(['_id', 'id', 'guildId', '__v', 'createdAt', 'updatedAt']);
const MAX_BODY_JSON_BYTES = 256 * 1024;

export function isSnowflake(value: unknown): value is string {
  return typeof value === 'string' && /^\d{17,21}$/.test(value);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Returns a shallow copy of a request body without keys a client must never control
 * (ids, guildId, timestamps). Non-object bodies become {}.
 */
export function stripReserved(body: unknown, extraReserved: string[] = []): Record<string, unknown> {
  if (!isPlainObject(body)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (RESERVED_KEYS.has(k) || extraReserved.includes(k) || k.startsWith('$')) continue;
    out[k] = v;
  }
  return out;
}

export function jsonSize(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8');
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

export function isBodyTooLarge(value: unknown, maxBytes = MAX_BODY_JSON_BYTES): boolean {
  return jsonSize(value) > maxBytes;
}

/** True when `value` is an array of strings (optionally limited in length). */
export function isStringArray(value: unknown, maxItems = 500): value is string[] {
  return Array.isArray(value) && value.length <= maxItems && value.every((v) => typeof v === 'string');
}

export function isSnowflakeArray(value: unknown, maxItems = 500): value is string[] {
  return Array.isArray(value) && value.length <= maxItems && value.every((v) => isSnowflake(v));
}

/** Rejects Mongo operator injection: keys starting with "$" anywhere in a value. */
export function containsMongoOperators(value: unknown, depth = 0): boolean {
  if (depth > 20) return true;
  if (Array.isArray(value)) return value.some((v) => containsMongoOperators(v, depth + 1));
  if (isPlainObject(value)) {
    return Object.entries(value).some(([k, v]) => k.startsWith('$') || containsMongoOperators(v, depth + 1));
  }
  return false;
}

/**
 * Role lists that only filter, ping or exempt (they never make the bot give a role away),
 * so they are not subject to role-safety checks.
 */
const NON_GRANTING_ROLE_KEY = /(ignored|exempt|notify|alert|blocked|vip|required|allowed|excluded|mention|ping|staff)/i;

/**
 * Collects every snowflake found under keys whose name mentions "role" and that can make the bot
 * hand a role out (roleId, roles, moderatorRoles, regularAutoroles, binds[].roleIds, ...).
 */
export function collectRoleIds(value: unknown, underRoleKey = false, depth = 0, out = new Set<string>()): Set<string> {
  if (depth > 20) return out;
  if (typeof value === 'string') {
    if (underRoleKey && isSnowflake(value)) out.add(value);
    return out;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectRoleIds(v, underRoleKey, depth + 1, out);
    return out;
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (NON_GRANTING_ROLE_KEY.test(k)) continue;
      const roleKey = underRoleKey || /role/i.test(k);
      collectRoleIds(v, roleKey, depth + 1, out);
    }
  }
  return out;
}

export interface RoleSafetyViolation {
  code: 'ROLE_SAFETY_ADMIN_ESCALATION' | 'ACTOR_ROLE_TOO_LOW';
  roleId: string;
  message: string;
}

/**
 * A dashboard user may only configure the bot to hand out roles they could manage themselves:
 * - roles with Administrator / Manage Server need a Discord admin (or the owner);
 * - non-admins can only reference roles below their own highest role.
 */
export function findRoleSafetyViolation(
  guild: Guild,
  actor: Pick<GuildActor, 'isOwner' | 'isAdminOrManageGuild' | 'highestRolePosition'>,
  roleIds: Iterable<string>
): RoleSafetyViolation | null {
  if (actor.isOwner) return null;
  for (const roleId of roleIds) {
    const role = guild.roles.cache.get(roleId);
    if (!role || role.id === guild.id) continue;
    const dangerous =
      role.permissions.has(PermissionsBitField.Flags.Administrator) ||
      role.permissions.has(PermissionsBitField.Flags.ManageGuild);
    if (dangerous && !actor.isAdminOrManageGuild) {
      return {
        code: 'ROLE_SAFETY_ADMIN_ESCALATION',
        roleId,
        message: `Role "${role.name}" has Administrator/Manage Server permissions. Only server administrators can configure it.`,
      };
    }
    if (!actor.isAdminOrManageGuild && role.position >= actor.highestRolePosition) {
      return {
        code: 'ACTOR_ROLE_TOO_LOW',
        roleId,
        message: `Role "${role.name}" is at or above your highest role.`,
      };
    }
  }
  return null;
}

/** Sends a 400 with the role-safety problem and returns true when the body references unsafe roles. */
export function rejectUnsafeRoles(req: FastifyRequest, reply: FastifyReply, value: unknown): boolean {
  const actor = req.guildActor;
  if (!actor) return false;
  const violation = findRoleSafetyViolation(actor.guild, actor, collectRoleIds(value));
  if (!violation) return false;
  void reply.code(400).send({ error: violation.code, roleId: violation.roleId, message: violation.message });
  return true;
}

/** Channel id must exist in the given guild (never another server's channel). */
export function isGuildChannel(guild: Guild, channelId: unknown): channelId is string {
  return isSnowflake(channelId) && guild.channels.cache.has(channelId);
}

export type SectionShapeError = { error: string; field?: string; message: string };

type OptionalFieldKind = 'snowflake' | 'text';

/**
 * Settings with no default value. A server that never set them has no such key stored, so they are
 * listed here: without this, the first save of e.g. the Starboard channel would look like an unknown field.
 */
export const OPTIONAL_SECTION_FIELDS: Record<string, Record<string, OptionalFieldKind>> = {
  automod: { logChannelId: 'snowflake' },
  autoPunish: {},
  autoSlowmode: {},
  banAppeal: { vanitySlug: 'text', logChannelId: 'snowflake' },
  joinVerification: { channelId: 'snowflake', verifiedRoleId: 'snowflake', logChannelId: 'snowflake' },
  logging: { defaultChannelId: 'snowflake' },
  moderation: { modlogChannelId: 'snowflake', mutedRoleId: 'snowflake' },
  report: { queueChannelId: 'snowflake' },
  roblox: {
    verifiedRoleId: 'snowflake',
    unverifiedRoleId: 'snowflake',
    verificationChannelId: 'snowflake',
    verificationLogChannelId: 'snowflake',
  },
  security: { logChannelId: 'snowflake' },
  birthdays: { channelId: 'snowflake', roleId: 'snowflake' },
  giveaways: {},
  nightNews: {},
  inviteTracker: { logChannelId: 'snowflake' },
  levels: {},
  voice: {},
  socialAlerts: {},
  starboard: { channelId: 'snowflake' },
  tickets: { transcriptChannelId: 'snowflake' },
  suggestions: { channelId: 'snowflake', defaultBoardColumnId: 'text' },
  welcome: {},
};

/**
 * Light structural validation for plugin config sections stored as Mixed: only known top-level keys
 * are accepted and each value must keep the JSON type of the default (or of its optional field kind).
 */
export function validateSectionPatch(
  shape: Record<string, unknown>,
  body: Record<string, unknown>,
  optional: Record<string, OptionalFieldKind> = {}
): SectionShapeError | null {
  for (const [key, value] of Object.entries(body)) {
    const kind = Object.hasOwn(optional, key) ? optional[key] : undefined;
    if (kind) {
      if (value === null || value === '') continue; // cleared
      const valid = kind === 'snowflake' ? isSnowflake(value) : typeof value === 'string' && value.length <= 200;
      if (!valid) {
        const wanted = kind === 'snowflake' ? 'a channel or role from this server' : 'a short text';
        return { error: 'INVALID_FIELD_TYPE', field: key, message: `"${key}" must be ${wanted}.` };
      }
      continue;
    }
    if (!Object.hasOwn(shape, key)) {
      return { error: 'UNKNOWN_FIELD', field: key, message: `Unknown setting "${key}".` };
    }
    const expected = shape[key];
    if (expected === null || expected === undefined) continue; // nullable/any
    if (value === null) continue;
    if (Array.isArray(expected)) {
      if (!Array.isArray(value))
        return { error: 'INVALID_FIELD_TYPE', field: key, message: `"${key}" must be a list.` };
      continue;
    }
    if (isPlainObject(expected)) {
      if (!isPlainObject(value))
        return { error: 'INVALID_FIELD_TYPE', field: key, message: `"${key}" must be an object.` };
      continue;
    }
    if (typeof expected !== typeof value) {
      return { error: 'INVALID_FIELD_TYPE', field: key, message: `"${key}" must be a ${typeof expected}.` };
    }
  }
  return null;
}

/** Merges a validated patch into the stored section. Clearing an optional field removes it. */
export function applySectionPatch(
  existing: Record<string, unknown>,
  body: Record<string, unknown>,
  optional: Record<string, OptionalFieldKind> = {}
): Record<string, unknown> {
  const merged = { ...existing, ...body };
  for (const key of Object.keys(optional)) {
    if (merged[key] === null || merged[key] === '') delete merged[key];
  }
  return merged;
}
