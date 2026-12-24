import { PermissionsBitField, type Guild, type GuildChannel, type GuildMember, type Role } from 'discord.js';

/** One difference inside an update. `id` matches a `subEvents` id in the shared log catalog. */
export interface LogChange {
  id: string;
  text: string;
}

const NONE = '*none*';
const show = (value: unknown) => (value === null || value === undefined || value === '' ? NONE : String(value));
const yesNo = (value: unknown) => (value ? 'yes' : 'no');

function changed(id: string, label: string, before: unknown, after: unknown, format = show): LogChange[] {
  if ((before ?? null) === (after ?? null)) return [];
  return [{ id, text: `**${label}:** ${format(before)} → ${format(after)}`.slice(0, 500) }];
}

type OverwriteLike = { id: string; allow: { bitfield: bigint }; deny: { bitfield: bigint } };

function overwritesDiffer(a: Map<string, OverwriteLike>, b: Map<string, OverwriteLike>): string[] {
  const ids = new Set([...a.keys(), ...b.keys()]);
  return [...ids].filter((id) => {
    const x = a.get(id);
    const y = b.get(id);
    return x?.allow.bitfield !== y?.allow.bitfield || x?.deny.bitfield !== y?.deny.bitfield;
  });
}

export function describeChannelChanges(before: GuildChannel, after: GuildChannel): LogChange[] {
  const a = before as GuildChannel & Record<string, unknown>;
  const b = after as GuildChannel & Record<string, unknown>;
  const category = (id: unknown) => (id ? `<#${String(id)}>` : NONE);
  const changes = [
    ...changed('name', 'Name', a.name, b.name),
    ...changed('topic', 'Topic', a.topic, b.topic),
    ...changed('category', 'Category', a.parentId, b.parentId, category),
    ...changed('slowmode', 'Slowmode (seconds)', a.rateLimitPerUser, b.rateLimitPerUser),
    ...changed('nsfw', 'Age-restricted', a.nsfw, b.nsfw, yesNo),
    ...changed('bitrate', 'Bitrate', a.bitrate, b.bitrate),
    ...changed('userLimit', 'User limit', a.userLimit, b.userLimit),
  ];
  const touched = overwritesDiffer(
    before.permissionOverwrites.cache as unknown as Map<string, OverwriteLike>,
    after.permissionOverwrites.cache as unknown as Map<string, OverwriteLike>
  );
  if (touched.length > 0) {
    const names = touched.slice(0, 10).map((id) => {
      if (id === after.guild.id) return '@everyone';
      return after.guild.roles?.cache.has(id) ? `<@&${id}>` : `<@${id}>`;
    });
    changes.push({ id: 'permissions', text: `**Permissions changed for:** ${names.join(', ')}` });
  }
  return changes;
}

export function describeRoleChanges(before: Role, after: Role): LogChange[] {
  const changes = [
    ...changed('name', 'Name', before.name, after.name),
    ...changed('color', 'Color', before.hexColor, after.hexColor),
    ...changed('hoist', 'Shown separately', before.hoist, after.hoist, yesNo),
    ...changed('mentionable', 'Mentionable', before.mentionable, after.mentionable, yesNo),
  ];
  if (before.icon !== after.icon) changes.push({ id: 'icon', text: '**Icon** changed' });
  if (before.permissions.bitfield !== after.permissions.bitfield) {
    const added = new PermissionsBitField(after.permissions.bitfield & ~before.permissions.bitfield).toArray();
    const removed = new PermissionsBitField(before.permissions.bitfield & ~after.permissions.bitfield).toArray();
    const parts = [
      added.length ? `added ${added.join(', ')}` : '',
      removed.length ? `removed ${removed.join(', ')}` : '',
    ].filter(Boolean);
    changes.push({ id: 'permissions', text: `**Permissions:** ${parts.join('; ')}`.slice(0, 900) });
  }
  return changes;
}

export function describeMemberChanges(before: GuildMember, after: GuildMember): LogChange[] {
  const changes = changed('nickname', 'Nickname', before.nickname, after.nickname);

  const added = [...after.roles.cache.keys()].filter((id) => !before.roles.cache.has(id));
  const removed = [...before.roles.cache.keys()].filter((id) => !after.roles.cache.has(id));
  if (added.length || removed.length) {
    const parts = [...added.map((id) => `+ <@&${id}>`), ...removed.map((id) => `- <@&${id}>`)];
    changes.push({ id: 'roles', text: `**Roles:** ${parts.join(' ')}`.slice(0, 900) });
  }

  // Discord leaves an expired timeout's date in place, so only dates in the future count as "timed out".
  const until = (m: GuildMember) => {
    const at = m.communicationDisabledUntilTimestamp;
    return at && at > Date.now() ? at : null;
  };
  if (until(before) !== until(after)) {
    const at = until(after);
    changes.push({
      id: 'timeout',
      text: at ? `**Timed out until** <t:${Math.floor(at / 1000)}:f>` : '**Timeout removed**',
    });
  }
  return changes;
}

export function describeServerChanges(before: Guild, after: Guild): LogChange[] {
  const changes = [
    ...changed('name', 'Name', before.name, after.name),
    ...changed('description', 'Description', before.description, after.description),
    ...changed('owner', 'Owner', before.ownerId, after.ownerId, (id) => `<@${String(id)}>`),
    ...changed('verification', 'Verification level', before.verificationLevel, after.verificationLevel),
    ...changed('vanity', 'Vanity link', before.vanityURLCode, after.vanityURLCode),
  ];
  if ((before.icon ?? null) !== (after.icon ?? null)) changes.push({ id: 'icon', text: '**Icon** changed' });
  if ((before.banner ?? null) !== (after.banner ?? null)) changes.push({ id: 'banner', text: '**Banner** changed' });
  return changes;
}
