import React, { useEffect, useState } from 'react';
import { Card } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell.js';
import type { NightBotLang } from '../i18n/index.js';
import { tx } from '../i18n/tx.js';
import { useServerLanguage } from '../i18n/useServerLanguage.js';
import { apiFetch, type ApiError } from '../lib/api.js';

interface Leaderboard {
  guild: { name: string; iconUrl: string | null };
  language: NightBotLang;
  total: number;
  members: Array<{
    rank: number;
    name: string;
    avatarUrl: string | null;
    xp: number;
    level: number;
    into: number;
    needed: number;
  }>;
}

const MEDALS: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' };
const formatNumber = (n: number) => n.toLocaleString('en-US');

/** Public, when staff turned it on. */
export function LeaderboardPage() {
  const { guildId } = useParams();
  const { t } = useTranslation();
  const [data, setData] = useState<Leaderboard | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!guildId) return;
    apiFetch<Leaderboard>(`/api/v1/portal/leaderboard/${guildId}`, { silent: true })
      .then(setData)
      .catch((err: ApiError) => setProblem(err.message));
  }, [guildId]);
  useServerLanguage(data?.language);

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-6 py-8">
        {!data ? (
          <p className={`py-10 text-center text-sm ${problem ? 'text-warning' : 'text-muted'}`}>
            {problem ?? t('common.loading')}
          </p>
        ) : (
          <>
            <div className="flex items-center gap-4">
              {data.guild.iconUrl && <img src={data.guild.iconUrl} alt="" className="h-14 w-14 rounded-2xl" />}
              <div className="min-w-0">
                <h1 className="truncate text-2xl font-bold">{tx('Leaderboard')}</h1>
                <p className="truncate text-sm text-muted">
                  <bdi>{data.guild.name}</bdi>
                </p>
              </div>
            </div>
            <Card className="nb-glow-card p-2">
              {data.members.length === 0 && (
                <p className="py-8 text-center text-sm text-muted">{tx('Nobody has earned XP yet.')}</p>
              )}
              <ol className="divide-y divide-separator">
                {data.members.map((member) => (
                  <li key={member.rank} className="flex items-center gap-3 px-2 py-3">
                    <span className="w-9 shrink-0 text-center font-semibold text-muted">
                      {MEDALS[member.rank] ?? member.rank}
                    </span>
                    {member.avatarUrl ? (
                      <img src={member.avatarUrl} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-full" />
                    ) : (
                      <span className="h-10 w-10 shrink-0 rounded-full bg-surface-tertiary" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <bdi className="truncate font-medium">{member.name}</bdi>
                        <span className="shrink-0 text-sm font-semibold text-accent">
                          {tx('Level {level}', { level: member.level })}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-tertiary">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${Math.round((member.into / member.needed) * 100)}%` }}
                        />
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        <bdi>{tx('{xp} XP', { xp: formatNumber(member.xp) })}</bdi>
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
            {data.total > data.members.length && (
              <p className="text-center text-xs text-muted">
                {tx('The top {count} of {total} members.', {
                  count: data.members.length,
                  total: formatNumber(data.total),
                })}
              </p>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
