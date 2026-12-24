import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Chip, Input, toast } from '@heroui/react';
import { Check, X } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell.js';
import { apiFetch } from '../../lib/api.js';
import { tx, txWord } from '../../i18n/tx.js';

interface ResponseDoc {
  _id: string;
  respondentId: string;
  respondentTag: string;
  answers: Record<string, string | string[]>;
  status: string;
  quizScore?: number | null;
  maxScore?: number | null;
  createdAt: string;
}

export function FormReviewPage() {
  const { guildId, formId } = useParams();
  const [responses, setResponses] = useState<ResponseDoc[]>([]);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [commentById, setCommentById] = useState<Record<string, string>>({});

  const load = async () => {
    if (!guildId || !formId) return;
    const res = await apiFetch<{ responses: ResponseDoc[] }>(`/api/v1/guilds/${guildId}/forms/${formId}/responses`);
    setResponses(res.responses);
    const { forms } = await apiFetch<{
      forms: Array<{ _id: string; questions: Array<{ id: string; title: string }> }>;
    }>(`/api/v1/guilds/${guildId}/forms`);
    const questions = forms.find((f) => f._id === formId)?.questions ?? [];
    setTitles(Object.fromEntries(questions.map((q) => [q.id, q.title])));
  };

  useEffect(() => {
    void load();
  }, [guildId, formId]);

  const review = async (resId: string, decision: 'approved' | 'rejected') => {
    if (!guildId || !formId) return;
    await apiFetch(`/api/v1/guilds/${guildId}/forms/${formId}/responses/${resId}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, comment: commentById[resId] ?? '' }),
    });
    toast.success(decision === 'approved' ? tx('Response approved') : tx('Response rejected'));
    await load();
  };

  return (
    <AppShell showSidebar>
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">{tx('Form Responses ({count})', { count: responses.length })}</h1>
        {responses.map((r) => (
          <Card key={r._id} className="nb-glow-card">
            <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
              <div>
                <Card.Title className="text-base">
                  {r.respondentTag} ({r.respondentId})
                </Card.Title>
                <Card.Description className="text-xs">
                  {new Date(r.createdAt).toLocaleString()}
                  {r.maxScore
                    ? tx(' • Quiz Score: {quizScore}/{maxScore}', { quizScore: r.quizScore, maxScore: r.maxScore })
                    : ''}
                </Card.Description>
              </div>
              <Chip
                size="sm"
                color={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'danger' : 'warning'}
                variant="soft"
              >
                <Chip.Label className="capitalize">{txWord(r.status)}</Chip.Label>
              </Chip>
            </Card.Header>
            <Card.Content className="space-y-3">
              <div className="space-y-2 rounded-xl bg-surface-secondary/40 p-3 text-sm">
                {Object.entries(r.answers ?? {}).map(([qId, ans]) => (
                  <div key={qId}>
                    <p className="text-xs text-muted">{titles[qId] ?? tx('Removed question')}</p>
                    <p className="whitespace-pre-line">{Array.isArray(ans) ? ans.join(', ') : String(ans)}</p>
                  </div>
                ))}
              </div>
              {r.status === 'pending' && (
                <div className="flex flex-wrap gap-2">
                  <Input
                    className="flex-1"
                    placeholder={tx('Reviewer comment (optional)...')}
                    value={commentById[r._id] ?? ''}
                    onChange={(e) => setCommentById({ ...commentById, [r._id]: e.target.value })}
                  />
                  <Button size="sm" variant="primary" onPress={() => void review(r._id, 'approved')}>
                    <Check className="h-4 w-4 me-1" /> {tx('Approve')}
                  </Button>
                  <Button size="sm" variant="danger-soft" onPress={() => void review(r._id, 'rejected')}>
                    <X className="h-4 w-4 me-1" /> {tx('Reject')}
                  </Button>
                </div>
              )}
            </Card.Content>
          </Card>
        ))}
      </div>
    </AppShell>
  );
}
