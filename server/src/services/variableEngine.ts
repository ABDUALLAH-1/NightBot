import { DISCORD_LIMITS, parseDuration } from '@nightbot/shared';

export type VariableScope =
  | 'custom_command'
  | 'welcome'
  | 'welcome_leave'
  | 'auto_reply'
  | 'logging'
  | 'message_builder'
  | 'forms'
  | 'suggestions'
  | 'roblox'
  | 'starboard'
  | 'report'
  | 'reminder'
  | 'ban_appeal'
  | 'levels'
  | 'birthdays'
  | 'voice'
  | 'social'
  | 'nightnews';

export interface UserVar {
  id: string;
  username: string;
  globalName?: string | null;
  discriminator?: string;
  nickname?: string | null;
  avatarURL?: string | null;
  staticAvatarURL?: string | null;
  bot?: boolean;
  premiumSinceMs?: number | null;
  joinedAtMs?: number | null;
  createdAtMs?: number;
}

export interface ChannelVar {
  id: string;
  name: string;
  mention?: string;
  position?: number;
  type?: number;
  typeName?: string;
  parentName?: string | null;
  parentId?: string | null;
  rateLimitPerUser?: number;
  topic?: string | null;
  createdAtMs?: number;
  bitrate?: number;
  userLimit?: number;
}

export interface RoleVar {
  id: string;
  name: string;
  mention?: string;
  colorHex?: string;
  iconURL?: string | null;
  position?: number;
  memberCount?: number;
  createdAtMs?: number;
}

export interface ScheduledEventVar {
  id: string;
  name: string;
  description?: string | null;
  entityId?: string | null;
  image?: string | null;
  imageURL?: string | null;
  userCount?: number;
  location?: string | null;
  startTimeMs?: number | null;
  endTimeMs?: number | null;
  channel?: ChannelVar | null;
}

export interface GuildVar {
  id: string;
  name: string;
  iconURL?: string | null;
  bannerURL?: string | null;
  splashURL?: string | null;
  prefix?: string;
  shardId?: number;
  memberCount?: number;
  description?: string | null;
  defaultNotifications?: string;
  ownerUsername?: string;
  ownerId?: string;
  premiumSubscriptionCount?: number;
  premiumTier?: number;
  maxEmojis?: number;
  joinedAtMs?: number;
  createdAtMs?: number;
  scheduledEvents?: ScheduledEventVar[];
}

export interface ResolvedArgEntry {
  raw: string;
  user?: UserVar;
  channel?: ChannelVar;
  role?: RoleVar;
}

export interface VariableContext {
  scope: VariableScope;
  guild?: GuildVar;
  channel?: ChannelVar;
  user?: UserVar;
  executor?: UserVar;
  target?: UserVar;
  role?: RoleVar;
  rawArgsString?: string;
  resolvedArgs?: Record<number, ResolvedArgEntry>;
  replyTo?: { id?: string; content?: string; url?: string; author?: UserVar };
  cooldown?: { remainingText?: string; remainingSeconds?: number };
  form?: {
    name?: string;
    score?: number;
    maxScore?: number;
    result?: string;
    comments?: string;
    reviewer?: UserVar;
    answers?: Array<{ label: string; answer: string }>;
  };
  suggestion?: {
    id?: string;
    number?: number;
    text: string;
    status: string;
    upvotes: number;
    downvotes: number;
    commandArgs?: string[];
    formFields?: Array<{ label: string; answer: string }>;
  };
  /** Who reviewed a suggestion, and why. */
  review?: { reviewer: UserVar; reason: string };
  roblox?: {
    id: number | string;
    username: string;
    profileUrl?: string;
    createdAtMs?: number;
    daysOld?: number;
  };
  level?: { level: number; xp: number };
  /** Social Alerts: whose video or stream it is. */
  social?: { creator: string; title: string; url: string; category: string };
  invite?: {
    code?: string;
    uses?: number;
    inviter?: UserVar;
    /** Written when it is not known who invited the member. */
    unknown?: string;
  };
  boostCount?: number;
  nowMs?: number;
}

export interface VariableResolutionResult {
  text: string;
  splitWithPipe: boolean;
  reactEmojis: string[];
  nestedCommands: string[];
  usedVariables: string[];
}

function getOrdinalSuffix(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function formatIsoOrEmpty(ms?: number | null): string {
  if (!ms || !Number.isFinite(ms)) return '';
  return `<t:${Math.floor(ms / 1000)}:F>`;
}

/** Members choose these names themselves, so they must not be able to ping everyone through NightBot. */
const withoutPings = (name: string) => name.replace(/@(?=everyone|here)/gi, '@\u200b').replace(/<(?=[@#])/g, '<\u200b');

function lookupUserField(user: UserVar | undefined, prop: string | undefined): string | undefined {
  if (!user) return undefined;
  if (!prop || prop === 'mention') return `<@${user.id}>`;
  const globalName = withoutPings(user.globalName ?? user.username);
  const nickname = user.nickname ? withoutPings(user.nickname) : null;
  const displayName = nickname || globalName || user.username;
  const map: Record<string, string> = {
    id: user.id,
    username: user.username,
    name: user.username,
    tag: user.discriminator && user.discriminator !== '0' ? `${user.username}#${user.discriminator}` : user.username,
    globalName,
    displayName,
    nick: nickname ?? displayName,
    nickname: nickname ?? displayName,
    avatar: user.avatarURL ?? '',
    avatarURL: user.avatarURL ?? '',
    staticAvatar: user.staticAvatarURL ?? user.avatarURL ?? '',
    staticAvatarURL: user.staticAvatarURL ?? user.avatarURL ?? '',
    bot: String(Boolean(user.bot)),
    boosterSince: formatIsoOrEmpty(user.premiumSinceMs),
    joinedAt: formatIsoOrEmpty(user.joinedAtMs),
    createdAt: formatIsoOrEmpty(user.createdAtMs),
  };
  return map[prop];
}

function lookupChannelField(channel: ChannelVar | undefined, prop: string | undefined): string | undefined {
  if (!channel) return undefined;
  if (!prop || prop === 'mention') return channel.mention ?? `<#${channel.id}>`;
  const map: Record<string, string> = {
    id: channel.id,
    name: channel.name,
    mention: channel.mention ?? `<#${channel.id}>`,
    position: String(channel.position ?? 0),
    type: String(channel.type ?? 0),
    typeName: channel.typeName ?? 'text',
    parent: channel.parentName ?? '',
    parentName: channel.parentName ?? '',
    parentId: channel.parentId ?? '',
    slowmode: String(channel.rateLimitPerUser ?? 0),
    rateLimitPerUser: String(channel.rateLimitPerUser ?? 0),
    topic: channel.topic ?? '',
    createdAt: formatIsoOrEmpty(channel.createdAtMs),
    bitrate: channel.bitrate !== undefined ? String(channel.bitrate) : '',
    userLimit: channel.userLimit !== undefined ? String(channel.userLimit) : '',
  };
  return map[prop];
}

function lookupRoleField(role: RoleVar | undefined, prop: string | undefined): string | undefined {
  if (!role) return undefined;
  if (!prop || prop === 'mention') return role.mention ?? `<@&${role.id}>`;
  const map: Record<string, string> = {
    id: role.id,
    name: role.name,
    mention: role.mention ?? `<@&${role.id}>`,
    color: role.colorHex ?? '#000000',
    icon: role.iconURL ?? '',
    position: String(role.position ?? 0),
    members: String(role.memberCount ?? 0),
    memberCount: String(role.memberCount ?? 0),
    createdAt: formatIsoOrEmpty(role.createdAtMs),
  };
  return map[prop];
}

function lookupEventField(evt: ScheduledEventVar, fieldPath: string): string | undefined {
  if (fieldPath.startsWith('channel.')) {
    return lookupChannelField(evt.channel ?? undefined, fieldPath.slice('channel.'.length));
  }
  const map: Record<string, string> = {
    id: evt.id,
    name: evt.name,
    description: evt.description ?? '',
    entityId: evt.entityId ?? '',
    image: evt.image ?? '',
    imageURL: evt.imageURL ?? '',
    userCount: String(evt.userCount ?? 0),
    location: evt.location ?? '',
    startTime: formatIsoOrEmpty(evt.startTimeMs),
    endTime: formatIsoOrEmpty(evt.endTimeMs),
  };
  return map[fieldPath];
}

function parseArgsList(rawArgsString: string | undefined, splitWithPipe: boolean): string[] {
  const raw = (rawArgsString ?? '').trim();
  if (!raw) return [];
  if (splitWithPipe) {
    return raw.split('|').map((s) => s.trim());
  }
  return raw.split(/\s+/);
}

/** Replace balanced `{...}` expressions inside `text` from innermost to outermost. */
function replaceInnermostBraces(input: string, replacer: (inner: string) => string | undefined, maxPasses = 8): string {
  let current = input;
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = false;
    const next = current.replace(/\{([^{}]+)\}/g, (full, inner: string) => {
      const replacement = replacer(inner);
      if (replacement !== undefined && replacement !== full) {
        changed = true;
        return replacement;
      }
      return full;
    });
    current = next;
    if (!changed) break;
  }
  return current;
}

function lookupSimpleVariable(
  inner: string,
  ctx: VariableContext,
  args: string[],
  splitWithPipe: boolean
): string | undefined {
  const parts = inner.split('.');
  const root = parts[0];

  // Numbered arguments: {1}, {2+}, {1.user.username}, {2.channel.name}, {3.role.color}
  const argPlusMatch = /^(\d+)\+$/.exec(inner);
  if (argPlusMatch) {
    const startIdx = Number(argPlusMatch[1]) - 1;
    if (startIdx < 0 || startIdx >= args.length) return '';
    return args.slice(startIdx).join(splitWithPipe ? ' | ' : ' ');
  }

  const argNumMatch = /^(\d+)$/.exec(inner);
  if (argNumMatch) {
    const idx = Number(argNumMatch[1]);
    return args[idx - 1] ?? ctx.resolvedArgs?.[idx]?.raw ?? '';
  }

  if (/^\d+$/.test(root) && parts.length >= 2) {
    const idx = Number(root);
    const entry = ctx.resolvedArgs?.[idx];
    const kind = parts[1];
    const subProp = parts.slice(2).join('.');
    if (kind === 'user') return lookupUserField(entry?.user, subProp || undefined);
    if (kind === 'channel') return lookupChannelField(entry?.channel, subProp || undefined);
    if (kind === 'role') return lookupRoleField(entry?.role, subProp || undefined);
    return undefined;
  }

  if (root === 'args') {
    return ctx.rawArgsString ?? '';
  }

  // Time variable: {time}, {time:1766923200}, {time:1766923200:F}, {time:+10m:R}
  if (inner === 'time' || inner.startsWith('time:')) {
    const segs = inner.split(':');
    const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
    if (segs.length === 1) return `<t:${nowSec}>`;
    const rawTs = segs[1];
    let epochSec = nowSec;
    if (/^\d{9,13}$/.test(rawTs)) {
      const n = Number(rawTs);
      epochSec = rawTs.length >= 13 ? Math.floor(n / 1000) : n;
    } else if (rawTs.startsWith('+') || rawTs.startsWith('-')) {
      const sign = rawTs.startsWith('-') ? -1 : 1;
      const parsed = parseDuration(rawTs.slice(1));
      if (parsed && !parsed.error) epochSec = nowSec + sign * Math.floor(parsed.durationMs / 1000);
    }
    const fmt = segs[2];
    return fmt ? `<t:${epochSec}:${fmt}>` : `<t:${epochSec}>`;
  }

  // Random number: {randomnumber:5-10}
  if (inner.startsWith('randomnumber:')) {
    const spec = inner.slice('randomnumber:'.length);
    const match = /^(-?\d+)\s*[-:]\s*(-?\d+)$/.exec(spec);
    if (!match) return undefined;
    const min = Number(match[1]);
    const max = Number(match[2]);
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    return String(Math.floor(Math.random() * (hi - lo + 1)) + lo);
  }

  // Inline random pick: {pick:Alpha, Beta, Gamma}
  if (inner.startsWith('pick:')) {
    const options = inner
      .slice('pick:'.length)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (options.length === 0) return '';
    return options[Math.floor(Math.random() * options.length)];
  }

  // Server variables
  if (root === 'server' || root === 'guild') {
    const g = ctx.guild;
    if (!g) return undefined;
    if (parts.length === 1 || parts[1] === 'name') return g.name;
    const sub = parts.slice(1).join('.');
    if (sub === 'owner' || sub === 'owner.username') return g.ownerUsername ?? '';
    const map: Record<string, string> = {
      id: g.id,
      name: g.name,
      icon: g.iconURL ?? '',
      iconURL: g.iconURL ?? '',
      banner: g.bannerURL ?? '',
      bannerURL: g.bannerURL ?? '',
      splash: g.splashURL ?? '',
      splashURL: g.splashURL ?? '',
      prefix: g.prefix ?? '!',
      shard: String(g.shardId ?? 0),
      shardId: String(g.shardId ?? 0),
      members: String(g.memberCount ?? 0),
      memberCount: String(g.memberCount ?? 0),
      membersSuffix: getOrdinalSuffix(g.memberCount ?? 0),
      description: g.description ?? '',
      notifications: g.defaultNotifications ?? 'All Messages',
      ownerId: g.ownerId ?? '',
      boosts: String(g.premiumSubscriptionCount ?? 0),
      premiumSubscriptionCount: String(g.premiumSubscriptionCount ?? 0),
      boostTier: String(g.premiumTier ?? 0),
      premiumTier: String(g.premiumTier ?? 0),
      maxEmojis: String(g.maxEmojis ?? 50),
      joinedAt: formatIsoOrEmpty(g.joinedAtMs),
      createdAt: formatIsoOrEmpty(g.createdAtMs),
    };
    return map[sub];
  }

  // Events variables: {events.map:...} and {events.<NameOrId>.<field>}
  if (root === 'events') {
    const events = ctx.guild?.scheduledEvents ?? [];
    if (inner.startsWith('events.map:')) {
      const rest = inner.slice('events.map:'.length);
      const sepIdx = rest.lastIndexOf('|');
      const templatePart = sepIdx >= 0 ? rest.slice(0, sepIdx) : rest;
      const joiner = sepIdx >= 0 ? rest.slice(sepIdx + 1) : ', ';
      return events
        .map((evt) => templatePart.replace(/\[([^\]]+)\]/g, (_m, field: string) => lookupEventField(evt, field) ?? ''))
        .join(joiner);
    }
    if (parts.length >= 3) {
      const selector = parts[1];
      const fieldPath = parts.slice(2).join('.');
      const evt = events.find((e) => e.id === selector || e.name.toLowerCase() === selector.toLowerCase());
      return evt ? (lookupEventField(evt, fieldPath) ?? '') : '';
    }
  }

  // User, Target, Executor
  if (root === 'user') return lookupUserField(ctx.user, parts.slice(1).join('.') || undefined);
  if (root === 'target') return lookupUserField(ctx.target, parts.slice(1).join('.') || undefined);
  if (root === 'executor') return lookupUserField(ctx.executor, parts.slice(1).join('.') || undefined);
  if (root === 'channel') return lookupChannelField(ctx.channel, parts.slice(1).join('.') || undefined);
  if (root === 'role') return lookupRoleField(ctx.role, parts.slice(1).join('.') || undefined);

  // Forms / suggestion form fields
  if (root === 'form') {
    if (parts[1] && /^\d+$/.test(parts[1])) {
      const fieldIdx = Number(parts[1]) - 1;
      const fields = ctx.form?.answers ?? ctx.suggestion?.formFields ?? [];
      const entry = fields[fieldIdx];
      if (!entry) return '';
      if (parts[2] === 'label') return entry.label;
      if (parts[2] === 'answer' || !parts[2]) return entry.answer;
    }
    const f = ctx.form;
    if (!f) return undefined;
    if (parts[1] === 'reviewer') return lookupUserField(f.reviewer, parts.slice(2).join('.') || undefined);
    const map: Record<string, string> = {
      name: f.name ?? '',
      score: String(f.score ?? 0),
      maxScore: String(f.maxScore ?? 0),
      result: f.result ?? '',
      comments: f.comments ?? '',
    };
    return map[parts[1]];
  }

  // Suggestions
  if (root === 'suggestion' && ctx.suggestion) {
    if (parts.length === 1 || parts[1] === 'text') return ctx.suggestion.text;
    const map: Record<string, string> = {
      id: ctx.suggestion.id ?? '',
      number: String(ctx.suggestion.number ?? ''),
      text: ctx.suggestion.text,
      status: ctx.suggestion.status,
      upvotes: String(ctx.suggestion.upvotes),
      downvotes: String(ctx.suggestion.downvotes),
    };
    return map[parts[1]];
  }

  if (root === 'reviewer' && ctx.review) {
    if (parts[1] === 'reason') return ctx.review.reason;
    const path = parts[1] === 'user' ? parts.slice(2) : parts.slice(1);
    return lookupUserField(ctx.review.reviewer, path.join('.') || undefined);
  }

  // Roblox
  if (root === 'roblox' && ctx.roblox) {
    const map: Record<string, string> = {
      id: String(ctx.roblox.id),
      username: ctx.roblox.username,
      profileUrl: ctx.roblox.profileUrl ?? `https://www.roblox.com/users/${ctx.roblox.id}/profile`,
      createdAt: formatIsoOrEmpty(ctx.roblox.createdAtMs),
      daysOld: String(ctx.roblox.daysOld ?? 0),
    };
    return map[parts[1]];
  }

  if (ctx.social && parts.length === 1 && Object.hasOwn(ctx.social, root)) {
    return ctx.social[root as keyof NonNullable<VariableContext['social']>];
  }
  if (ctx.level && root === 'level') return String(ctx.level.level);
  if (ctx.level && root === 'xp') return String(ctx.level.xp);

  // Reply / Cooldown / Invite / Boost
  if (root === 'reply' && ctx.replyTo) {
    if (parts[1] === 'author' || parts[1] === 'user') {
      return lookupUserField(ctx.replyTo.author, parts.slice(2).join('.') || undefined);
    }
    if (parts[1] === 'content') return ctx.replyTo.content ?? '';
    if (parts[1] === 'id') return ctx.replyTo.id ?? '';
    if (parts[1] === 'url') return ctx.replyTo.url ?? '';
  }

  if (root === 'cooldown' && ctx.cooldown) {
    if (parts[1] === 'remaining') return ctx.cooldown.remainingText ?? '';
    if (parts[1] === 'seconds') return String(ctx.cooldown.remainingSeconds ?? 0);
  }

  if (root === 'invite' && ctx.invite) {
    if (parts[1] === 'code') return ctx.invite.code ?? '';
    if (parts[1] === 'uses') return String(ctx.invite.uses ?? 0);
    if (parts[1] === 'inviter') {
      if (!ctx.invite.inviter) return ctx.invite.unknown;
      return lookupUserField(ctx.invite.inviter, parts.slice(2).join('.') || undefined);
    }
  }

  if (inner === 'boosts' && ctx.boostCount !== undefined) {
    return String(ctx.boostCount);
  }

  return undefined;
}

/** Extract top-level `{prefix...}` blocks respecting nested braces (e.g. `{c!{pick{1}}}`). */
function extractBalancedDirective(source: string, prefix: string, onMatch: (body: string) => void): string {
  let result = '';
  let i = 0;
  while (i < source.length) {
    if (source.startsWith(`{${prefix}`, i)) {
      let depth = 1;
      let j = i + 1 + prefix.length;
      while (j < source.length && depth > 0) {
        if (source[j] === '{') depth++;
        else if (source[j] === '}') depth--;
        j++;
      }
      if (depth === 0) {
        const body = source.slice(i + 1 + prefix.length, j - 1);
        onMatch(body);
        i = j;
        continue;
      }
    }
    result += source[i];
    i++;
  }
  return result;
}

/** Extract `{pick<N>:...}` declarations respecting balanced inner braces (e.g. `{pick1:kick {2+}}`). */
function extractNumberedPickPools(source: string, onPoolEntry: (key: string, body: string) => void): string {
  let result = '';
  let i = 0;
  while (i < source.length) {
    if (source[i] === '{') {
      const m = /^\{pick(\d+):/.exec(source.slice(i, i + 24));
      if (m) {
        let depth = 1;
        let j = i + m[0].length;
        while (j < source.length && depth > 0) {
          if (source[j] === '{') depth++;
          else if (source[j] === '}') depth--;
          j++;
        }
        if (depth === 0) {
          onPoolEntry(m[1], source.slice(i + m[0].length, j - 1));
          i = j;
          continue;
        }
      }
    }
    result += source[i];
    i++;
  }
  return result;
}

export async function resolveVariables(template: string, ctx: VariableContext): Promise<VariableResolutionResult> {
  const usedVariables = new Set<string>();
  const reactEmojis: string[] = [];
  const rawNestedCommands: string[] = [];

  let splitWithPipe = false;
  let working = template.replace(/\{splitArgsWithPipe\}/g, () => {
    usedVariables.add('splitArgsWithPipe');
    splitWithPipe = true;
    return '';
  });

  const args = parseArgsList(ctx.rawArgsString, splitWithPipe);

  // Register numbered pick pools: {pick1:...}, {pick2:...} (does not emit directly)
  const numberedPickPools = new Map<string, string[]>();
  working = extractNumberedPickPools(working, (key, body) => {
    usedVariables.add(`pick${key}`);
    const list = numberedPickPools.get(key) ?? [];
    list.push(body);
    numberedPickPools.set(key, list);
  });

  // Extract {react:...} up to CUSTOM_CMD_MAX_REACTIONS (3)
  working = working.replace(/\{react:([^}]+)\}/g, (_full, emojiRaw: string) => {
    usedVariables.add('react');
    const cleaned = emojiRaw.trim();
    if (cleaned && reactEmojis.length < DISCORD_LIMITS.CUSTOM_CMD_MAX_REACTIONS) {
      reactEmojis.push(cleaned);
    }
    return '';
  });

  // Extract {c!...} nested commands (capped at CUSTOM_CMD_MAX_NESTED_COMMANDS = 5)
  working = extractBalancedDirective(working, 'c!', (cmdBody) => {
    usedVariables.add('c!');
    if (rawNestedCommands.length < DISCORD_LIMITS.CUSTOM_CMD_MAX_NESTED_COMMANDS) {
      rawNestedCommands.push(cmdBody);
    }
  });

  const resolveExpr = (expr: string): string =>
    replaceInnermostBraces(expr, (inner) => {
      // Numbered pick lookup: {pick1}, {pick2}, ...
      const pickPoolMatch = /^pick(\d+)$/.exec(inner);
      if (pickPoolMatch) {
        const pool = numberedPickPools.get(pickPoolMatch[1]);
        if (!pool || pool.length === 0) return '';
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        return resolveExpr(chosen);
      }

      const resolved = lookupSimpleVariable(inner, ctx, args, splitWithPipe);
      if (resolved !== undefined) {
        usedVariables.add(inner);
      }
      return resolved;
    });

  const resolvedText = resolveExpr(working)
    .split('\n')
    .filter((line, idx, arr) => {
      // Remove blank lines left purely by stripped directives while preserving deliberate spacing in normal text
      if (line.trim() === '' && arr.length > 1 && (idx === 0 || idx === arr.length - 1)) {
        return false;
      }
      return true;
    })
    .join('\n')
    .trim();

  const nestedCommands = rawNestedCommands.map((cmd) => resolveExpr(cmd).trim()).filter((cmd) => cmd.length > 0);

  return {
    text: resolvedText,
    splitWithPipe,
    reactEmojis,
    nestedCommands,
    usedVariables: [...usedVariables],
  };
}
