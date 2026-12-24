import React, { useMemo, useState } from 'react';
import { Card, Chip, Input } from '@heroui/react';
import { BookOpen } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.js';
import { NIGHTBOT_DOCS } from '../data/docsContent.js';

export function DocsPage() {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return NIGHTBOT_DOCS.filter((doc) => {
      if (activeCategory !== 'all' && doc.category !== activeCategory) return false;
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.summary.toLowerCase().includes(q) ||
        doc.sections.some((s) => s.heading.toLowerCase().includes(q) || s.body.toLowerCase().includes(q))
      );
    });
  }, [query, activeCategory]);

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/20 text-accent">
              <BookOpen className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-2xl font-bold">NightBot Documentation</h1>
              <p className="text-sm text-muted">
                Complete built-in documentation for all 18 plugins, guides, commands, and variables.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Input
            className="max-w-sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search documentation..."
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
                {cat.replace('-', ' ')}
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
                  <Chip.Label>{doc.category}</Chip.Label>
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
