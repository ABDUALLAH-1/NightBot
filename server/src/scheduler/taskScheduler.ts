import type { Client, TextChannel } from 'discord.js';
import type { MessagePayload } from '@nightbot/shared';
import { ScheduledTaskModel } from '../db/models/System.js';
import { RecurringReminderModel } from '../db/models/Automation.js';
import { ModCaseModel } from '../db/models/Moderation.js';
import { renderMessagePayload } from '../services/messageRenderer.js';
import { getGuildConfig } from '../services/guildConfigCache.js';
import { deleteGuildData, isGuildDeletionDue } from '../services/guildDataService.js';
import { endBirthdayRoles, runBirthdays } from '../services/birthdayService.js';
import { prepareInvites } from '../services/inviteTracker.js';
import { startDueIssues } from '../services/nightNews.js';
import { endDueGiveaways, refreshEntryCounts } from '../services/giveawayService.js';
import { tidyTempVoice } from '../services/tempVoice.js';
import { updateCounters } from '../services/voiceCounters.js';
import { checkSocialAlerts } from '../services/social/alerts.js';
import { runAutoPurge } from '../services/tools/autoPurge.js';
import { syncAllSlashCommands } from '../services/tools/slashCustom.js';
import { endExpiredPurchases } from '../services/shop.js';
import { saveCoinsRegularly } from '../services/wallet.js';
import { saveXpRegularly } from '../services/levelStore.js';
import { runDailyBackups } from '../services/serverBackup.js';
import { renewQuarantine } from '../services/quarantineService.js';
import { pruneAntiNuke } from '../bot/plugins/antiNuke.js';
import { kickIfUnverified } from '../bot/plugins/joinVerification.js';
import { awardVoiceXp } from '../bot/plugins/levels.js';
import { closeFinishedRaids } from '../bot/plugins/raid.js';
import { tr } from '../i18n/index.js';

export type RecurringIntervalUnit = 'minutes' | 'hours' | 'days' | 'weeks' | 'months';

export function computeNextRecurringRun(
  fromDate: Date,
  intervalValue: number,
  intervalUnit: RecurringIntervalUnit,
  allowedDaysOfWeek: number[] = [0, 1, 2, 3, 4, 5, 6]
): Date {
  const next = new Date(fromDate.getTime());
  const val = Math.max(1, intervalValue);

  switch (intervalUnit) {
    case 'minutes':
      next.setUTCMinutes(next.getUTCMinutes() + val);
      break;
    case 'hours':
      next.setUTCHours(next.getUTCHours() + val);
      break;
    case 'days':
      next.setUTCDate(next.getUTCDate() + val);
      break;
    case 'weeks':
      next.setUTCDate(next.getUTCDate() + val * 7);
      break;
    case 'months':
      next.setUTCMonth(next.getUTCMonth() + val);
      break;
  }

  if (allowedDaysOfWeek.length > 0) {
    for (let guard = 0; guard < 14; guard++) {
      if (allowedDaysOfWeek.includes(next.getUTCDay())) break;
      next.setUTCDate(next.getUTCDate() + 1);
    }
  }

  return next;
}

export function isStickyReminderAtBottom(
  autoDeleteMode: 'none' | 'sticky_if_not_bottom' | 'always_delete_resend',
  lastReminderMessageId: string | null | undefined,
  channelLatestMessageId: string | null | undefined
): boolean {
  if (autoDeleteMode !== 'sticky_if_not_bottom') return false;
  if (!lastReminderMessageId || !channelLatestMessageId) return false;
  return lastReminderMessageId === channelLatestMessageId;
}

export class TaskScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private client: Client | null = null;

  start(client: Client, pollMs = 15_000): void {
    this.client = client;
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      void this.tick();
    }, pollMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.client = null;
  }

  async tick(): Promise<void> {
    if (this.running || !this.client) return;
    this.running = true;
    const { client } = this;
    const jobs: Array<[name: string, run: () => unknown]> = [
      ['tasks', () => this.processScheduledTasks()],
      ['reminders', () => this.processRecurringReminders()],
      ['raids', () => closeFinishedRaids(client)],
      ['anti-nuke', () => pruneAntiNuke()],
      ['voice XP', () => awardVoiceXp(client)],
      ['giveaways', () => endDueGiveaways(client)],
      ['giveaway counts', () => refreshEntryCounts(client)],
      // Not waited for: a long list of members takes a while.
      [
        'NightNews',
        () => void startDueIssues(client).catch((err) => console.error('[NightBot] NightNews failed:', err)),
      ],
      ['birthdays', () => runBirthdays(client)],
      ['birthday roles', () => endBirthdayRoles(client)],
      ['invites', () => prepareInvites(client)],
      ['temporary channels', () => tidyTempVoice(client)],
      ['live counters', () => updateCounters(client)],
      // Not waited for: web services can be slow.
      [
        'social alerts',
        () => void checkSocialAlerts(client).catch((err) => console.error('[NightBot] Social alerts failed:', err)),
      ],
      [
        'auto-purge',
        () => void runAutoPurge(client).catch((err) => console.error('[NightBot] Auto-purge failed:', err)),
      ],
      ['slash custom commands', () => void syncAllSlashCommands(client)],
      ['saving Coins', () => saveCoinsRegularly()],
      ['shop roles', () => endExpiredPurchases(client)],
      ['saving XP', () => saveXpRegularly()],
      ['backups', () => runDailyBackups(client)],
    ];
    try {
      for (const [name, run] of jobs) {
        try {
          await run();
        } catch (err) {
          // One job that fails must not keep the others from running.
          console.error(`[NightBot Scheduler] The job "${name}" failed:`, err);
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async processScheduledTasks(): Promise<void> {
    if (!this.client) return;
    const now = new Date();
    const dueTasks = await ScheduledTaskModel.find({
      status: 'pending',
      executeAt: { $lte: now },
    })
      .limit(50)
      .exec();

    for (const task of dueTasks) {
      try {
        if (task.kind === 'temp_ban_expire' && task.guildId) {
          const guild = await this.client.guilds.fetch(task.guildId).catch(() => null);
          if (!guild) {
            task.status = 'failed_perms';
            task.lastError = 'Guild unavailable';
            await task.save();
            continue;
          }
          const cfg = await getGuildConfig(task.guildId);
          await guild.members.unban(task.targetId, tr(cfg, 'The temporary ban ended'));
          if (task.caseNumber) {
            await ModCaseModel.updateOne(
              { guildId: task.guildId, caseNumber: task.caseNumber },
              { $set: { active: false } }
            );
          }
          task.status = 'done';
        } else if (task.kind === 'temp_mute_expire' && task.guildId) {
          const guild = await this.client.guilds.fetch(task.guildId).catch(() => null);
          const cfg = await getGuildConfig(task.guildId);
          const member = guild ? await guild.members.fetch(task.targetId).catch(() => null) : null;
          if (member) {
            if (cfg.moderation.mutedRoleId && member.roles.cache.has(cfg.moderation.mutedRoleId)) {
              await member.roles.remove(cfg.moderation.mutedRoleId, tr(cfg, 'The temporary mute ended'));
            }
            const caseDoc = task.caseNumber
              ? await ModCaseModel.findOne({ guildId: task.guildId, caseNumber: task.caseNumber })
              : null;
            if (caseDoc && caseDoc.savedRoles.length > 0) {
              const restorable = caseDoc.savedRoles.filter((rid: string) => guild?.roles.cache.has(rid));
              if (restorable.length > 0) {
                await member.roles.add(restorable, tr(cfg, 'The temporary mute ended')).catch(() => null);
              }
            }
          }
          task.status = 'done';
        } else if (task.kind === 'temp_lock_expire' && task.guildId && task.channelId) {
          const guild = await this.client.guilds.fetch(task.guildId).catch(() => null);
          const ch = guild ? await guild.channels.fetch(task.channelId).catch(() => null) : null;
          if (
            ch &&
            'permissionOverwrites' in ch &&
            ch.isTextBased() &&
            !ch.isDMBased() &&
            ch.guildId === task.guildId
          ) {
            const targetOverwriteId = (task.payload as { roleId?: string })?.roleId || guild?.id;
            if (targetOverwriteId) {
              await (ch as TextChannel).permissionOverwrites.edit(targetOverwriteId, {
                SendMessages: null,
              });
            }
          }
          task.status = 'done';
        } else if (task.kind === 'guild_data_delete' && task.guildId) {
          const client = this.client;
          const due = isGuildDeletionDue(task, client.user?.id, (id) => client.guilds.cache.has(id));
          if (due === 'not_ours') continue;
          if (due === 'delete') await deleteGuildData(task.guildId);
          task.status = due === 'delete' ? 'done' : 'cancelled';
        } else if (task.kind === 'quarantine_renew' && task.guildId) {
          const guild = this.client.guilds.cache.get(task.guildId);
          if (guild) await renewQuarantine(guild, task.targetId, await getGuildConfig(task.guildId));
          task.status = 'done';
        } else if (task.kind === 'verification_kick' && task.guildId) {
          const guild = this.client.guilds.cache.get(task.guildId);
          if (guild) await kickIfUnverified(guild, task.targetId, (task.payload as { joinedAt?: number })?.joinedAt);
          task.status = 'done';
        } else if (task.kind === 'personal_reminder') {
          const user = await this.client.users.fetch(task.targetId).catch(() => null);
          const cfg = task.guildId ? await getGuildConfig(task.guildId) : {};
          const reminderText = String((task.payload as { text?: string })?.text ?? tr(cfg, 'Reminder'));
          const messageUrl = (task.payload as { messageUrl?: string })?.messageUrl;
          if (user) {
            await user
              .send(
                tr(cfg, '⏰ **Reminder:** {reminderText}{link}', {
                  reminderText,
                  link: messageUrl ? tr(cfg, '\nJump to message: {messageUrl}', { messageUrl }) : '',
                })
              )
              .catch(() => null);
          }
          task.status = 'done';
        }
        task.attempts = (task.attempts ?? 0) + 1;
        await task.save();
      } catch (err) {
        task.attempts = (task.attempts ?? 0) + 1;
        task.lastError = err instanceof Error ? err.message : String(err);
        if (task.attempts >= 3) task.status = 'failed_perms';
        await task.save();
      }
    }
  }

  private async processRecurringReminders(): Promise<void> {
    if (!this.client) return;
    const now = new Date();
    const due = await RecurringReminderModel.find({
      enabled: true,
      nextRunAt: { $lte: now },
      $or: [{ pausedUntil: null }, { pausedUntil: { $lte: now } }],
    })
      .limit(25)
      .exec();

    for (const rem of due) {
      const nextRunAt = computeNextRecurringRun(
        now,
        rem.intervalValue,
        rem.intervalUnit as RecurringIntervalUnit,
        rem.daysOfWeek
      );
      try {
        const cfg = await getGuildConfig(rem.guildId);
        if (!cfg.enabledPlugins?.['recurring-reminders']) {
          rem.nextRunAt = nextRunAt;
          await rem.save();
          continue;
        }
        const channel = await this.client.channels.fetch(rem.channelId).catch(() => null);
        // Only ever post into a channel of the reminder's own server.
        if (!channel || !channel.isTextBased() || channel.isDMBased() || channel.guildId !== rem.guildId) {
          rem.nextRunAt = nextRunAt;
          await rem.save();
          continue;
        }

        const textChannel = channel as TextChannel;
        if (
          isStickyReminderAtBottom(
            rem.autoDeleteMode as 'none' | 'sticky_if_not_bottom' | 'always_delete_resend',
            rem.lastMessageId,
            textChannel.lastMessageId
          )
        ) {
          rem.nextRunAt = nextRunAt;
          await rem.save();
          continue;
        }

        if (rem.autoDeleteMode !== 'none' && rem.lastMessageId) {
          await textChannel.messages.delete(rem.lastMessageId).catch(() => null);
        }

        const rendered = await renderMessagePayload(rem.payload as MessagePayload, {
          scope: 'reminder',
          guild: {
            id: textChannel.guild.id,
            name: textChannel.guild.name,
            memberCount: textChannel.guild.memberCount,
          },
          channel: {
            id: textChannel.id,
            name: textChannel.name,
            mention: `<#${textChannel.id}>`,
          },
        });

        const sent = await textChannel.send(rendered);
        rem.lastMessageId = sent.id;
        rem.nextRunAt = nextRunAt;
        await rem.save();
      } catch (err) {
        console.error('[NightBot Reminder] Failed sending reminder:', err);
        rem.nextRunAt = nextRunAt;
        await rem.save();
      }
    }
  }
}

export const taskScheduler = new TaskScheduler();
