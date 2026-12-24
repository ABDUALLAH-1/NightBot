import { beforeEach, describe, expect, it, vi } from 'vitest';

const cases = vi.hoisted(() => [] as Array<Record<string, unknown>>);
const tasks = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('../services/caseService.js', () => ({
  createModCase: vi.fn(async (c: Record<string, unknown>) => {
    cases.push(c);
    return { ...c, caseNumber: cases.length };
  }),
}));
vi.mock('../db/models/System.js', () => ({
  ScheduledTaskModel: { create: vi.fn(async (t: Record<string, unknown>) => void tasks.push(t)) },
}));

const { applyAutomaticPunishment } = await import('../services/punishmentService.js');

const TARGET = '222222222222222222';
const DAY = 86_400_000;

function setup(can: { moderatable?: boolean; kickable?: boolean; bannable?: boolean; present?: boolean } = {}) {
  const log: string[] = [];
  const member = {
    moderatable: can.moderatable ?? true,
    kickable: can.kickable ?? true,
    bannable: can.bannable ?? true,
    communicationDisabledUntilTimestamp: null,
    timeout: async (ms: number) => void log.push(`timeout ${ms}`),
    kick: async () => void log.push('kick'),
  };
  const guild = {
    id: '111111111111111111',
    client: { user: { id: '888888888888888888' } },
    members: {
      fetch: async () => {
        if (can.present === false) throw new Error('Unknown Member');
        return member;
      },
      ban: async (_id: string, o: { deleteMessageSeconds?: number }) =>
        void log.push(`ban ${o.deleteMessageSeconds ?? 0}`),
      unban: async () => void log.push('unban'),
    },
  };
  const run = (action: string, durationMs?: number | null) =>
    applyAutomaticPunishment({ guild, targetId: TARGET, action, durationMs, reason: 'test' } as never);
  return { log, run };
}

beforeEach(() => {
  cases.length = 0;
  tasks.length = 0;
});

describe('automatic punishments', () => {
  it('warn records a case', async () => {
    const { run, log } = setup();
    expect(await run('warn')).toBe(true);
    expect(log).toEqual([]);
    expect(cases).toMatchObject([{ action: 'warn', targetId: TARGET, automatic: true }]);
  });

  it('softban deletes recent messages, lets the member come back, and records a case', async () => {
    const { run, log } = setup();
    expect(await run('softban')).toBe(true);
    expect(log).toEqual(['ban 86400', 'unban']);
    expect(cases).toMatchObject([{ action: 'softban' }]);
  });

  it('temp mute uses the configured time', async () => {
    const { run, log } = setup();
    await run('temp_mute', 600_000);
    expect(log).toEqual(['timeout 600000']);
    expect(cases).toMatchObject([{ action: 'mute', durationMs: 600_000 }]);
  });

  it('a mute never asks Discord for more than 28 days', async () => {
    const { run, log } = setup();
    await run('temp_mute', 90 * DAY);
    await run('perm_mute');
    expect(log).toEqual([`timeout ${28 * DAY}`, `timeout ${28 * DAY}`]);
  });

  it('temp ban schedules the unban', async () => {
    const { run } = setup();
    await run('temp_ban', 2 * DAY);
    expect(tasks).toMatchObject([{ kind: 'temp_ban_expire', targetId: TARGET, caseNumber: 1 }]);
    expect(cases).toMatchObject([{ action: 'ban', durationMs: 2 * DAY }]);
  });

  it('someone who already left can still be banned', async () => {
    const { run, log } = setup({ present: false });
    expect(await run('perm_ban')).toBe(true);
    expect(log).toEqual(['ban 0']);
    expect(tasks).toEqual([]);
  });

  it.each([
    ['temp_mute', { moderatable: false }],
    ['kick', { kickable: false }],
    ['kick', { present: false }],
    ['softban', { bannable: false }],
    ['perm_ban', { bannable: false }],
  ])('%s records nothing when NightBot cannot do it (%o)', async (action, can) => {
    const { run, log } = setup(can);
    expect(await run(action)).toBe(false);
    expect(log).toEqual([]);
    expect(cases).toEqual([]);
  });
});
