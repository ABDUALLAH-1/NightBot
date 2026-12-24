import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionsBitField,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
  type MessageReaction,
  type Role,
  type User,
} from 'discord.js';
import { ReactionRolePanelModel } from '../../db/models/Automation.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { tr, trText, type Text } from '../../i18n/index.js';

export interface PanelRoleEntry {
  emoji?: string;
  label?: string;
  style?: string;
  roleId: string;
  mode?: string;
}

interface Panel {
  roles?: PanelRoleEntry[];
  globalAllowedRoles?: string[];
  globalIgnoredRoles?: string[];
  dmOnToggle?: boolean;
}

const BUTTON_STYLES: Record<string, ButtonStyle> = {
  blurple: ButtonStyle.Primary,
  green: ButtonStyle.Success,
  red: ButtonStyle.Danger,
};

/** The role buttons of a published panel, five in a row. Roles that no longer exist are skipped. */
export function panelButtonRows(guild: Guild, entries: PanelRoleEntry[]): ActionRowBuilder<ButtonBuilder>[] {
  const buttons = entries.flatMap((entry, idx) => {
    const role = guild.roles.cache.get(entry.roleId);
    if (!role) return [];
    const button = new ButtonBuilder()
      .setCustomId(`nb_rr:${entry.roleId}:${idx}`)
      .setLabel((entry.label || role.name).slice(0, 80))
      .setStyle(BUTTON_STYLES[entry.style ?? ''] ?? ButtonStyle.Secondary);
    if (entry.emoji) button.setEmoji(entry.emoji);
    return [button];
  });
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < buttons.length; i += 5) {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(i, i + 5)));
  }
  return rows;
}

async function tellMember(panel: Panel, member: GuildMember, role: Role, guild: Guild, added: boolean): Promise<void> {
  if (!panel.dmOnToggle) return;
  const cfg = await getGuildConfig(guild.id);
  const text = added
    ? tr(cfg, 'You now have the role **{name}** in **{server}**.', { name: role.name, server: guild.name })
    : tr(cfg, 'The role **{name}** in **{server}** was taken away.', { name: role.name, server: guild.name });
  await member.send(text).catch(() => null);
}

/**
 * Reaction roles never hand out Administrator/Manage Server roles, managed (integration) roles,
 * or roles at/above NightBot's highest role. Returns a user-facing reason when blocked.
 */
export function reactionRoleBlockReason(guild: Guild, role: Role): Text | null {
  if (role.managed || role.id === guild.id)
    return { text: 'Role **{name}** cannot be self-assigned.', vars: { name: role.name } };
  if (
    role.permissions.has(PermissionsBitField.Flags.Administrator) ||
    role.permissions.has(PermissionsBitField.Flags.ManageGuild)
  ) {
    return {
      text: 'Role Safety: **{name}** has Administrator/Manage Server permissions and cannot be self-assigned.',
      vars: {
        name: role.name,
      },
    };
  }
  const botTop = guild.members.me?.roles.highest.position ?? 0;
  if (role.position >= botTop) {
    return {
      text: "NightBot's highest role must sit above **{name}** in Server Settings -> Roles.",
      vars: {
        name: role.name,
      },
    };
  }
  return null;
}

function memberPassesPanelFilters(
  memberRoleIds: string[],
  panel: { globalAllowedRoles?: string[]; globalIgnoredRoles?: string[] }
): boolean {
  const allowed = panel.globalAllowedRoles ?? [];
  const ignored = panel.globalIgnoredRoles ?? [];
  if (ignored.some((r) => memberRoleIds.includes(r))) return false;
  if (allowed.length > 0 && !allowed.some((r) => memberRoleIds.includes(r))) return false;
  return true;
}

export async function handleReactionRoleButton(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const cfg = await getGuildConfig(interaction.guild.id);
  const roleId = interaction.customId.split(':')[1] ?? '';
  const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => null);

  // The button must belong to a published panel that lists this role; a hand-made
  // "nb_rr:<roleId>" button on some other message is ignored.
  const panel = await ReactionRolePanelModel.findOne({
    guildId: interaction.guild.id,
    messageId: interaction.message.id,
    'roles.roleId': roleId,
  }).lean<Panel | null>();
  if (!panel) {
    await reply(tr(cfg, 'This button is not linked to a reaction role panel.'));
    return;
  }

  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  const role = interaction.guild.roles.cache.get(roleId);
  if (!member || !role) {
    await reply(tr(cfg, 'Role no longer exists.'));
    return;
  }

  const blocked = reactionRoleBlockReason(interaction.guild, role);
  if (blocked) {
    await reply(trText(cfg, blocked));
    return;
  }
  if (!memberPassesPanelFilters([...member.roles.cache.keys()], panel)) {
    await reply(tr(cfg, 'You are not allowed to use this panel.'));
    return;
  }

  const entry = (panel.roles ?? []).find((r) => r.roleId === roleId);
  const hasRole = member.roles.cache.has(roleId);
  if (hasRole) {
    if (entry?.mode === 'add_only' || entry?.mode === 'permanent') {
      await reply(tr(cfg, '**{name}** cannot be removed from this panel.', { name: role.name }));
      return;
    }
    await member.roles.remove(roleId, tr(cfg, 'Reaction Roles')).catch(() => null);
    await reply(tr(cfg, 'Removed role **{name}**.', { name: role.name }));
    await tellMember(panel, member, role, interaction.guild, false);
  } else {
    if (entry?.mode === 'remove_only') {
      await reply(tr(cfg, '**{name}** can only be removed with this panel.', { name: role.name }));
      return;
    }
    await member.roles.add(roleId, tr(cfg, 'Reaction Roles')).catch(() => null);
    await reply(tr(cfg, 'Added role **{name}**.', { name: role.name }));
    await tellMember(panel, member, role, interaction.guild, true);
  }
}

export async function handleReactionRoleReaction(reaction: MessageReaction, user: User, add: boolean): Promise<void> {
  const guild = reaction.message.guild;
  if (user.bot || !guild) return;
  const panel = await ReactionRolePanelModel.findOne({
    guildId: guild.id,
    messageId: reaction.message.id,
  }).lean<Panel | null>();
  if (!panel) return;

  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) return;

  const cfg = await getGuildConfig(guild.id);
  const roleEntries = panel.roles ?? [];
  const emojiKey = reaction.emoji.id ?? reaction.emoji.name ?? '';
  const match = roleEntries.find((r) => r.emoji === emojiKey || r.emoji === String(reaction.emoji));
  if (!match) return;

  const role = guild.roles.cache.get(match.roleId);
  if (!role || reactionRoleBlockReason(guild, role)) return;
  if (!memberPassesPanelFilters([...member.roles.cache.keys()], panel)) return;

  if (add && match.mode !== 'remove_only') {
    await member.roles.add(match.roleId, tr(cfg, 'Reaction Roles')).catch(() => null);
    await tellMember(panel, member, role, guild, true);
  } else if (!add && match.mode !== 'add_only' && match.mode !== 'permanent') {
    await member.roles.remove(match.roleId, tr(cfg, 'Reaction Roles')).catch(() => null);
    await tellMember(panel, member, role, guild, false);
  }
}
