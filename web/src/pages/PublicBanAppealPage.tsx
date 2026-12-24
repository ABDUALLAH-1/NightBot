import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Switch, toast } from '@heroui/react';
import { AppShell } from '../components/layout/AppShell.js';
import type { BanAppealConfig } from '@nightbot/shared';
import { SwitchField } from '../components/common/fields.js';
import { QuestionInput, type Answer } from '../components/forms/QuestionInput.js';
import { apiFetch, type ApiError } from '../lib/api.js';
import { readableTextColor } from '../lib/color.js';
import { useTranslation } from 'react-i18next';
import { tx } from '../i18n/tx.js';

interface PublicAppealData {
  guild: { id: string; name: string; iconUrl: string | null };
  config: {
    appearance: BanAppealConfig['appearance'];
    questions: BanAppealConfig['questions'];
  };
  viewer: { userId: string; username: string; globalName: string } | null;
  eligibility: { eligible: boolean; reasonCode?: string; message?: string } | null;
  banReason: string;
  hasGuildsJoinScope: boolean;
}

export function PublicBanAppealPage() {
  const { guildOrVanity } = useParams();
  const { t } = useTranslation();
  const [data, setData] = useState<PublicAppealData | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [dmOnReview, setDmOnReview] = useState(true);
  const [autoRejoin, setAutoRejoin] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!guildOrVanity) return;
    apiFetch<PublicAppealData>(`/api/v1/portal/appeals/${guildOrVanity}`, { silent: true })
      .then(setData)
      .catch((err: ApiError) =>
        setLoadError(
          err.status === 404
            ? tx('This server does not accept ban appeals here.')
            : tx('The appeal page could not be loaded. Please try again later.')
        )
      );
  }, [guildOrVanity]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guildOrVanity) return;
    try {
      await apiFetch(`/api/v1/portal/appeals/${guildOrVanity}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers, dmOnReview, autoRejoin }),
      });
    } catch {
      return; // apiFetch already showed the error message
    }
    setSubmitted(true);
    toast.success(tx('Ban appeal submitted!'));
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl py-6">
        {loadError ? (
          <p className="py-12 text-center text-sm text-amber-400">{loadError}</p>
        ) : !data ? (
          <p className="py-12 text-center text-sm text-muted">{t('common.loading')}</p>
        ) : submitted ? (
          <Card className="nb-glow-card p-6 text-center space-y-2">
            <Card.Title className="text-xl text-emerald-400">{tx('Ban Appeal Submitted')}</Card.Title>
            <p className="text-sm text-muted">
              {tx('Staff in {name} will review your appeal shortly.', { name: data.guild.name })}
            </p>
          </Card>
        ) : (
          <Card className="nb-glow-card">
            {data.config.appearance.bannerUrl && (
              <img
                src={data.config.appearance.bannerUrl}
                alt=""
                className="h-40 w-full rounded-t-2xl object-cover"
                referrerPolicy="no-referrer"
              />
            )}
            <Card.Header className="border-b border-separator pb-4">
              <div className="text-xs font-semibold uppercase text-accent">{data.guild.name}</div>
              <Card.Title className="text-2xl">{data.config.appearance.title || t('appeals.portalTitle')}</Card.Title>
              <Card.Description>
                {data.config.appearance.description || tx('Explain the situation honestly for moderator review.')}
              </Card.Description>
            </Card.Header>

            <Card.Content className="pt-5 space-y-4">
              {!data.viewer ? (
                <div className="text-center space-y-3 py-6">
                  <p className="text-sm text-muted">
                    {tx('Authenticate with Discord so NightBot can verify your ban status.')}
                  </p>
                  <Button
                    variant="primary"
                    onPress={() => {
                      window.location.href = `/api/v1/auth/login?mode=appeal&redirect=${encodeURIComponent(`/appeal/${guildOrVanity}`)}`;
                    }}
                  >
                    {t('nav.login')}
                  </Button>
                </div>
              ) : !data.eligibility?.eligible ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-300">
                  {data.eligibility?.message || t('appeals.notBanned')}
                </div>
              ) : (
                <form onSubmit={submit} className="space-y-4">
                  <div className="rounded-xl border border-border bg-surface-secondary/50 p-3 text-xs text-muted">
                    <strong>{tx('Recorded Ban Reason:')}</strong> {data.banReason || tx('No reason provided')}
                  </div>

                  {data.config.questions.map((q) => (
                    <QuestionInput
                      key={q.id}
                      question={q}
                      value={answers[q.id] ?? ''}
                      onChange={(next) => setAnswers({ ...answers, [q.id]: next })}
                    />
                  ))}

                  <Switch isSelected={dmOnReview} onChange={setDmOnReview}>
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Notify me by DM when reviewed')}
                    </Switch.Content>
                  </Switch>

                  {data.hasGuildsJoinScope && (
                    <SwitchField
                      label={tx('Add me back to the server if my appeal is accepted')}
                      value={autoRejoin}
                      onChange={setAutoRejoin}
                    />
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    fullWidth
                    style={
                      data.config.appearance.accentColor
                        ? {
                            backgroundColor: data.config.appearance.accentColor,
                            color: readableTextColor(data.config.appearance.accentColor),
                          }
                        : undefined
                    }
                  >
                    {data.config.appearance.submitLabel || t('appeals.submitAppeal')}
                  </Button>
                </form>
              )}
            </Card.Content>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
