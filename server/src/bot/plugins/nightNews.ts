import {
  ActionRowBuilder,
  ComponentType,
  EmbedBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  type BaseMessageOptions,
  type ButtonBuilder,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
  type MessageCreateOptions,
  type StringSelectMenuInteraction,
} from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import type { SubscriberDoc } from '../../db/models/NightNews.js';
import { tr } from '../../i18n/index.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { SUBSCRIBE_ID, subscribeRow, UNSUBSCRIBE_PREFIX, unsubscribeButton } from '../../services/nightNewsMessage.js';
import {
  forgetSubscriber,
  isSubscribed,
  subscribe,
  subscriberRoles,
  unsubscribe,
} from '../../services/nightNewsSubscribers.js';
import { resolveVariables } from '../../services/variableEngine.js';

const PICK_ID = 'nb_nn:pick';
const MESSAGE_LENGTH = 2000;

export const isNightNewsButton = (id: string) => id === SUBSCRIBE_ID || id.startsWith(UNSUBSCRIBE_PREFIX);
export const isNightNewsMenu = (id: string) => id === PICK_ID;

type Answer = Pick<BaseMessageOptions, 'components'> & { content: string };

const stopRow = (guildId: string, cfg: GuildConfigDoc) =>
  new ActionRowBuilder<ButtonBuilder>().addComponents(unsubscribeButton(guildId, cfg));

/** Subscribes, or first asks which roles when there are several. */
export async function startSubscribing(
  member: GuildMember,
  cfg: GuildConfigDoc,
  via: SubscriberDoc['via'],
  chosen?: string[]
): Promise<Answer> {
  const { guild } = member;
  const roles = subscriberRoles(guild, cfg);
  if (cfg.enabledPlugins?.nightnews && !chosen && roles.length > 1) {
    const active = await isSubscribed(member, cfg);
    const menu = new StringSelectMenuBuilder()
      .setCustomId(PICK_ID)
      .setPlaceholder(tr(cfg, 'Pick what you want to get'))
      .setMinValues(1)
      .setMaxValues(roles.length)
      .addOptions(
        roles.map((id) => ({
          label: guild.roles.cache.get(id)!.name.slice(0, 100),
          value: id,
          default: active && member.roles.cache.has(id),
        }))
      );
    return {
      content: tr(cfg, 'Pick what you want to get from **{server}** in your DMs. You can stop at any time.', {
        server: guild.name,
      }),
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
    };
  }

  const outcome = await subscribe(member, cfg, via, chosen);
  if (outcome === 'off') return { content: tr(cfg, 'NightNews is off in this server.') };
  if (outcome === 'cannot_give') {
    return { content: tr(cfg, 'NightBot could not give you the role. Please tell the staff.') };
  }
  const fixed = tr(cfg, 'You will get NightNews from **{server}** in your DMs. You can stop at any time.', {
    server: guild.name,
  });
  const custom = cfg.nightNews.confirmText && (await fill(cfg.nightNews.confirmText, guild, member));
  // The fixed line stays, so nobody is surprised by the DMs.
  return { content: custom ? `${custom}\n-# ${fixed}` : fixed, components: [stopRow(guild.id, cfg)] };
}

async function fill(text: string, guild: Guild, member?: GuildMember): Promise<string> {
  const resolved = await resolveVariables(text, {
    scope: 'nightnews',
    guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount, iconURL: guild.iconURL() },
    ...(member && {
      user: {
        id: member.id,
        username: member.user.username,
        globalName: member.user.globalName,
        nickname: member.nickname,
      },
    }),
  });
  return resolved.text;
}

/** The message staff post so members can subscribe. */
export async function inviteMessage(guild: Guild, cfg: GuildConfigDoc): Promise<MessageCreateOptions> {
  const title = cfg.nightNews.inviteText
    ? await fill(cfg.nightNews.inviteText, guild)
    : tr(cfg, '**Never miss the news of {server}.**', { server: guild.name });
  const what = tr(cfg, 'Press the button to get NightNews in your DMs. You can stop at any time.');
  return { content: `${title}\n-# ${what}`, components: [subscribeRow(cfg)], allowedMentions: { parse: [] } };
}

export async function handleNightNewsButton(interaction: ButtonInteraction): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const answer = async (body: Answer) =>
    void (await interaction.editReply({ ...body, allowedMentions: { parse: [] } }));

  if (interaction.customId === SUBSCRIBE_ID) {
    if (!interaction.guild) return;
    const cfg = await getGuildConfig(interaction.guild.id);
    const member = await interaction.guild.members.fetch(interaction.user.id);
    return answer(await startSubscribing(member, cfg, 'button'));
  }

  // From a DM, so the server is in the button.
  const guildId = interaction.customId.slice(UNSUBSCRIBE_PREFIX.length);
  const guild = interaction.client.guilds.cache.get(guildId);
  if (!guild) {
    await forgetSubscriber(guildId, interaction.user.id);
    return answer({ content: tr({}, 'You get no more NightNews from this server.') });
  }
  const cfg = await getGuildConfig(guildId);
  await unsubscribe(guild, interaction.user.id, cfg);
  await answer(stopped(guild, cfg));
}

const stopped = (guild: Guild, cfg: GuildConfigDoc): Answer => ({
  content: tr(cfg, 'You get no more NightNews from **{server}**.', { server: guild.name }),
});

export async function handleNightNewsMenu(interaction: StringSelectMenuInteraction): Promise<void> {
  const { guild } = interaction;
  if (!guild) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const cfg = await getGuildConfig(guild.id);
  const member = await guild.members.fetch(interaction.user.id);
  await interaction.editReply(await startSubscribing(member, cfg, 'button', interaction.values));
}

/** `/nightnews subscribe | unsubscribe | status` */
export async function runNightNewsAction(
  action: string | undefined,
  member: GuildMember,
  cfg: GuildConfigDoc
): Promise<Answer> {
  const { guild } = member;
  if (action === 'unsubscribe') {
    await unsubscribe(guild, member.id, cfg);
    return stopped(guild, cfg);
  }
  if (!cfg.enabledPlugins?.nightnews) return { content: tr(cfg, 'NightNews is off in this server.') };
  if (action === 'subscribe') return startSubscribing(member, cfg, 'command');
  return (await isSubscribed(member, cfg))
    ? {
        content: tr(cfg, 'You get NightNews from **{server}** in your DMs.', { server: guild.name }),
        components: [stopRow(guild.id, cfg)],
      }
    : {
        content: tr(cfg, 'You do not get NightNews from **{server}**.', { server: guild.name }),
        components: [subscribeRow(cfg)],
      };
}

/** Says on a Reaction Roles panel which of its roles send DMs. Only then does picking one count as subscribing. */
export function announceNightNews(
  message: MessageCreateOptions,
  guild: Guild,
  panelRoles: string[],
  cfg: GuildConfigDoc
): { announced: string[]; message: MessageCreateOptions } {
  const announced = cfg.enabledPlugins?.nightnews
    ? subscriberRoles(guild, cfg).filter((id) => panelRoles.includes(id))
    : [];
  if (announced.length === 0) return { announced, message };
  const names = announced.map((id) => `**${guild.roles.cache.get(id)!.name}**`).join(', ');
  const notice = tr(cfg, 'With {roles} you also get NightNews in your DMs. You can stop at any time.', {
    roles: names,
  });
  const note = `-# ${notice}`;
  if (message.flags === MessageFlags.IsComponentsV2) {
    const line = { type: ComponentType.TextDisplay, content: note };
    return {
      announced,
      message: { ...message, components: [...(message.components ?? []), line] as MessageCreateOptions['components'] },
    };
  }
  const content = message.content ? `${message.content}\n${note}` : note;
  if (content.length <= MESSAGE_LENGTH) return { announced, message: { ...message, content } };
  return {
    announced,
    message: { ...message, embeds: [...(message.embeds ?? []), new EmbedBuilder().setDescription(notice)] },
  };
}

/** What to add to the answer when someone picked a Subscriber Role in a panel. */
export function pickedNote(result: 'subscribed' | 'ask' | 'other', cfg: GuildConfigDoc) {
  if (result === 'subscribed') {
    return { line: tr(cfg, 'You will also get NightNews in your DMs. You can stop at any time.'), rows: [] };
  }
  if (result === 'ask') {
    return {
      line: tr(cfg, 'This role can also send you NightNews in your DMs. Press the button if you want that.'),
      rows: [subscribeRow(cfg)],
    };
  }
  return null;
}
