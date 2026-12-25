import {
  EmbedBuilder,
  PermissionsBitField,
  type BaseMessageOptions,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type Message,
  type PollData,
} from 'discord.js';
import { NIGHTBOT_BRAND } from '@nightbot/shared';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { loadEnv } from '../../config/env.js';
import { tr, type Text } from '../../i18n/index.js';
import type { ModalAnswer, ModalFile } from '../modalForm.js';

export interface CommandReplyPayload {
  content?: string;
  embed?: EmbedBuilder;
  components?: BaseMessageOptions['components'];
  files?: BaseMessageOptions['files'];
  poll?: PollData;
  ephemeral?: boolean;
  silent?: boolean;
}

export interface UnifiedCommandContext {
  guild: Guild;
  member: GuildMember;
  channelId: string;
  authorId: string;
  authorTag: string;
  commandName: string;
  rawArgs: string;
  args: string[];
  config: GuildConfigDoc;
  repliedMessageAuthorId: string | null;
  /**
   * The duration option of a slash command (already validated), or null when it was left empty.
   * Undefined for prefix commands, where the duration is part of the text.
   */
  explicitDuration?: string | null;
  reply: (payload: CommandReplyPayload | string) => Promise<void>;
  sourceMessage?: Message;
  interaction?: ChatInputCommandInteraction;
  /** The member asked not to be named; nothing staff can read may identify them. */
  anonymous?: boolean;
  /** Answers from the report pop-up, used instead of the reason in `args`. */
  reportForm?: { preset: string; text: string };
  /** Answers from the suggestion pop-up. */
  suggestionForm?: { answers: ModalAnswer[]; files: ModalFile[] };
  /** Set for context-menu runs: a denied command must still answer the deferred reply. */
  alwaysRespond?: boolean;
}

export function buildNightEmbed(
  title: string,
  description: string,
  colorHex: string = NIGHTBOT_BRAND.COLOR_PRIMARY_HEX
): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle(title.slice(0, 256))
    .setDescription(description.slice(0, 4096))
    .setColor(
      Number.parseInt((/^#[0-9a-f]{6}$/i.test(colorHex) ? colorHex : NIGHTBOT_BRAND.COLOR_PRIMARY_HEX).slice(1), 16)
    )
    .setTimestamp();
}

/** The Discord message for a command reply, honoring "Respond with embeds". Replies never ping anyone. */
export function toReplyBody(
  payload: CommandReplyPayload | string,
  cfg: Pick<GuildConfigDoc, 'core'>
): Pick<BaseMessageOptions, 'content' | 'embeds' | 'components' | 'files' | 'allowedMentions'> & { poll?: PollData } {
  const p: CommandReplyPayload = typeof payload === 'string' ? { content: payload } : payload;
  const shared = {
    allowedMentions: { parse: [] },
    ...(p.components ? { components: p.components } : {}),
    ...(p.files ? { files: p.files } : {}),
  };
  if (p.embed) return { embeds: [p.embed], ...shared };
  if (p.poll) return { poll: p.poll };
  if (p.files && !p.content) return shared;
  const text = p.content || tr(cfg, 'Done.');
  if (!cfg.core.respondWithEmbeds) return { content: text, ...shared };
  const embed = new EmbedBuilder()
    .setDescription(text.slice(0, 4096))
    .setColor(Number.parseInt(NIGHTBOT_BRAND.COLOR_PRIMARY_HEX.slice(1), 16));
  return { embeds: [embed], ...shared };
}

export function isMemberAdmin(member: GuildMember): boolean {
  return (
    member.id === member.guild.ownerId ||
    member.permissions.has(PermissionsBitField.Flags.Administrator) ||
    member.permissions.has(PermissionsBitField.Flags.ManageGuild)
  );
}

export function isMemberMod(member: GuildMember, cfg: GuildConfigDoc): boolean {
  if (isMemberAdmin(member)) return true;
  if (cfg.moderation.moderatorRoles.some((rid) => member.roles.cache.has(rid))) return true;
  return (
    member.permissions.has(PermissionsBitField.Flags.ModerateMembers) ||
    member.permissions.has(PermissionsBitField.Flags.BanMembers)
  );
}

/** Roles that make someone a moderator, to let them into a channel. Administrators see every channel anyway. */
export const moderatorRoleIds = (guild: Guild, cfg: GuildConfigDoc): string[] =>
  [...guild.roles.cache.values()]
    .filter(
      (r) =>
        cfg.moderation.moderatorRoles.includes(r.id) ||
        (!r.managed &&
          r.id !== guild.id &&
          !r.permissions.has(PermissionsBitField.Flags.Administrator) &&
          (r.permissions.has(PermissionsBitField.Flags.ModerateMembers) ||
            r.permissions.has(PermissionsBitField.Flags.BanMembers)))
    )
    .map((r) => r.id);

export type CommandPermissionLevel = 'everyone' | 'moderator' | 'admin';

/** Whether a member meets a command's required level (owner/admin > moderator > everyone). */
export function memberMeetsLevel(member: GuildMember, cfg: GuildConfigDoc, level: CommandPermissionLevel): boolean {
  if (level === 'everyone') return true;
  if (level === 'admin') return isMemberAdmin(member);
  return isMemberMod(member, cfg);
}

/**
 * Hierarchy guard for actions against another member: you cannot moderate yourself, the owner,
 * the bot, or anyone whose highest role is not below yours (the owner bypasses the role check).
 * Returns an error message, or null when the action is allowed. A target that is not in the
 * server (e.g. ban by ID) is allowed.
 */
export function checkModerationTarget(actor: GuildMember, target: GuildMember | null, targetId: string): Text | null {
  const guild = actor.guild;
  if (targetId === actor.id) return { text: 'You cannot use this on yourself.' };
  if (targetId === guild.ownerId) return { text: 'You cannot moderate the server owner.' };
  if (targetId === guild.client.user?.id) return { text: 'NightBot cannot moderate itself.' };
  if (!target) return null;
  if (actor.id !== guild.ownerId && target.roles.highest.position >= actor.roles.highest.position) {
    return { text: 'You cannot moderate a member whose highest role is equal to or above yours.' };
  }
  const me = guild.members.me;
  if (me && target.roles.highest.position >= me.roles.highest.position) {
    return { text: "NightBot's highest role must be above this member's highest role." };
  }
  return null;
}

export function parseSnowflake(arg: string | undefined): string | null {
  if (!arg) return null;
  const cleaned = arg
    .replace(/^<[@#][!&]?/, '')
    .replace(/>$/, '')
    .trim();
  return /^\d{17,21}$/.test(cleaned) ? cleaned : null;
}

export async function resolveGuildMember(guild: Guild, rawArg: string | undefined): Promise<GuildMember | null> {
  const id = parseSnowflake(rawArg);
  if (id) {
    return guild.members.fetch(id).catch(() => null);
  }
  if (!rawArg) return null;
  const clean = rawArg.replace(/^@/, '').toLowerCase();
  const cached = guild.members.cache.find(
    (m) => m.user.username.toLowerCase() === clean || m.displayName.toLowerCase() === clean
  );
  if (cached) return cached;
  const searched = await guild.members.fetch({ query: rawArg, limit: 1 }).catch(() => null);
  return searched?.first() ?? null;
}

export function dashboardUrlForGuild(guildId: string, subPath = ''): string {
  const env = loadEnv();
  const cleanSub = subPath.startsWith('/') ? subPath : subPath ? `/${subPath}` : '';
  return `${env.publicUrl}/dashboard/${guildId}${cleanSub}`;
}
