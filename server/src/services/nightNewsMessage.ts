import type { MessagePayload, NightNewsIssueInput } from '@nightbot/shared';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags,
  type Guild,
  type GuildMember,
  type MessageCreateOptions,
} from 'discord.js';
import type { GuildConfigDoc } from '../db/models/GuildConfig.js';
import { tr } from '../i18n/index.js';
import { mapButtonStyle, renderMessagePayload } from './messageRenderer.js';

type Config = Pick<GuildConfigDoc, 'core' | 'nightNews'>;

/** Discord's limits: rows of a normal message, and all parts of one in the newer layout. */
const MAX_ROWS = 5;
const MAX_PARTS = 40;

export const SUBSCRIBE_ID = 'nb_nn:on';
export const UNSUBSCRIBE_PREFIX = 'nb_nn:off:';

const BUTTON_LABEL = 80;

export const subscribeButton = (cfg: Config): ButtonBuilder =>
  new ButtonBuilder()
    .setCustomId(SUBSCRIBE_ID)
    .setLabel((cfg.nightNews.button.label || tr(cfg, 'Subscribe')).slice(0, BUTTON_LABEL))
    .setStyle(mapButtonStyle(cfg.nightNews.button.style));

export const subscribeRow = (cfg: Config) => new ActionRowBuilder<ButtonBuilder>().addComponents(subscribeButton(cfg));

/** Carries the server, because a DM does not belong to one. */
export const unsubscribeButton = (guildId: string, cfg: Config): ButtonBuilder =>
  new ButtonBuilder()
    .setCustomId(`${UNSUBSCRIBE_PREFIX}${guildId}`)
    .setLabel(tr(cfg, 'Unsubscribe'))
    .setStyle(ButtonStyle.Secondary);

/** Adds a row of buttons below a message in either layout. */
export function withRow(body: MessageCreateOptions, row: ActionRowBuilder<ButtonBuilder>): MessageCreateOptions {
  return { ...body, components: [...(body.components ?? []), row.toJSON()] };
}

const partsIn = (value: unknown): number =>
  Array.isArray(value)
    ? value.reduce<number>((n, c: { components?: unknown; accessory?: unknown }) => {
        return n + 1 + partsIn(c.components) + (c.accessory ? 1 : 0);
      }, 0)
    : 0;

/** Adds the Subscribe button to another plugin's message, if staff chose that and it has room. */
export function offerNightNews(
  body: MessageCreateOptions,
  place: keyof GuildConfigDoc['nightNews']['showIn'],
  cfg: Pick<GuildConfigDoc, 'core' | 'nightNews' | 'enabledPlugins'>
): MessageCreateOptions {
  if (!cfg.enabledPlugins?.nightnews || !cfg.nightNews.showIn[place]) return body;
  const parts = JSON.parse(JSON.stringify(body.components ?? [])) as unknown[];
  const hasRoom =
    body.flags === MessageFlags.IsComponentsV2 ? partsIn(parts) + 2 <= MAX_PARTS : parts.length < MAX_ROWS;
  return hasRoom ? withRow(body, subscribeRow(cfg)) : body;
}

const guildVar = (guild: Guild) => ({
  id: guild.id,
  name: guild.name,
  memberCount: guild.memberCount,
  iconURL: guild.iconURL(),
});

/** The DM for one Subscriber. It always says which server it is from, and how to stop it. */
export async function buildDm(
  message: MessagePayload,
  member: GuildMember,
  cfg: Config
): Promise<MessageCreateOptions> {
  const { guild } = member;
  const body = await renderMessagePayload(message, {
    scope: 'nightnews',
    guild: guildVar(guild),
    user: {
      id: member.id,
      username: member.user.username,
      globalName: member.user.globalName,
      nickname: member.nickname,
      avatarURL: member.displayAvatarURL(),
      createdAtMs: member.user.createdTimestamp,
      joinedAtMs: member.joinedTimestamp,
    },
  });
  const origin = new ButtonBuilder()
    .setCustomId('nb_nn:from')
    .setLabel(tr(cfg, 'From {server}', { server: guild.name }).slice(0, BUTTON_LABEL))
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(true);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(unsubscribeButton(guild.id, cfg), origin);
  return { ...withRow(body, row), allowedMentions: { parse: [] } };
}

/** A post is not for one member, so names become "everyone" and pictures become the server's. */
function forEveryone(message: MessagePayload, guild: Guild, cfg: Config): MessagePayload {
  const json = JSON.stringify(message)
    .replace(/\{user\.(?:static)?avatar(?:URL)?\}/gi, guild.iconURL() ?? '')
    .replace(/\{user(?:\.\w+)?\}/g, tr(cfg, 'everyone'));
  return JSON.parse(json) as MessagePayload;
}

export async function buildChannelPost(
  message: MessagePayload,
  post: NightNewsIssueInput['channelPost'],
  guild: Guild,
  cfg: Config
): Promise<MessageCreateOptions> {
  const body = await renderMessagePayload(forEveryone(message, guild, cfg), {
    scope: 'nightnews',
    guild: guildVar(guild),
  });
  const pingRole = post.ping === 'role' ? post.pingRoleId : null;
  const ping = post.ping === 'everyone' ? '@everyone' : pingRole ? `<@&${pingRole}>` : '';
  if (ping && body.flags === MessageFlags.IsComponentsV2) {
    const line = { type: ComponentType.TextDisplay, content: ping };
    body.components = [line, ...(body.components ?? [])] as MessageCreateOptions['components'];
  } else if (ping) {
    body.content = body.content ? `${ping}\n${body.content}` : ping;
  }
  // Whatever the text says, only the chosen ping reaches anyone.
  body.allowedMentions = {
    parse: post.ping === 'everyone' ? ['everyone'] : [],
    ...(pingRole ? { roles: [pingRole] } : {}),
  };
  return post.subscribeButton ? withRow(body, subscribeRow(cfg)) : body;
}
