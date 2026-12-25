import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Input, Modal, toast } from '@heroui/react';
import { BookOpen, Command, Moon, Server, Settings, Sparkles } from 'lucide-react';
import { PLUGINS_REGISTRY } from '@nightbot/shared';
import { useAuth } from '../../lib/authContext.js';
import { parsePaletteQuery } from './paletteParser.js';
import { useTranslation } from 'react-i18next';
import { tx, txListed } from '../../i18n/tx.js';

interface PaletteItem {
  id: string;
  group: 'servers' | 'actions' | 'plugins' | 'settings' | 'docs';
  title: string;
  subtitle: string;
  path?: string;
  run?: () => void;
}

export function CommandPalette({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { guilds, activeGuildId, toggleTheme, setLanguage, lang, theme } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [raw, setRaw] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isOpen) onClose();
        else window.dispatchEvent(new CustomEvent('nb-open-palette'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const parsed = parsePaletteQuery(raw);

  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];
    const base = activeGuildId ? `/dashboard/${activeGuildId}` : '/servers';

    for (const p of PLUGINS_REGISTRY) {
      const name = txListed(p.defaultName);
      items.push({
        id: `plugin-${p.id}`,
        group: 'plugins',
        title: name,
        subtitle: txListed(p.defaultDescription),
        path: activeGuildId ? (p.id === 'settings' ? `${base}/settings` : `${base}/${p.slug}`) : '/servers',
      });
      items.push({
        id: `doc-${p.slug}`,
        group: 'docs',
        title: tx('Docs: {name}', { name }),
        subtitle: tx('Open NightBot documentation for {name}', { name }),
        path: `/docs#${p.slug}`,
      });
    }

    for (const g of guilds) {
      items.push({
        id: `srv-${g.id}`,
        group: 'servers',
        title: g.name,
        subtitle: g.botPresent ? tx('Open server dashboard') : tx('Invite NightBot to server'),
        path: g.botPresent ? `/dashboard/${g.id}` : `/api/v1/invite?guildId=${g.id}`,
      });
    }

    items.push(
      {
        id: 'set-core',
        group: 'settings',
        title: t('nav.settings'),
        subtitle: tx('Prefix, ignored channels, bot profile, RBAC permissions'),
        path: activeGuildId ? `${base}/settings` : '/servers',
      },
      {
        id: 'set-commands',
        group: 'settings',
        title: t('nav.commands'),
        subtitle: tx('Built-in command permissions & bulk edit'),
        path: activeGuildId ? `${base}/commands` : '/servers',
      },
      {
        id: 'set-logs',
        group: 'settings',
        title: t('nav.usageLogs'),
        subtitle: tx('Recent 50 dashboard & command execution audit logs'),
        path: activeGuildId ? `${base}/usage-logs` : '/servers',
      },
      {
        id: 'act-theme',
        group: 'actions',
        title: theme === 'dark' ? tx('Switch to Light Mode') : tx('Switch to Dark Mode'),
        subtitle: tx('Toggle NightBot dashboard color theme'),
        run: () => {
          toggleTheme();
          onClose();
        },
      },
      {
        id: 'act-lang',
        group: 'actions',
        title: lang === 'en' ? tx('Switch Language to Arabic (العربية RTL)') : tx('Switch Language to English (LTR)'),
        subtitle: tx('Change interface language and layout direction'),
        run: () => {
          setLanguage(lang === 'en' ? 'ar' : 'en');
          onClose();
        },
      },
      {
        id: 'doc-vars',
        group: 'docs',
        title: tx('Variables Reference Guide'),
        subtitle: tx('Syntax for variables: {user}, {server}, {1+}, {c!...}, {pick:...}, {events.*}'),
        path: '/docs#variable-reference',
      }
    );

    return items;
  }, [activeGuildId, guilds, lang, onClose, setLanguage, t, theme, toggleTheme]);

  const filtered = useMemo(() => {
    const q = parsed.query.toLowerCase();
    return allItems
      .filter((item) => {
        if (parsed.mode !== 'all' && item.group !== parsed.mode) return false;
        if (!q) return true;
        return `${item.title} ${item.subtitle} ${item.id}`.toLowerCase().includes(q);
      })
      .slice(0, 14);
  }, [allItems, parsed]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [raw, isOpen]);

  const triggerItem = (item: PaletteItem | undefined, newTab = false) => {
    if (!item) return;
    if (item.run) {
      item.run();
      return;
    }
    if (item.path) {
      if (item.path.startsWith('/api/')) {
        window.location.href = item.path;
      } else if (newTab) {
        window.open(item.path, '_blank', 'noopener,noreferrer');
      } else {
        navigate(item.path);
      }
      onClose();
    }
  };

  const iconForGroup = (group: PaletteItem['group']) => {
    if (group === 'servers') return <Server className="h-4 w-4 text-accent" />;
    if (group === 'actions') return <Sparkles className="h-4 w-4 text-amber-400" />;
    if (group === 'docs') return <BookOpen className="h-4 w-4 text-emerald-400" />;
    if (group === 'settings') return <Settings className="h-4 w-4 text-accent" />;
    return <Command className="h-4 w-4 text-accent" />;
  };

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={(open) => !open && onClose()} isDismissable>
      <Modal.Container size="md" placement="top">
        <Modal.Dialog className="mt-16 overflow-hidden border border-accent/30 bg-overlay">
          <Modal.Header className="border-b border-separator pb-3">
            <Input
              autoFocus
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              placeholder={t('palette.placeholder')}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSelectedIdx((i) => Math.max(0, i - 1));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  triggerItem(filtered[selectedIdx], e.ctrlKey || e.metaKey);
                } else if (
                  (e.ctrlKey || e.metaKey) &&
                  e.key.toLowerCase() === 'c' &&
                  !window.getSelection()?.toString()
                ) {
                  const sel = filtered[selectedIdx];
                  if (sel?.path) {
                    e.preventDefault();
                    void navigator.clipboard.writeText(`${window.location.origin}${sel.path}`);
                    toast.success(t('common.copied'));
                  }
                }
              }}
            />
          </Modal.Header>
          <Modal.Body className="max-h-80 overflow-y-auto py-2">
            {filtered.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">{t('palette.noMatches')}</p>
            ) : (
              <div className="space-y-1">
                {filtered.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={(e) => triggerItem(item, e.ctrlKey || e.metaKey)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start transition-colors ${
                      idx === selectedIdx
                        ? 'bg-accent/20 text-foreground ring-1 ring-accent/40'
                        : 'hover:bg-surface-secondary'
                    }`}
                  >
                    <span className="shrink-0">{iconForGroup(item.group)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{item.title}</div>
                      <div className="truncate text-xs text-muted">{item.subtitle}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Modal.Body>
          <Modal.Footer className="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-4 py-2.5 text-[11px] text-muted">
            <div className="flex flex-wrap gap-2">
              <span>{t('palette.hintServers')}</span>
              <span>{t('palette.hintActions')}</span>
              <span>{t('palette.hintPlugins')}</span>
              <span>{t('palette.hintSettings')}</span>
              <span>{t('palette.hintDocs')}</span>
            </div>
            <span className="inline-flex items-center gap-1">
              <Moon className="h-3 w-3" /> {tx('Ctrl+Enter: New Tab')}
            </span>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
