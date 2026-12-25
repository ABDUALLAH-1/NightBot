import { describe, expect, it, vi } from 'vitest';
import { requiredLevelFor } from '../bot/commands/dispatcher.js';
import { checkModerationTarget, memberMeetsLevel } from '../bot/commands/helpers.js';
import { pruneAutomodState } from '../bot/plugins/automodActions.js';
import { safeListener } from '../bot/safeListener.js';
import { isSafeRedirect } from '../api/routes/auth.js';
import { sanitizeAnswers, toPublicQuestions } from '../api/routes/forms.js';
import {
  collectRoleIds,
  containsMongoOperators,
  findRoleSafetyViolation,
  stripReserved,
  validateSectionPatch,
} from '../api/validation.js';
import { isPrivateAddress } from '../services/botProfileService.js';
import { DEFAULT_DEV_SESSION_SECRET, resolveSessionSecret } from '../config/env.js';

const GUILD_ID = '111111111111111111';
const OWNER_ID = '999999999999999999';
const BOT_ID = '888888888888888888';

function fakeMember(opts: { id: string; admin?: boolean; modPerm?: boolean; roleIds?: string[]; top?: number }) {
  const guild = {
    id: GUILD_ID,
    ownerId: OWNER_ID,
    client: { user: { id: BOT_ID } },
    members: { me: { roles: { highest: { position: 50 } } } },
  };
  return {
    id: opts.id,
    guild,
    permissions: {
      has: (flag: bigint) =>
        Boolean(opts.admin) || (Boolean(opts.modPerm) && (flag === 1n << 40n || flag === 1n << 2n)),
    },
    roles: {
      cache: {
        has: (r: string) => (opts.roleIds ?? []).includes(r),
        keys: () => (opts.roleIds ?? [])[Symbol.iterator](),
      },
      highest: { position: opts.top ?? 1 },
    },
  } as never;
}

const cfg = { moderation: { moderatorRoles: ['555555555555555555'] } } as never;

describe('command permission levels', () => {
  it('moderation and admin commands are not available to regular members', () => {
    const regular = fakeMember({ id: '222222222222222222' });
    expect(memberMeetsLevel(regular, cfg, 'everyone')).toBe(true);
    expect(memberMeetsLevel(regular, cfg, 'moderator')).toBe(false);
    expect(memberMeetsLevel(regular, cfg, 'admin')).toBe(false);
  });

  it('configured moderator roles and Discord mod permissions count as moderator, not admin', () => {
    const roleMod = fakeMember({ id: '222222222222222222', roleIds: ['555555555555555555'] });
    const permMod = fakeMember({ id: '222222222222222223', modPerm: true });
    expect(memberMeetsLevel(roleMod, cfg, 'moderator')).toBe(true);
    expect(memberMeetsLevel(permMod, cfg, 'moderator')).toBe(true);
    expect(memberMeetsLevel(roleMod, cfg, 'admin')).toBe(false);
  });

  it('admins pass every level', () => {
    const admin = fakeMember({ id: '222222222222222222', admin: true });
    expect(memberMeetsLevel(admin, cfg, 'admin')).toBe(true);
    expect(memberMeetsLevel(admin, cfg, 'moderator')).toBe(true);
  });

  it('"say" always needs at least a moderator', () => {
    expect(requiredLevelFor('say', 'everyone')).toBe('moderator');
    expect(requiredLevelFor('say', 'admin')).toBe('admin');
    expect(requiredLevelFor('ban', 'moderator')).toBe('moderator');
    expect(requiredLevelFor('ping', 'everyone')).toBe('everyone');
  });
});

describe('moderation target hierarchy', () => {
  const mod = fakeMember({ id: '222222222222222222', modPerm: true, top: 10 });

  it('blocks self, owner and bot', () => {
    expect(checkModerationTarget(mod, null, '222222222222222222')?.text).toMatch(/yourself/);
    expect(checkModerationTarget(mod, null, OWNER_ID)?.text).toMatch(/owner/);
    expect(checkModerationTarget(mod, null, BOT_ID)?.text).toMatch(/itself/);
  });

  it('blocks targets at or above the moderator, allows lower ones and non-members', () => {
    const higher = fakeMember({ id: '333333333333333333', top: 10 });
    const lower = fakeMember({ id: '333333333333333334', top: 5 });
    expect(checkModerationTarget(mod, higher, '333333333333333333')?.text).toMatch(/equal to or above/);
    expect(checkModerationTarget(mod, lower, '333333333333333334')).toBeNull();
    expect(checkModerationTarget(mod, null, '333333333333333335')).toBeNull();
  });
});

describe('request body validation', () => {
  it('stripReserved removes guildId/_id/timestamps and $-operators', () => {
    expect(stripReserved({ guildId: 'x', _id: 'y', createdAt: 1, $where: 'z', name: 'ok' })).toEqual({ name: 'ok' });
    expect(stripReserved('not an object')).toEqual({});
  });

  it('detects Mongo operators at any depth', () => {
    expect(containsMongoOperators({ a: { b: [{ $gt: 1 }] } })).toBe(true);
    expect(containsMongoOperators({ a: { b: [{ c: 1 }] } })).toBe(false);
  });

  it('collects granting role ids but skips ignore/notify lists', () => {
    const ids = collectRoleIds({
      regularAutoroles: ['100000000000000001'],
      binds: [{ roleIds: ['100000000000000002'] }],
      ignoredRoles: ['100000000000000003'],
      notifyRoles: ['100000000000000004'],
      channelId: '100000000000000005',
    });
    expect([...ids].sort()).toEqual(['100000000000000001', '100000000000000002']);
  });

  it('role safety blocks admin roles and roles above a non-admin editor', () => {
    const roles = new Map<string, unknown>([
      [
        '100000000000000001',
        { id: '100000000000000001', name: 'Admin', position: 3, permissions: { has: () => true } },
      ],
      [
        '100000000000000002',
        { id: '100000000000000002', name: 'Helper', position: 8, permissions: { has: () => false } },
      ],
      [
        '100000000000000003',
        { id: '100000000000000003', name: 'Member', position: 2, permissions: { has: () => false } },
      ],
    ]);
    const guild = { id: GUILD_ID, roles: { cache: roles } } as never;
    const editor = { isOwner: false, isAdminOrManageGuild: false, highestRolePosition: 5 };
    expect(findRoleSafetyViolation(guild, editor, ['100000000000000001'])?.code).toBe('ROLE_SAFETY_ADMIN_ESCALATION');
    expect(findRoleSafetyViolation(guild, editor, ['100000000000000002'])?.code).toBe('ACTOR_ROLE_TOO_LOW');
    expect(findRoleSafetyViolation(guild, editor, ['100000000000000003'])).toBeNull();
    expect(
      findRoleSafetyViolation(guild, { ...editor, isAdminOrManageGuild: true }, ['100000000000000001'])
    ).toBeNull();
  });

  it('section patches only accept known keys with the right JSON type', () => {
    const shape = { dmOnWarn: false, ignoredRoles: [], repeatOffender: { enabled: false }, defaultBanDurationMs: null };
    expect(validateSectionPatch(shape, { dmOnWarn: true })).toBeNull();
    expect(validateSectionPatch(shape, { defaultBanDurationMs: 5000 })).toBeNull();
    expect(validateSectionPatch(shape, { hacked: 1 })?.error).toBe('UNKNOWN_FIELD');
    expect(validateSectionPatch(shape, { dmOnWarn: 'yes' })?.error).toBe('INVALID_FIELD_TYPE');
    expect(validateSectionPatch(shape, { ignoredRoles: 'x' })?.error).toBe('INVALID_FIELD_TYPE');
  });

  it('login redirects stay on this site', () => {
    expect(isSafeRedirect('/dashboard/1')).toBe(true);
    expect(isSafeRedirect('//evil.example')).toBe(false);
    expect(isSafeRedirect('/\\evil.example')).toBe(false);
    expect(isSafeRedirect('https://evil.example')).toBe(false);
  });
});

describe('public form portal', () => {
  it('never exposes quiz answers', () => {
    const out = toPublicQuestions([{ id: 'q1', title: 'Color', points: 5, correctAnswers: ['Blue'] }], true) as Array<
      Record<string, unknown>
    >;
    expect(out[0]).not.toHaveProperty('correctAnswers');
    expect(out[0]!.points).toBe(5);
    const hidden = toPublicQuestions([{ id: 'q1', points: 5, correctAnswers: ['Blue'] }], false) as Array<
      Record<string, unknown>
    >;
    expect(hidden[0]).not.toHaveProperty('points');
  });

  it('keeps only known answers and enforces required/limits', () => {
    const qs = [
      { id: 'a', type: 'short_answer', title: 'Name', required: true },
      { id: 'b', type: 'info_box', title: 'Info' },
    ];
    expect(sanitizeAnswers(qs, { a: 'Sam', junk: 'x' })).toEqual({ answers: { a: 'Sam' } });
    expect(sanitizeAnswers(qs, {})).toMatchObject({ error: 'REQUIRED_QUESTION_MISSING', questionId: 'a' });
    expect(sanitizeAnswers(qs, { a: 'x'.repeat(5000) })).toMatchObject({ error: 'ANSWER_TOO_LONG' });
    expect(sanitizeAnswers(qs, 'nope')).toMatchObject({ error: 'INVALID_ANSWERS' });
  });
});

describe('runtime hardening', () => {
  it('safeListener logs a rejected handler instead of crashing', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    safeListener('Test', async () => {
      throw new Error('boom');
    })();
    await new Promise((r) => setTimeout(r, 0));
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('prunes stale automod tracking entries', () => {
    const now = 1_000_000_000;
    const state = {
      userMessageTimestamps: new Map([
        ['old', [now - 20 * 60_000]],
        ['new', [now - 1000]],
      ]),
      recentChannelMessages: new Map([['c', [{ authorId: 'a', normalized: 'x', ts: now - 20 * 60_000 }]]]),
    };
    pruneAutomodState(state, now);
    expect([...state.userMessageTimestamps.keys()]).toEqual(['new']);
    expect(state.recentChannelMessages.size).toBe(0);
  });

  it('bot profile image fetch refuses private network addresses', () => {
    expect(isPrivateAddress('127.0.0.1')).toBe(true);
    expect(isPrivateAddress('10.1.2.3')).toBe(true);
    expect(isPrivateAddress('192.168.0.10')).toBe(true);
    expect(isPrivateAddress('169.254.169.254')).toBe(true);
    expect(isPrivateAddress('::1')).toBe(true);
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
  });

  it('production never runs on a missing or default session secret', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const prod = resolveSessionSecret(DEFAULT_DEV_SESSION_SECRET, 'production');
    expect(prod).not.toBe(DEFAULT_DEV_SESSION_SECRET);
    expect(prod.length).toBeGreaterThanOrEqual(64);
    expect(resolveSessionSecret('', 'production')).toBe(prod);
    const strong = 'x'.repeat(40);
    expect(resolveSessionSecret(strong, 'production')).toBe(strong);
    spy.mockRestore();
  });
});
