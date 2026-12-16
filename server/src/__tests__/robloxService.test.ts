import { describe, it, expect, vi } from 'vitest';
import {
  generateVerificationCode,
  bioContainsVerificationCode,
  evaluateRobloxBinds,
} from '../services/robloxService.js';

describe('RobloxService', () => {
  it('generates clean nightbot verification tokens and detects them in Roblox profile bios', () => {
    const code = generateVerificationCode();
    expect(code).toMatch(/^nightbot-[a-f0-9]{8}$/);
    expect(bioContainsVerificationCode(`Hello! ${code} gamer`, code)).toBe(true);
    expect(bioContainsVerificationCode('Hello! wrong-code', code)).toBe(false);
  });

  it('computes roles to add and remove across group, specific rank, gamepass, and item binds', async () => {
    const mockAdapter = {
      getGroupRank: vi.fn().mockResolvedValue(200),
      ownsGamepass: vi.fn().mockResolvedValue(false),
      ownsAsset: vi.fn().mockResolvedValue(true),
    };

    const result = await evaluateRobloxBinds(
      172976679,
      [
        { id: 'b1', type: 'in_group', targetId: '100', roleId: 'r_group' },
        { id: 'b2', type: 'group_ranks', targetId: '100', ranks: [200, 255], roleId: 'r_hr' },
        { id: 'b3', type: 'gamepass', targetId: '555', roleId: 'r_vip' },
        { id: 'b4', type: 'asset', targetId: '777', roleId: 'r_shirt' },
      ],
      mockAdapter
    );

    expect(result.addRoleIds.sort()).toEqual(['r_group', 'r_hr', 'r_shirt']);
    expect(result.removeRoleIds).toEqual(['r_vip']);
  });
});
