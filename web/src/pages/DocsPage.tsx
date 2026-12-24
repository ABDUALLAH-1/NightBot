import React, { useMemo, useState } from 'react';
import { Card, Chip, Input } from '@heroui/react';
import { BookOpen } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.js';
import { useTranslation } from 'react-i18next';
import { docArticles } from '../data/docsContent.js';
import { tx, txWord } from '../i18n/tx.js';

export function DocsPage() {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');

  const { i18n } = useTranslation();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the articles are written in the current language
  const articles = useMemo(() => docArticles(), [i18n.language]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return articles.filter((doc) => {
      if (activeCategory !== 'all' && doc.category !== activeCategory) return false;
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.summary.toLowerCase().includes(q) ||
        doc.sections.some((s) => s.heading.toLowerCase().includes(q) || s.body.toLowerCase().includes(q))
      );
    });
  }, [articles, query, activeCategory]);

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/20 text-accent">
              <BookOpen className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-2xl font-bold">{tx('NightBot Documentation')}</h1>
              <p className="text-sm text-muted">{tx('Guides for every plugin, command, and variable.')}</p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Input
            className="max-w-sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tx('Search documentation...')}
          />
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'getting-started', 'guides', 'plugins', 'reference'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                  activeCategory === cat
                    ? 'bg-accent text-white'
                    : 'bg-surface border border-border text-muted hover:text-foreground'
                }`}
              >
                {txWord(cat)}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {filtered.map((doc) => (
            <Card key={doc.slug} id={doc.slug} className="nb-glow-card">
              <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                <Card.Title className="text-lg">{doc.title}</Card.Title>
                <Chip size="sm" variant="soft" color="accent">
                  <Chip.Label>{txWord(doc.category)}</Chip.Label>
                </Chip>
              </Card.Header>
              <Card.Content className="space-y-4">
                <p className="text-sm text-muted">{doc.summary}</p>
                {doc.sections.map((sec, idx) => (
                  <div key={idx} className="space-y-1.5 border-t border-separator pt-3">
                    <h3 className="text-sm font-semibold text-foreground">{sec.heading}</h3>
                    <p className="text-sm text-muted leading-relaxed">{sec.body}</p>
                    {sec.code && (
                      <pre className="overflow-x-auto rounded-xl bg-black/50 p-3 font-mono text-xs text-accent">
                        {sec.code}
                      </pre>
                    )}
                  </div>
                ))}
              </Card.Content>
            </Card>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
