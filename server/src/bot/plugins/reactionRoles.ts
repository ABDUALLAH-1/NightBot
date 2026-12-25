import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionsBitField,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
  StringSelectMenuBuilder,
  type MessageReaction,
  type StringSelectMenuInteraction,
  type Role,
  type User,
} from 'discord.js';
import { ReactionRolePanelModel } from '../../db/models/Automation.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { noteRoleDropped, noteRolePicked } from '../../services/nightNewsSubscribers.js';
import { tr, trText, type Text } from '../../i18n/index.js';
import { pickedNote } from './nightNews.js';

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
  /** Roles the published panel says send NightNews DMs. */
  nightNewsRoles?: string[];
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

/** One menu with every role of the panel. */
export function panelMenuRow(guild: Guild, entries: PanelRoleEntry[], maxOne: boolean, placeholder: string) {
  const options = entries.flatMap((entry) => {
    const role = guild.roles.cache.get(entry.roleId);
    if (!role) return [];
    return {
      label: (entry.label || role.name).slice(0, 100),
      value: role.id,
      ...(entry.emoji ? { emoji: entry.emoji } : {}),
    };
  });
  const unique = [...new Map(options.map((o) => [o.value, o])).values()].slice(0, 25);
  if (unique.length === 0) return [];
  const menu = new StringSelectMenuBuilder()
    .setCustomId(MENU_ID)
    .setPlaceholder(placeholder)
    .setMinValues(1)
    .setMaxValues(maxOne ? 1 : unique.length)
    .addOptions(unique);
  return [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)];
}

export const MENU_ID = 'nb_rrs';

/** Picking a role gives it, and picking it again takes it away. */
export async function handleReactionRoleMenu(interaction: StringSelectMenuInteraction): Promise<void> {
  const { guild } = interaction;
  if (!guild) return;
  const cfg = await getGuildConfig(guild.id);
  // Sent again as it is, so the same choice can be picked a second time.
  await interaction.update({ components: interaction.message.components }).catch(() => null);
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  const tell = (content: string) =>
    interaction
      .followUp({
        content,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
        ...(rows.length > 0 && { components: rows.slice(0, 1) }),
      })
      .catch(() => null);

  const panel = await ReactionRolePanelModel.findOne({
    guildId: guild.id,
    messageId: interaction.message.id,
    creationType: 'dropdown',
  }).lean<(Panel & { maxOne?: boolean }) | null>();
  const member = panel && (await guild.members.fetch(interaction.user.id).catch(() => null));
  if (!panel || !member) {
    await tell(tr(cfg, 'This menu is not linked to a reaction role panel.'));
    return;
  }
  if (!memberPassesPanelFilters([...member.roles.cache.keys()], panel)) {
    await tell(tr(cfg, 'You are not allowed to use this panel.'));
    return;
  }

  const entries = panel.roles ?? [];
  const held = new Set(member.roles.cache.keys());
  const picked = entries.filter((e) => interaction.values.includes(e.roleId)).slice(0, panel.maxOne ? 1 : 25);
  const lines: string[] = [];
  const change = async (entry: PanelRoleEntry, add: boolean) => {
    const role = guild.roles.cache.get(entry.roleId);
    if (!role) return lines.push(tr(cfg, 'Role no longer exists.'));
    const blocked = reactionRoleBlockReason(guild, role);
    if (blocked) return lines.push(trText(cfg, blocked));
    if (!add && (entry.mode === 'add_only' || entry.mode === 'permanent')) {
      return lines.push(tr(cfg, '**{name}** cannot be removed from this panel.', { name: role.name }));
    }
    if (add && entry.mode === 'remove_only') {
      return lines.push(tr(cfg, '**{name}** can only be removed with this panel.', { name: role.name }));
    }
    const done = await (
      add
        ? member.roles.add(role.id, tr(cfg, 'Reaction Roles'))
        : member.roles.remove(role.id, tr(cfg, 'Reaction Roles'))
    )
      .then(() => true)
      .catch(() => false);
    if (!done) return;
    lines.push(
      add
        ? tr(cfg, 'Added role **{name}**.', { name: role.name })
        : tr(cfg, 'Removed role **{name}**.', { name: role.name })
    );
    if (add) {
      const note = pickedNote(await noteRolePicked(member, role.id, panel.nightNewsRoles ?? [], cfg), cfg);
      if (note && !lines.includes(note.line)) lines.push(note.line);
      rows.push(...(note?.rows ?? []));
    } else {
      await noteRoleDropped(member, role.id, cfg);
    }
    await tellMember(panel, member, role, guild, add);
  };

  for (const entry of picked) await change(entry, !held.has(entry.roleId));
  // With one choice only, a new role takes the place of the others from this panel.
  const gained = panel.maxOne && picked[0] && !held.has(picked[0].roleId);
  if (gained) {
    for (const entry of entries) {
      if (entry.roleId !== picked[0]!.roleId && held.has(entry.roleId)) await change(entry, false);
    }
  }
  await tell(lines.join('\n') || tr(cfg, 'Nothing changed.'));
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
  const reply = (content: string, components: ActionRowBuilder<ButtonBuilder>[] = []) =>
    interaction
      .reply({ content, flags: MessageFlags.Ephemeral, ...(components.length > 0 && { components }) })
      .catch(() => null);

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
    await noteRoleDropped(member, roleId, cfg);
    await reply(tr(cfg, 'Removed role **{name}**.', { name: role.name }));
    await tellMember(panel, member, role, interaction.guild, false);
  } else {
    if (entry?.mode === 'remove_only') {
      await reply(tr(cfg, '**{name}** can only be removed with this panel.', { name: role.name }));
      return;
    }
    const given = await member.roles
      .add(roleId, tr(cfg, 'Reaction Roles'))
      .then(() => true)
      .catch(() => false);
    if (!given) {
      await reply(tr(cfg, 'NightBot could not give you the role. Please tell the staff.'));
      return;
    }
    const note = pickedNote(await noteRolePicked(member, roleId, panel.nightNewsRoles ?? [], cfg), cfg);
    const added = tr(cfg, 'Added role **{name}**.', { name: role.name });
    await reply(note ? `${added}\n${note.line}` : added, note?.rows);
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
    const given = await member.roles.add(match.roleId, tr(cfg, 'Reaction Roles')).catch(() => null);
    // Nobody can be asked after a reaction, so an older panel without the notice never subscribes.
    if (given) await noteRolePicked(member, match.roleId, panel.nightNewsRoles ?? [], cfg);
    await tellMember(panel, member, role, guild, true);
  } else if (!add && match.mode !== 'add_only' && match.mode !== 'permanent') {
    await member.roles.remove(match.roleId, tr(cfg, 'Reaction Roles')).catch(() => null);
    await noteRoleDropped(member, match.roleId, cfg);
    await tellMember(panel, member, role, guild, false);
  }
}
