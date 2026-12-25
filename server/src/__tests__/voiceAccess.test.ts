import { PermissionFlagsBits as P } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { forgetRenames, noteRename, renameBlockedUntil } from '../services/renameBudget.js';
import { voiceOverwrites } from '../services/voiceAccess.js';

const around = { everyoneId: 'everyone', botId: 'bot', moderatorRoleIds: ['mod'], botPermissions: null };
const role = (id: string, allow = 0n, deny = 0n) => ({ id, type: 0, allow: String(allow), deny: String(deny) });
/** A server where only people with the role "member" get in. */
const base = [role('everyone', 0n, P.ViewChannel), role('member', P.ViewChannel | P.Connect)];
const access = (over: object = {}) => ({
  base,
  ownerId: 'owner',
  locked: false,
  hidden: false,
  allowedIds: [] as string[],
  bannedIds: [] as string[],
  ...over,
});
/** Whether someone with these roles gets a permission, the way Discord works it out. */
function can(list: ReturnType<typeof voiceOverwrites>, userId: string, roles: string[], bit: bigint): boolean {
  const of = (id: string) => list.find((o) => o.id === id) as { allow: bigint; deny: bigint } | undefined;
  let allowed = true;
  const everyone = of('everyone');
  if (everyone) allowed = (allowed && !(everyone.deny & bit)) || Boolean(everyone.allow & bit);
  const mine = roles.map(of).filter((o) => o !== undefined);
  if (mine.some((o) => o.deny & bit)) allowed = false;
  if (mine.some((o) => o.allow & bit)) allowed = true;
  const own = of(userId);
  if (own && own.deny & bit) allowed = false;
  if (own && own.allow & bit) allowed = true;
  return allowed;
}

describe('who gets into a Temporary Channel', () => {
  it('is the same as for the Creator Channel at first', () => {
    const list = voiceOverwrites(access(), around);
    expect(can(list, 'x', ['member'], P.Connect)).toBe(true);
    expect(can(list, 'x', [], P.ViewChannel)).toBe(false);
  });

  it('is only the owner, invited people, and moderators when it is locked or hidden', () => {
    const list = voiceOverwrites(access({ locked: true, hidden: true, allowedIds: ['friend'] }), around);
    for (const bit of [P.ViewChannel, P.Connect]) {
      expect(can(list, 'x', ['member'], bit)).toBe(false);
      expect(can(list, 'friend', ['member'], bit)).toBe(true);
      expect(can(list, 'owner', ['member'], bit)).toBe(true);
      expect(can(list, 'staff', ['member', 'mod'], bit)).toBe(true);
      expect(can(list, 'bot', [], bit)).toBe(true);
    }
    const lockedOnly = voiceOverwrites(access({ locked: true }), around);
    expect(can(lockedOnly, 'x', ['member'], P.ViewChannel)).toBe(true);
    expect(can(lockedOnly, 'x', ['member'], P.Connect)).toBe(false);
  });

  it('never grows: closing and opening again gives exactly the first permissions', () => {
    const first = voiceOverwrites(access(), around);
    voiceOverwrites(access({ locked: true, hidden: true }), around);
    expect(voiceOverwrites(access(), around)).toEqual(first);
    expect(can(first, 'x', [], P.ViewChannel)).toBe(false);
  });

  it('keeps kicked people out, but never the owner', () => {
    const list = voiceOverwrites(access({ bannedIds: ['rude', 'owner'] }), around);
    expect(can(list, 'rude', ['member'], P.Connect)).toBe(false);
    expect(can(list, 'owner', ['member'], P.Connect)).toBe(true);
  });

  it('only uses permissions NightBot has itself', () => {
    const mine = P.ViewChannel | P.Connect | P.ManageChannels;
    const list = voiceOverwrites(access({ base: [role('member', P.Connect | P.Stream, P.UseSoundboard)] }), {
      ...around,
      botPermissions: mine,
    });
    for (const o of list) {
      expect((o.allow as bigint) & ~mine).toBe(0n);
      expect((o.deny as bigint) & ~mine).toBe(0n);
    }
  });
});

describe('the rename budget', () => {
  it('allows two renames in 10 minutes for each channel', () => {
    const start = 1_000_000_000;
    expect(renameBlockedUntil('a', start)).toBeNull();
    noteRename('a', start);
    noteRename('a', start + 60_000);
    expect(renameBlockedUntil('a', start + 120_000)).toBe(start + 600_000);
    expect(renameBlockedUntil('b', start + 120_000)).toBeNull();
    expect(renameBlockedUntil('a', start + 600_000)).toBeNull();
    noteRename('a', start + 600_000);
    expect(renameBlockedUntil('a', start + 600_001)).toBe(start + 660_000);
    forgetRenames(start + 9_000_000);
    expect(renameBlockedUntil('a', start + 9_000_000)).toBeNull();
  });
});
