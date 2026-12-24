import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, toast } from '@heroui/react';
import { SwitchField } from '../components/common/fields.js';
import { QuestionInput, type Answer } from '../components/forms/QuestionInput.js';
import { AppShell } from '../components/layout/AppShell.js';
import { apiFetch, type ApiError } from '../lib/api.js';
import type { EditableQuestion } from '../lib/formDraft.js';
import { useTranslation } from 'react-i18next';
import { tx, txListed } from '../i18n/tx.js';

interface PublicFormPayload {
  form: {
    _id: string;
    guildName: string;
    name: string;
    description: string;
    isOpen: boolean;
    questions: EditableQuestion[];
    submissionSettings?: { requireDiscordLogin?: boolean; confirmationMessage?: string; closedMessage?: string };
  };
  viewer: { userId: string; username: string; globalName: string } | null;
}

export function PublicFormPage() {
  const { formId } = useParams();
  const { t } = useTranslation();
  const [data, setData] = useState<PublicFormPayload | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [dmConsent, setDmConsent] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!formId) return;
    apiFetch<PublicFormPayload>(`/api/v1/portal/forms/${formId}`, { silent: true })
      .then(setData)
      .catch((err: ApiError) =>
        setLoadError(
          err.status === 404
            ? tx('This form does not exist or was removed.')
            : tx('This form could not be loaded. Please try again later.')
        )
      );
  }, [formId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formId) return;
    try {
      await apiFetch(`/api/v1/portal/forms/${formId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers, dmConsent }),
      });
    } catch {
      return; // apiFetch already showed the error message
    }
    setSubmitted(true);
    toast.success(t('forms.submittedSuccess'));
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl py-6">
        {loadError ? (
          <p className="text-center text-sm text-amber-400 py-12">{loadError}</p>
        ) : !data ? (
          <p className="text-center text-sm text-muted py-12">{t('common.loading')}</p>
        ) : submitted ? (
          <Card className="nb-glow-card p-6 text-center space-y-2">
            <Card.Title className="text-xl text-emerald-400">{t('forms.submittedSuccess')}</Card.Title>
            <p className="text-sm text-muted">
              {txListed(
                data.form.submissionSettings?.confirmationMessage || 'Thank you! Your response has been recorded.'
              )}
            </p>
          </Card>
        ) : (
          <Card className="nb-glow-card">
            <Card.Header className="border-b border-separator pb-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-accent">{data.form.guildName}</div>
              <Card.Title className="text-2xl">{data.form.name}</Card.Title>
              <Card.Description>{data.form.description}</Card.Description>
            </Card.Header>
            <Card.Content className="pt-5">
              {!data.form.isOpen ? (
                <p className="text-sm text-amber-400">
                  {txListed(data.form.submissionSettings?.closedMessage || 'This form is currently closed.')}
                </p>
              ) : data.form.submissionSettings?.requireDiscordLogin !== false && !data.viewer ? (
                <div className="space-y-3 text-center py-6">
                  <p className="text-sm text-muted">{t('forms.loginRequired')}</p>
                  <Button
                    variant="primary"
                    onPress={() => {
                      window.location.href = `/api/v1/auth/login?redirect=${encodeURIComponent(`/forms/${formId}`)}`;
                    }}
                  >
                    {t('nav.login')}
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  {data.form.questions.map((q) => (
                    <QuestionInput
                      key={q.id}
                      question={q}
                      value={answers[q.id] ?? ''}
                      onChange={(next) => setAnswers({ ...answers, [q.id]: next })}
                    />
                  ))}
                  {data.viewer && (
                    <SwitchField
                      label={tx('Send me a DM about the result')}
                      value={dmConsent}
                      onChange={setDmConsent}
                    />
                  )}
                  <Button type="submit" variant="primary" fullWidth>
                    {t('forms.submit')}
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
