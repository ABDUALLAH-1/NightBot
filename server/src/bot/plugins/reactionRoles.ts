import {
  MessageFlags,
  PermissionsBitField,
  type ButtonInteraction,
  type Guild,
  type MessageReaction,
  type Role,
  type User,
} from 'discord.js';
import { ReactionRolePanelModel } from '../../db/models/Automation.js';

interface PanelRoleEntry {
  emoji?: string;
  roleId: string;
  mode?: string;
}

/**
 * Reaction roles never hand out Administrator/Manage Server roles, managed (integration) roles,
 * or roles at/above NightBot's highest role. Returns a user-facing reason when blocked.
 */
export function reactionRoleBlockReason(guild: Guild, role: Role): string | null {
  if (role.managed || role.id === guild.id) return `Role **${role.name}** cannot be self-assigned.`;
  if (
    role.permissions.has(PermissionsBitField.Flags.Administrator) ||
    role.permissions.has(PermissionsBitField.Flags.ManageGuild)
  ) {
    return `Role Safety: **${role.name}** has Administrator/Manage Server permissions and cannot be self-assigned.`;
  }
  const botTop = guild.members.me?.roles.highest.position ?? 0;
  if (role.position >= botTop) {
    return `NightBot's highest role must sit above **${role.name}** in Server Settings -> Roles.`;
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
  const roleId = interaction.customId.split(':')[1] ?? '';
  const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => null);

  // The button must belong to a published panel that lists this role; a hand-made
  // "nb_rr:<roleId>" button on some other message is ignored.
  const panel = await ReactionRolePanelModel.findOne({
    guildId: interaction.guild.id,
    messageId: interaction.message.id,
    'roles.roleId': roleId,
  }).lean<{ roles?: PanelRoleEntry[]; globalAllowedRoles?: string[]; globalIgnoredRoles?: string[] } | null>();
  if (!panel) {
    await reply('This button is not linked to a reaction role panel.');
    return;
  }

  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  const role = interaction.guild.roles.cache.get(roleId);
  if (!member || !role) {
    await reply('Role no longer exists.');
    return;
  }

  const blocked = reactionRoleBlockReason(interaction.guild, role);
  if (blocked) {
    await reply(blocked);
    return;
  }
  if (!memberPassesPanelFilters([...member.roles.cache.keys()], panel)) {
    await reply('You are not allowed to use this panel.');
    return;
  }

  const entry = (panel.roles ?? []).find((r) => r.roleId === roleId);
  const hasRole = member.roles.cache.has(roleId);
  if (hasRole) {
    if (entry?.mode === 'add_only' || entry?.mode === 'permanent') {
      await reply(`**${role.name}** cannot be removed from this panel.`);
      return;
    }
    await member.roles.remove(roleId, 'NightBot Reaction Roles').catch(() => null);
    await reply(`Removed role **${role.name}**.`);
  } else {
    if (entry?.mode === 'remove_only') {
      await reply(`**${role.name}** can only be removed with this panel.`);
      return;
    }
    await member.roles.add(roleId, 'NightBot Reaction Roles').catch(() => null);
    await reply(`Added role **${role.name}**.`);
  }
}

export async function handleReactionRoleReaction(reaction: MessageReaction, user: User, add: boolean): Promise<void> {
  const guild = reaction.message.guild;
  if (user.bot || !guild) return;
  const panel = await ReactionRolePanelModel.findOne({
    guildId: guild.id,
    messageId: reaction.message.id,
  }).lean<{ roles?: PanelRoleEntry[]; globalAllowedRoles?: string[]; globalIgnoredRoles?: string[] } | null>();
  if (!panel) return;

  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) return;

  const roleEntries = panel.roles ?? [];
  const emojiKey = reaction.emoji.id ?? reaction.emoji.name ?? '';
  const match = roleEntries.find((r) => r.emoji === emojiKey || r.emoji === String(reaction.emoji));
  if (!match) return;

  const role = guild.roles.cache.get(match.roleId);
  if (!role || reactionRoleBlockReason(guild, role)) return;
  if (!memberPassesPanelFilters([...member.roles.cache.keys()], panel)) return;

  if (add && match.mode !== 'remove_only') {
    await member.roles.add(match.roleId, 'NightBot Reaction Role').catch(() => null);
  } else if (!add && match.mode !== 'add_only' && match.mode !== 'permanent') {
    await member.roles.remove(match.roleId, 'NightBot Reaction Role removed').catch(() => null);
  }
}
