import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, Card, Chip, toast } from '@heroui/react';
import { Copy, Edit, FileText, Inbox, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { apiFetch } from '../../lib/api.js';

interface FormSummaryDoc {
  _id: string;
  name: string;
  description: string;
  isOpen: boolean;
  responseCount: number;
  questions: unknown[];
}

export function FormsListPage() {
  const { guildId } = useParams();
  const [forms, setForms] = useState<FormSummaryDoc[]>([]);

  const load = async () => {
    if (!guildId) return;
    const res = await apiFetch<{ forms: FormSummaryDoc[] }>(`/api/v1/guilds/${guildId}/forms`);
    setForms(res.forms);
  };

  useEffect(() => {
    void load();
  }, [guildId]);

  const createQuickForm = async () => {
    if (!guildId) return;
    await apiFetch(`/api/v1/guilds/${guildId}/forms`, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Staff Application',
        description: 'Apply to join our server moderation team.',
        isOpen: true,
        questions: [
          {
            id: 'q1',
            pageIndex: 0,
            type: 'short_answer',
            title: 'What is your Discord username & timezone?',
            required: true,
            validationRule: 'none',
          },
          {
            id: 'q2',
            pageIndex: 0,
            type: 'long_answer',
            title: 'Why would you like to help moderate this community?',
            required: true,
            validationRule: 'none',
          },
        ],
      }),
    });
    toast.success('Created form');
    await load();
  };

  return (
    <AppShell showSidebar>
      <PluginHeader
        pluginId="forms"
        extraActions={
          <Button size="sm" variant="primary" onPress={() => void createQuickForm()}>
            <Plus className="h-3.5 w-3.5 me-1" /> Create Form
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {forms.map((f) => (
          <Card key={f._id} className="nb-glow-card flex flex-col justify-between">
            <Card.Header className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <Card.Title className="text-base">{f.name}</Card.Title>
                <Chip size="sm" color={f.isOpen ? 'success' : 'default'} variant="soft">
                  <Chip.Label>{f.isOpen ? 'Open' : 'Closed'}</Chip.Label>
                </Chip>
              </div>
              <Card.Description className="text-xs line-clamp-2">{f.description}</Card.Description>
            </Card.Header>
            <Card.Content className="text-xs text-muted pb-2">
              <span className="inline-flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5" /> {f.questions?.length ?? 0} questions • {f.responseCount} responses
              </span>
            </Card.Content>
            <Card.Footer className="flex flex-wrap justify-end gap-1.5 pt-2">
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                aria-label="Copy Public Form URL"
                onPress={() => {
                  void navigator.clipboard.writeText(`${window.location.origin}/forms/${f._id}`);
                  toast.success('Public link copied!');
                }}
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
              <Link to={`/dashboard/${guildId}/forms/${f._id}/responses`}>
                <Button size="sm" variant="secondary">
                  <Inbox className="h-3.5 w-3.5 me-1" /> Responses
                </Button>
              </Link>
              <Link to={`/dashboard/${guildId}/forms/${f._id}`}>
                <Button size="sm" variant="outline">
                  <Edit className="h-3.5 w-3.5 me-1" /> Edit
                </Button>
              </Link>
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                onPress={async () => {
                  if (!guildId) return;
                  await apiFetch(`/api/v1/guilds/${guildId}/forms/${f._id}`, { method: 'DELETE' });
                  await load();
                }}
              >
                <Trash2 className="h-3.5 w-3.5 text-red-400" />
              </Button>
            </Card.Footer>
          </Card>
        ))}
      </div>
    </AppShell>
  );
}
