import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Input, Label, TextArea, toast } from '@heroui/react';
import { AppShell } from '../components/layout/AppShell.js';
import { apiFetch, type ApiError } from '../lib/api.js';
import { useTranslation } from 'react-i18next';

interface PublicFormPayload {
  form: {
    _id: string;
    guildName: string;
    name: string;
    description: string;
    isOpen: boolean;
    questions: Array<{ id: string; type: string; title: string; required?: boolean }>;
    submissionSettings?: { requireDiscordLogin?: boolean };
  };
  viewer: { userId: string; username: string; globalName: string } | null;
}

export function PublicFormPage() {
  const { formId } = useParams();
  const { t } = useTranslation();
  const [data, setData] = useState<PublicFormPayload | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!formId) return;
    apiFetch<PublicFormPayload>(`/api/v1/portal/forms/${formId}`, { silent: true })
      .then(setData)
      .catch((err: ApiError) =>
        setLoadError(
          err.status === 404
            ? 'This form does not exist or was removed.'
            : 'This form could not be loaded. Please try again later.'
        )
      );
  }, [formId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formId) return;
    try {
      await apiFetch(`/api/v1/portal/forms/${formId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers, dmConsent: true }),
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
            <p className="text-sm text-muted">Staff in {data.form.guildName} have received your response.</p>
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
                <p className="text-sm text-amber-400">This form is currently closed.</p>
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
                    <div key={q.id} className="space-y-1.5">
                      <Label>
                        {q.title}
                        {q.required && <span className="text-red-400 ms-1">*</span>}
                      </Label>
                      {q.type === 'long_answer' ? (
                        <TextArea
                          required={q.required}
                          rows={3}
                          value={answers[q.id] ?? ''}
                          onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                        />
                      ) : (
                        <Input
                          required={q.required}
                          value={answers[q.id] ?? ''}
                          onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                        />
                      )}
                    </div>
                  ))}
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
