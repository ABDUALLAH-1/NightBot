import type { AutoPunishRule } from '@nightbot/shared';
import type { Guild } from 'discord.js';
import { safeApplyTimeout } from '../bot/plugins/automodEngine.js';
import { ScheduledTaskModel } from '../db/models/System.js';
import { createModCase } from './caseService.js';

export type AutomaticAction = AutoPunishRule['action'];

/** Discord refuses timeouts longer than this; a "permanent" mute uses the maximum. */
const MAX_TIMEOUT_MS = 28 * 86_400_000;
const DEFAULT_MUTE_MS = 3_600_000;
const DEFAULT_BAN_MS = 86_400_000;
const SOFTBAN_DELETE_SECONDS = 86_400;

/**
 * Carries out a punishment NightBot decided on itself (Automod repeat offenders, Auto Punish) and
 * records its Case. Returns false, with no Case, when NightBot is not able to do it.
 */
export async function applyAutomaticPunishment(input: {
  guild: Guild;
  targetId: string;
  action: AutomaticAction;
  durationMs?: number | null;
  reason: string;
}): Promise<boolean> {
  const { guild, targetId, action, reason } = input;
  const member = await guild.members.fetch(targetId).catch(() => null);
  const record = (caseAction: 'warn' | 'mute' | 'kick' | 'softban' | 'ban', durationMs: number | null = null) =>
    createModCase({
      guildId: guild.id,
      action: caseAction,
      targetId,
      moderatorId: guild.client.user!.id,
      reason,
      durationMs,
      automatic: true,
    });

  try {
    switch (action) {
      case 'warn':
        await record('warn');
        return true;

      case 'temp_mute':
      case 'perm_mute': {
        if (!member?.moderatable) return false;
        const wanted = action === 'perm_mute' ? MAX_TIMEOUT_MS : (input.durationMs ?? DEFAULT_MUTE_MS);
        const ms = Math.min(wanted, MAX_TIMEOUT_MS);
        await safeApplyTimeout(member, ms, reason);
        await record('mute', ms);
        return true;
      }

      case 'kick':
        if (!member?.kickable) return false;
        await member.kick(reason);
        await record('kick');
        return true;

      case 'softban':
        if (member && !member.bannable) return false;
        await guild.members.ban(targetId, { deleteMessageSeconds: SOFTBAN_DELETE_SECONDS, reason });
        await guild.members.unban(targetId, reason);
        await record('softban');
        return true;

      case 'temp_ban':
      case 'perm_ban': {
        if (member && !member.bannable) return false;
        await guild.members.ban(targetId, { reason });
        const durationMs = action === 'temp_ban' ? (input.durationMs ?? DEFAULT_BAN_MS) : null;
        const created = await record('ban', durationMs);
        if (durationMs) {
          // Without this the "temporary" ban would never be lifted.
          await ScheduledTaskModel.create({
            kind: 'temp_ban_expire',
            guildId: guild.id,
            targetId,
            caseNumber: created.caseNumber,
            executeAt: new Date(Date.now() + durationMs),
          });
        }
        return true;
      }
    }
  } catch (err) {
    console.error(`[NightBot] Automatic ${action} failed in guild ${guild.id}:`, err);
    return false;
  }
}
