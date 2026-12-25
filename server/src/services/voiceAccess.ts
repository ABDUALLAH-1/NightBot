import { OverwriteType, PermissionFlagsBits, type OverwriteData } from 'discord.js';
import type { SavedAccess, TempVoiceDoc } from '../db/models/Voice.js';

const { ViewChannel, Connect, Speak, SendMessages, ReadMessageHistory, EmbedLinks, ManageChannels, MoveMembers } =
  PermissionFlagsBits;

export interface VoiceSurroundings {
  everyoneId: string;
  botId: string;
  moderatorRoleIds: string[];
  /** What NightBot may do in the server, or null when it is an administrator. */
  botPermissions: bigint | null;
}

type Access = Pick<TempVoiceDoc, 'ownerId' | 'locked' | 'hidden' | 'allowedIds' | 'bannedIds'> & {
  base: SavedAccess[];
};

/**
 * Who may see and join a Temporary Channel. Always worked out from the saved permissions of the Creator
 * Channel, never from the current ones, so locking and unlocking in any order cannot open it further.
 */
export function voiceOverwrites(access: Access, around: VoiceSurroundings): OverwriteData[] {
  const { ownerId, locked, hidden, allowedIds, bannedIds } = access;
  const { everyoneId, botId, moderatorRoleIds, botPermissions } = around;
  const entries = new Map(
    access.base.map((o) => [o.id, { type: o.type, allow: BigInt(o.allow), deny: BigInt(o.deny) }])
  );
  const change = (id: string, type: OverwriteType, allow: bigint, deny: bigint) => {
    const old = entries.get(id) ?? { type, allow: 0n, deny: 0n };
    entries.set(id, { type: old.type, allow: (old.allow | allow) & ~deny, deny: (old.deny & ~allow) | deny });
  };

  const closed = (locked ? Connect : 0n) | (hidden ? ViewChannel : 0n);
  if (closed) {
    change(everyoneId, OverwriteType.Role, 0n, closed);
    // A role that is let in by name would still get past @everyone.
    for (const [id, { type }] of [...entries]) if (type === OverwriteType.Role) change(id, type, 0n, closed);
    for (const id of moderatorRoleIds) change(id, OverwriteType.Role, ViewChannel | Connect, 0n);
  }
  for (const id of allowedIds) change(id, OverwriteType.Member, ViewChannel | Connect, 0n);
  for (const id of bannedIds) change(id, OverwriteType.Member, 0n, Connect);
  change(ownerId, OverwriteType.Member, ViewChannel | Connect | Speak, 0n);
  // Without this NightBot would lose sight of hidden channels, and could never delete them.
  change(
    botId,
    OverwriteType.Member,
    ViewChannel | Connect | SendMessages | ReadMessageHistory | EmbedLinks | ManageChannels | MoveMembers,
    0n
  );

  // Discord refuses everything when one permission is among them that the bot does not have itself.
  const mask = botPermissions ?? ~0n;
  return [...entries].map(([id, { type, allow, deny }]) => ({ id, type, allow: allow & mask, deny: deny & mask }));
}
