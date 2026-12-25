/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import { PermissionsBitField } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  cfg: {} as any,
  tasks: [] as any[],
  welcomed: [] as string[],
  synced: [] as string[],
  logs: [] as string[],
  held: false,
  raid: false,
}));
vi.mock('../services/shop.js', () => ({ restorePurchases: async () => undefined }));
vi.mock('../services/levelStore.js', () => ({ setInServer: async () => undefined, xpOf: async () => 0 }));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => state.cfg }));
vi.mock('../db/models/System.js', async (orig) => ({
  ...(await orig<object>()),
  ScheduledTaskModel: {
    create: async (t: any) => void state.tasks.push({ ...t, status: 'pending' }),
    updateMany: async (_q: any, u: any) => state.tasks.forEach((t) => Object.assign(t, u.$set)),
  },
}));
vi.mock('../services/quarantineService.js', () => ({
  isQuarantined: async () => state.held,
  holdIfQuarantined: async () => state.held,
}));
vi.mock('../services/robloxSync.js', () => ({ syncJoiningMember: async (m: any) => void state.synced.push(m.id) }));
vi.mock('../bot/plugins/welcome.js', () => ({
  handleMemberWelcomeJoin: async (m: any) => void state.welcomed.push(m.id),
}));
vi.mock('../bot/plugins/raid.js', () => ({ handleRaidJoin: async () => state.raid }));
vi.mock('../bot/plugins/logging.js', () => ({ emitGuildLog: async (l: any) => void state.logs.push(l.title) }));

const { createVerificationToken, readVerificationToken, LINK_VALID_MS } =
  await import('../services/verificationLink.js');
const { checkTurnstile } = await import('../services/turnstile.js');
const { handleJoinCheckButton, kickIfUnverified, needsJoinVerification, passJoinVerification } =
  await import('../bot/plugins/joinVerification.js');
const { handleMemberJoin, handleScreeningPassed } = await import('../bot/memberJoin.js');

const GUILD = '100000000000000000';
const USER = '222222222222222222';

function setup(over: { join?: object; role?: any; on?: boolean; wait?: boolean } = {}) {
  const role = {
    id: '444444444444444444',
    name: 'Verified',
    position: 2,
    managed: false,
    permissions: new PermissionsBitField(0n),
    ...over.role,
  };
  const alerts: string[] = [];
  state.cfg = {
    core: { language: 'en' },
    enabledPlugins: { 'join-verification': over.on ?? true },
    welcome: { waitForMembershipScreening: over.wait ?? false },
    joinVerification: {
      method: 'button',
      verifiedRoleId: role.id,
      logChannelId: 'log',
      kickUnverified: false,
      kickAfterHours: 24,
      promptButtonLabel: '',
      ...over.join,
    },
  };
  const guild: any = {
    id: GUILD,
    name: 'Town',
    roles: { cache: new Map([[role.id, role]]) },
    members: { me: { roles: { highest: { position: 5 } } }, fetch: async () => member },
    channels: {
      fetch: async () => ({
        isTextBased: () => true,
        isDMBased: () => false,
        send: async (m: any) => void alerts.push(m.embeds[0].data.title),
      }),
    },
  };
  const member: any = {
    id: USER,
    guild,
    pending: false,
    joinedTimestamp: 1000,
    user: { bot: false, username: 'sam', createdTimestamp: 0 },
    roles: { cache: new Map(), add: vi.fn(async (id: string) => void member.roles.cache.set(id, role)) },
    kick: vi.fn(async () => null),
  };
  return { guild, member, role, alerts };
}

beforeEach(() => {
  Object.assign(state, { tasks: [], welcomed: [], synced: [], logs: [], held: false, raid: false });
});

describe('verification links', () => {
  it('belong to one member of one server and expire', () => {
    const token = createVerificationToken(GUILD, USER, 1000);
    expect(readVerificationToken(token, 2000)).toEqual({ guildId: GUILD, userId: USER });
    expect(readVerificationToken(token, 1000 + LINK_VALID_MS)).toBeNull();
  });

  it('cannot be changed or made up', () => {
    const token = createVerificationToken(GUILD, USER);
    const parts = token.split('.');
    const other = createVerificationToken(GUILD, '999999999999999999').split('.');
    const bad = [
      [parts[0], other[1], parts[2], parts[3]].join('.'),
      [parts[0], parts[1], `z${parts[2]}`, parts[3]].join('.'),
      `${token}x`,
      parts.slice(0, 3).join('.'),
      `${parts.slice(0, 3).join('.')}.`,
      token.toUpperCase(),
      '',
      '...',
    ];
    for (const made of bad) expect(readVerificationToken(made), made).toBeNull();
  });

  it('fit into an address, also with the longest ids', () => {
    expect(createVerificationToken('9'.repeat(21), '9'.repeat(21)).length).toBeLessThan(100);
  });
});

describe('the Cloudflare check', () => {
  const answer = (body: object) => {
    const fetchMock = vi.fn(async () => ({ json: async () => body }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  beforeEach(() => {
    vi.stubEnv('TURNSTILE_SITE_KEY', 'site');
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'secret');
    vi.stubEnv('PUBLIC_URL', 'https://bot.example');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('passes only for this website and this form, and never sends an IP address', async () => {
    const good = { success: true, hostname: 'bot.example', action: 'join' };
    const fetchMock = answer(good);
    expect(await checkTurnstile('t')).toBe('passed');
    expect(JSON.parse((fetchMock.mock.calls as any)[0][1].body)).toEqual({ secret: 'secret', response: 't' });
    answer({ ...good, hostname: 'evil.example' });
    expect(await checkTurnstile('t')).toBe('failed');
    answer({ ...good, action: 'login' });
    expect(await checkTurnstile('t')).toBe('failed');
    answer({ success: false });
    expect(await checkTurnstile('t')).toBe('failed');
  });

  it('asks nobody about an empty answer, and tells "not asked" apart from "failed"', async () => {
    const fetchMock = answer({ success: true });
    expect(await checkTurnstile('')).toBe('failed');
    expect(await checkTurnstile({ a: 1 })).toBe('failed');
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('down')))
    );
    expect(await checkTurnstile('t')).toBe('unavailable');
    vi.stubEnv('TURNSTILE_SECRET_KEY', '');
    expect(await checkTurnstile('t')).toBe('unavailable');
  });
});

describe('joining a server with Join Verification', () => {
  it('holds back the welcome and roles until the member passes, then gives them once', async () => {
    const { member } = setup();
    await handleMemberJoin(member, state.cfg);
    expect([state.welcomed, state.synced]).toEqual([[], []]);
    expect(state.logs).toEqual(['Member Joined']);

    const results = await Promise.all([
      passJoinVerification(member, state.cfg),
      passJoinVerification(member, state.cfg),
    ]);
    expect(results.sort()).toEqual(['already', 'done']);
    expect(await passJoinVerification(member, state.cfg)).toBe('already');
    expect([state.welcomed, state.synced]).toEqual([[USER], [USER]]);
    expect(needsJoinVerification(member, state.cfg)).toBe(false);
  });

  it('changes nothing for bots, or when it is off or has no role', async () => {
    const off = setup({ on: false });
    await handleMemberJoin(off.member, state.cfg);
    const bot = setup();
    bot.member.user.bot = true;
    await handleMemberJoin(bot.member, state.cfg);
    const noRole = setup({ join: { verifiedRoleId: undefined } });
    await handleMemberJoin(noRole.member, state.cfg);
    expect(state.welcomed).toHaveLength(3);
  });

  it('a raid account or someone in quarantine gets nothing', async () => {
    const { member } = setup({ on: false });
    state.held = true;
    await handleMemberJoin(member, state.cfg);
    expect(state.logs).toHaveLength(1);
    state.raid = true;
    await handleMemberJoin(member, state.cfg);
    expect(state.logs).toHaveLength(1);
    expect(state.welcomed).toEqual([]);
  });

  it("Discord's own rules screen does not let anyone around the check, or welcome twice", async () => {
    const before = { pending: true } as any;
    const { member } = setup({ wait: true });
    await handleScreeningPassed(before, member, state.cfg);
    expect(state.welcomed).toEqual([]);
    member.roles.cache.set('444444444444444444', {});
    await handleScreeningPassed(before, member, state.cfg);
    expect(state.welcomed).toEqual([USER]);
    const second = setup({ on: false, wait: false });
    await handleScreeningPassed(before, second.member, state.cfg);
    expect(state.welcomed).toHaveLength(1);
  });

  it('never gives a powerful role, and tells staff when it cannot let someone in', async () => {
    const admin = setup({ role: { permissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator) } });
    expect(await passJoinVerification(admin.member, state.cfg)).toBe('cannot_give');
    expect(admin.member.roles.add).not.toHaveBeenCalled();
    expect(admin.alerts).toEqual(['Could not let a member in']);
    const high = setup({ role: { position: 9 } });
    expect(await passJoinVerification(high.member, state.cfg)).toBe('cannot_give');
    expect(state.welcomed).toEqual([]);
  });
});

describe('members who never verify', () => {
  it('are only removed when staff want it, and only if they still have not passed', async () => {
    const s = setup();
    await handleMemberJoin(s.member, state.cfg);
    expect(state.tasks).toEqual([]);

    const strict = setup({ join: { kickUnverified: true, kickAfterHours: 2 } });
    await handleMemberJoin(strict.member, state.cfg);
    expect(state.tasks).toMatchObject([{ kind: 'verification_kick', targetId: USER, payload: { joinedAt: 1000 } }]);
    await kickIfUnverified(strict.guild, USER, 999);
    expect(strict.member.kick).not.toHaveBeenCalled();
    await kickIfUnverified(strict.guild, USER, 1000);
    expect(strict.member.kick).toHaveBeenCalledTimes(1);
    expect(strict.alerts).toEqual(['Removed for not verifying']);

    await passJoinVerification(strict.member, state.cfg);
    expect(state.tasks[0].status).toBe('cancelled');
    await kickIfUnverified(strict.guild, USER, 1000);
    expect(strict.member.kick).toHaveBeenCalledTimes(1);
  });
});

describe('the button', () => {
  const press = async (guild: any) => {
    const replies: any[] = [];
    await handleJoinCheckButton({
      guild,
      user: { id: USER },
      deferReply: async (o: any) => void replies.push(o),
      editReply: async (r: any) => void replies.push(r),
    } as any);
    return replies;
  };
  afterEach(() => vi.unstubAllEnvs());

  it('lets the member in straight away', async () => {
    const { guild, member } = setup();
    const replies = await press(guild);
    expect(replies[1]).toBe('You are in! Welcome to **Town**.');
    expect(member.roles.add).toHaveBeenCalled();
  });

  it('or sends a private link to the website, and stays shut when that is not set up', async () => {
    const { guild, member } = setup({ join: { method: 'website' } });
    expect((await press(guild))[1]).toContain('not set up yet');
    vi.stubEnv('TURNSTILE_SITE_KEY', 'site');
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'secret');
    const [, reply] = await press(guild);
    const url = reply.components[0].toJSON().components[0].url as string;
    expect(readVerificationToken(url.split('/verify/')[1]!)).toEqual({ guildId: GUILD, userId: USER });
    expect(member.roles.add).not.toHaveBeenCalled();
  });
});
