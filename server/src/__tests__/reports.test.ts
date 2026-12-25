/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Text } from '../i18n/index.js';

const store = vi.hoisted(() => ({ docs: [] as Array<Record<string, any>> }));
vi.mock('../db/models/Community.js', () => ({
  ReportModel: {
    findOne: async (q: Record<string, unknown>) =>
      store.docs.find((d) => d.targetId === q.targetId && d.status === 'queued') ?? null,
    create: async (d: Record<string, unknown>) => {
      const doc = { _id: `r${store.docs.length}`, status: 'queued', ...d, save: async () => null };
      store.docs.push(doc);
      return doc;
    },
  },
}));

const { handleReportSubmission, needsReportForm, reportFormFields, resolveReportReason } =
  await import('../bot/plugins/reports.js');

const cfg = (over: object = {}) =>
  ({
    queueChannelId: 'queue',
    notifyRoles: [],
    blockedRoles: [],
    exemptRoles: [],
    askReason: false,
    allowCustomMessageReason: false,
    messageReasons: [],
    allowCustomUserReason: false,
    userReasons: [],
    allowAnonymous: false,
    allowMultipleUsersOnSameMessage: true,
    requireMultipleReports: false,
    requiredReportCount: 2,
    autoDeleteEnabled: false,
    autoDeleteThreshold: 3,
    notifyReportersOnReview: false,
    ...over,
  }) as never;

describe('report reasons', () => {
  const presets = { messageReasons: ['Spam', 'Rude'] };

  it('any text is fine when staff set no preset reasons', () => {
    expect(resolveReportReason('message', { text: 'being rude' }, cfg())).toEqual({ reason: 'being rude' });
  });
  it('a reason is optional unless staff ask for one', () => {
    expect(resolveReportReason('message', { text: '' }, cfg())).toEqual({ reason: null });
    expect(resolveReportReason('message', { text: '' }, cfg({ askReason: true }))).toHaveProperty('error');
  });
  it('preset reasons are matched without caring about capitals', () => {
    expect(resolveReportReason('message', { text: 'spam' }, cfg(presets))).toEqual({ reason: 'Spam' });
  });
  it('other text is refused with the list, unless custom reasons are allowed', () => {
    const res = resolveReportReason('message', { text: 'because' }, cfg(presets)) as { error: Text };
    expect(res.error.vars?.reasons).toContain('Spam');
    expect(
      resolveReportReason('message', { text: 'because' }, cfg({ ...presets, allowCustomMessageReason: true }))
    ).toEqual({ reason: 'because' });
  });
  it('member reports have their own list', () => {
    expect(resolveReportReason('user', { text: 'Scam' }, cfg({ ...presets, userReasons: ['Scam'] }))).toEqual({
      reason: 'Scam',
    });
  });
  it('a picked reason and typed details are combined', () => {
    const both = cfg({ ...presets, allowCustomMessageReason: true });
    expect(resolveReportReason('message', { preset: 'Spam', text: 'five times' }, both)).toEqual({
      reason: 'Spam: five times',
    });
  });
});

describe('the report form', () => {
  it('opens when a reason is asked for or anonymous reports are allowed', () => {
    expect(needsReportForm(cfg())).toBe(false);
    expect(needsReportForm(cfg({ askReason: true }))).toBe(true);
    expect(needsReportForm(cfg({ allowAnonymous: true }))).toBe(true);
  });
  it('only shows what staff switched on', () => {
    const ids = (over: object) => reportFormFields('message', { report: cfg(over) } as never).map((f) => f.id);
    expect(ids({ askReason: true })).toEqual(['details']);
    expect(ids({ messageReasons: ['Spam'] })).toEqual(['preset']);
    expect(ids({ messageReasons: ['Spam'], allowCustomMessageReason: true, allowAnonymous: true })).toEqual([
      'preset',
      'details',
      'anonymous',
    ]);
  });
});

describe('submitting a report', () => {
  const TARGET = '222222222222222222';
  const REPORTER = '333333333333333333';
  let queue: string[];
  let replies: string[];

  function submit(over: {
    cfg?: object;
    reporter?: string;
    anonymous?: boolean;
    targetRoles?: string[];
    args?: string[];
  }) {
    const text = (id: string) => ({
      id,
      isTextBased: () => true,
      isDMBased: () => false,
      permissionsFor: () => ({ has: () => true }),
      messages: {
        fetch: async (mid: string) =>
          mid === '444444444444444444'
            ? { id: mid, author: { id: TARGET }, content: 'bad words', url: 'https://x' }
            : null,
      },
      send: async (p: { embeds: Array<{ data: { description: string } }> }) => {
        queue.push(p.embeds[0]!.data.description);
        return { id: 'q1' };
      },
    });
    const ctx = {
      args: over.args ?? ['message', '444444444444444444', 'Spam'],
      config: { enabledPlugins: { report: true }, report: cfg(over.cfg) },
      guild: {
        id: '111111111111111111',
        channels: { fetch: async (id: string) => text(id) },
        members: {
          fetch: async () => ({ roles: { cache: new Map((over.targetRoles ?? []).map((r) => [r, {}])) } }),
        },
      },
      member: { roles: { cache: new Map() } },
      channelId: 'chat',
      authorId: over.reporter ?? REPORTER,
      anonymous: over.anonymous,
      reply: async (p: { content: string }) => void replies.push(p.content),
    };
    return handleReportSubmission(ctx as never);
  }

  beforeEach(() => {
    store.docs = [];
    queue = [];
    replies = [];
  });

  it('shows staff the message, its author and the reporter', async () => {
    await submit({});
    expect(queue[0]).toContain('bad words');
    expect(queue[0]).toContain(`<@${TARGET}>`);
    expect(queue[0]).toContain(`<@${REPORTER}>`);
  });

  it('never shows staff who reported anonymously', async () => {
    await submit({ cfg: { allowAnonymous: true }, anonymous: true });
    expect(queue[0]).not.toContain(REPORTER);
    expect(queue[0]).toContain('Anonymous');
    expect(store.docs[0]!.reporters[0]).toMatchObject({ anonymous: true });
  });

  it('refuses an anonymous report when staff do not allow them', async () => {
    await submit({ anonymous: true });
    expect(store.docs).toEqual([]);
    expect(replies[0]).toMatch(/anonymous/i);
  });

  it('protects members with an exempt role, for messages and for members', async () => {
    await submit({ cfg: { exemptRoles: ['staff'] }, targetRoles: ['staff'] });
    await submit({ cfg: { exemptRoles: ['staff'] }, targetRoles: ['staff'], args: ['user', TARGET] });
    expect(store.docs).toEqual([]);
    expect(replies).toHaveLength(2);
  });

  it('takes one report per message when staff want that', async () => {
    const one = { allowMultipleUsersOnSameMessage: false };
    await submit({ cfg: one });
    await submit({ cfg: one, reporter: '555555555555555555' });
    expect(store.docs[0]!.reporters).toHaveLength(1);
    expect(replies[1]).toMatch(/already/i);
  });

  it('that limit does not block servers that need several reports first', async () => {
    const several = { allowMultipleUsersOnSameMessage: false, requireMultipleReports: true };
    await submit({ cfg: several });
    await submit({ cfg: several, reporter: '555555555555555555' });
    expect(store.docs[0]!.reporters).toHaveLength(2);
  });

  it('tells the member when the message does not exist', async () => {
    await submit({ args: ['message', '666666666666666666'] });
    expect(store.docs).toEqual([]);
    expect(replies[0]).toMatch(/find/i);
  });
});
