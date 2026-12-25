import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from '@heroui/react';
import {
  ArrowRight,
  Ban,
  BookOpen,
  FileText,
  Gauge,
  Globe,
  Hash,
  KeyRound,
  LayoutDashboard,
  MessageSquare,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import {
  BUILT_IN_COMMANDS,
  PLUGINS_REGISTRY,
  type CommandCategory,
  type CommandMeta,
  type PluginMeta,
} from '@nightbot/shared';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../lib/authContext.js';
import { AppShell } from '../components/layout/AppShell.js';
import { NightBotLockup, NightBotMark } from '../components/NightBotLogo.js';
import { tx, txListed } from '../i18n/tx.js';

const COMMANDS_PREVIEW_COUNT = 8;
const LOGIN_URL = '/api/v1/auth/login';
const INVITE_URL = '/api/v1/invite';

const PLUGIN_GROUPS: Array<{ category: PluginMeta['category']; labelKey: string }> = [
  { category: 'moderation', labelKey: 'landing.groupModeration' },
  { category: 'automation', labelKey: 'landing.groupAutomation' },
  { category: 'engagement', labelKey: 'landing.groupEngagement' },
  { category: 'integrations', labelKey: 'landing.groupIntegrations' },
  { category: 'core', labelKey: 'landing.groupCore' },
];

const COMMAND_CATEGORIES: Array<{ id: CommandCategory; labelKey: string }> = [
  { id: 'moderation', labelKey: 'landing.catModeration' },
  { id: 'admin', labelKey: 'landing.catAdmin' },
  { id: 'utility', labelKey: 'landing.catUtility' },
  { id: 'information', labelKey: 'landing.catInformation' },
  { id: 'roblox', labelKey: 'landing.catRoblox' },
];

const PERMISSION_KEYS: Record<CommandMeta['defaultPermission'], string> = {
  everyone: 'landing.permEveryone',
  moderator: 'landing.permModerator',
  admin: 'landing.permAdmin',
};

const SPECS: Array<{ icon: LucideIcon; key: string }> = [
  { icon: KeyRound, key: 'login' },
  { icon: Users, key: 'rbac' },
  { icon: Globe, key: 'lang' },
  { icon: MessageSquare, key: 'messages' },
  { icon: FileText, key: 'portals' },
  { icon: ScrollText, key: 'logs' },
];

/** The login callback lands here with ?authError=… when Discord sign-in fails; say so instead of failing silently. */
function useAuthErrorToast() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const authError = params.get('authError');

  useEffect(() => {
    if (!authError) return;
    toast.danger(t('landing.authError'));
    navigate('/', { replace: true });
  }, [authError, navigate, t]);
}

const pillBase =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
const pillLight = `${pillBase} bg-white text-black hover:bg-zinc-200`;
const pillDark = `${pillBase} border border-border bg-surface text-foreground hover:bg-surface-secondary`;

export function LandingPage() {
  const { authenticated } = useAuth();
  const { t } = useTranslation();
  useAuthErrorToast();

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl">
        <Hero authenticated={authenticated} />
        <DashboardPreview />
        <PluginsSection />
        <CommandsSection />
        <SpecsSection />
        <CloseSection authenticated={authenticated} />
        <footer className="mt-20 flex flex-wrap items-center justify-between gap-4 border-t border-border py-8 text-sm text-muted">
          <NightBotLockup height={44} />
          <nav className="flex gap-5">
            <Link to="/docs" className="hover:text-foreground">
              {t('nav.docs')}
            </Link>
            <a href={INVITE_URL} className="hover:text-foreground">
              {t('landing.ctaAdd')}
            </a>
          </nav>
        </footer>
      </div>
    </AppShell>
  );
}

function PrimaryAction({ authenticated }: { authenticated: boolean }) {
  const { t } = useTranslation();
  return authenticated ? (
    <Link to="/servers" className={pillLight}>
      {t('landing.ctaDashboard')}
      <ArrowRight className="h-4 w-4 rtl:rotate-180" />
    </Link>
  ) : (
    <a href={LOGIN_URL} className={pillLight}>
      {t('landing.ctaLogin')}
      <ArrowRight className="h-4 w-4 rtl:rotate-180" />
    </a>
  );
}

function Hero({ authenticated }: { authenticated: boolean }) {
  const { t } = useTranslation();
  return (
    <section className="pt-10 pb-12 sm:pt-16 sm:pb-16">
      <h1 className="max-w-4xl text-[2.5rem] font-medium leading-[1.05] tracking-[-0.03em] sm:text-6xl lg:text-7xl">
        {t('landing.heroTitle')}
      </h1>
      <div className="mt-6 flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
        <p className="max-w-xl text-base leading-relaxed text-muted sm:text-lg">{t('landing.heroSubtitle')}</p>
        <div className="flex flex-col gap-3 sm:items-start lg:items-end">
          <div className="flex flex-wrap gap-3">
            <PrimaryAction authenticated={authenticated} />
            <a href={INVITE_URL} className={pillDark}>
              {t('landing.ctaAdd')}
            </a>
          </div>
          <p className="text-xs text-muted">{t('landing.heroNote')}</p>
        </div>
      </div>
    </section>
  );
}

const PREVIEW_NAV: Array<{ icon: LucideIcon; label: string; active?: boolean; on?: boolean }> = [
  { icon: LayoutDashboard, label: 'Overview' },
  { icon: Settings, label: 'Settings' },
  { icon: ShieldAlert, label: 'Automod', active: true, on: true },
  { icon: Gauge, label: 'Auto Slowmode', on: true },
  { icon: Ban, label: 'Ban Appeal', on: true },
  { icon: ScrollText, label: 'Logging', on: true },
  { icon: Users, label: 'Welcome', on: false },
];

const PREVIEW_FILTERS: Array<{ name: string; detail: string; on: boolean }> = [
  { name: 'Spam', detail: '5 messages in 4s', on: true },
  { name: 'Discord invites', detail: 'Allow own server', on: true },
  { name: 'Mass mentions', detail: 'More than 6 mentions', on: true },
  { name: 'Bad words', detail: '42 words, leetspeak on', on: true },
  { name: 'Links', detail: 'Allowlist: 3 domains', on: false },
];

const PREVIEW_CASES: Array<{ id: number; action: string; user: string; when: string }> = [
  { id: 128, action: 'Timeout 10m', user: 'mazen_07', when: '2m' },
  { id: 127, action: 'Delete', user: 'nora.k', when: '9m' },
  { id: 126, action: 'Warn', user: 'darkfox', when: '24m' },
];

function Toggle({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-default'}`}
    >
      <span
        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-[inset-inline-start] ${
          on ? 'start-[1.125rem]' : 'start-0.5'
        }`}
      />
    </span>
  );
}

function DashboardPreview() {
  const { t } = useTranslation();
  return (
    <figure
      data-theme="dark"
      className="dark nb-light-field relative overflow-hidden rounded-[28px] border border-white/10 p-3 sm:p-6 lg:p-10"
      aria-label={t('landing.previewLabel')}
    >
      <div className="flex gap-5">
        <div className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b0d] shadow-[0_30px_80px_-20px_rgb(0_0_0/0.8)]">
          <div className="flex items-center gap-1.5 border-b border-border px-4 py-3">
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
          </div>
          <div className="flex text-[13px]">
            <aside className="hidden w-48 shrink-0 border-e border-border p-3 sm:block">
              <div className="mb-4 flex items-center gap-2 px-1">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-xs font-semibold text-white">
                  AR
                </span>
                <div className="min-w-0">
                  <p className="truncate font-medium">{tx('Arab Gamers')}</p>
                  <p className="text-[11px] text-muted">{tx('2,481 members')}</p>
                </div>
              </div>
              <ul className="space-y-0.5">
                {PREVIEW_NAV.map((item) => (
                  <li
                    key={item.label}
                    className={`flex items-center justify-between rounded-lg px-2 py-1.5 ${
                      item.active ? 'bg-default text-foreground' : 'text-muted'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <item.icon className={`h-3.5 w-3.5 ${item.active ? 'text-accent' : ''}`} />
                      {txListed(item.label)}
                    </span>
                    {item.on !== undefined && (
                      <span className={`h-1.5 w-1.5 rounded-full ${item.on ? 'bg-success' : 'bg-zinc-700'}`} />
                    )}
                  </li>
                ))}
              </ul>
            </aside>

            <div className="min-w-0 flex-1 p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-base font-semibold">{tx('Automod')}</p>
                  <p className="text-muted">{tx('Filters run on every new and edited message.')}</p>
                </div>
                <Toggle on />
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-[1.4fr_1fr]">
                <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
                  {PREVIEW_FILTERS.map((f) => (
                    <li key={f.name} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="font-medium">{txListed(f.name)}</p>
                        <p className="truncate text-[12px] text-muted">{txListed(f.detail)}</p>
                      </div>
                      <Toggle on={f.on} />
                    </li>
                  ))}
                </ul>

                <div className="hidden rounded-xl border border-border bg-surface md:block">
                  <p className="border-b border-border px-3 py-2.5 font-medium">{tx('Recent cases')}</p>
                  <ul className="divide-y divide-border">
                    {PREVIEW_CASES.map((c) => (
                      <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate">
                            <span className="nb-num text-muted">#{c.id}</span> {txListed(c.action)}
                          </p>
                          <p dir="auto" className="truncate text-[12px] text-muted">
                            @{c.user}
                          </p>
                        </div>
                        <span className="nb-num text-[12px] text-muted">{c.when}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between rounded-xl border border-border bg-surface px-3 py-2.5">
                <span className="flex items-center gap-2 text-muted">
                  <Hash className="h-3.5 w-3.5" />
                  {tx('Log actions to')} <span className="text-foreground">#mod-log</span>
                </span>
                <span className="rounded-full bg-accent px-3 py-1 text-[12px] font-medium text-white">
                  {tx('Save')}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="hidden w-60 shrink-0 overflow-hidden rounded-[26px] border border-white/10 bg-[#0b0b0d] p-4 shadow-[0_30px_80px_-20px_rgb(0_0_0/0.8)] lg:block">
          <div className="mx-auto mb-4 h-5 w-20 rounded-full bg-zinc-900" />
          <p className="text-[11px] text-muted">nightbot.awtadlabs.com</p>
          <p className="mt-1 text-lg font-semibold">{tx('Ban appeal')}</p>
          <p className="text-[12px] text-muted">{tx('Arab Gamers')}</p>
          <div className="mt-4 space-y-3 text-[12px]">
            <div>
              <p className="mb-1 text-muted">{tx('Why were you banned?')}</p>
              <div className="rounded-lg border border-border bg-surface px-2.5 py-2">
                {tx('Spamming invites in #general')}
              </div>
            </div>
            <div>
              <p className="mb-1 text-muted">{tx('Why should we unban you?')}</p>
              <div className="h-16 rounded-lg border border-border bg-surface px-2.5 py-2">
                {tx("I read the rules and it won't happen again.")}
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-2">
              <ShieldCheck className="h-3.5 w-3.5 text-success" />
              {tx('Ban verified with Discord')}
            </div>
            <div className="rounded-full bg-accent py-2 text-center font-medium text-white">{tx('Submit appeal')}</div>
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-[11px] text-white/60">{t('landing.previewLabel')}</figcaption>
    </figure>
  );
}

function SectionHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="max-w-2xl">
      <h2 className="text-3xl font-medium tracking-[-0.02em] sm:text-4xl">{title}</h2>
      <p className="mt-3 text-muted leading-relaxed">{subtitle}</p>
    </div>
  );
}

function PluginsSection() {
  const { t } = useTranslation();
  const plugins = PLUGINS_REGISTRY.filter((p) => p.id !== 'settings');
  return (
    <section className="mt-24 sm:mt-32">
      <SectionHeading
        title={t('landing.pluginsTitle', { count: plugins.length })}
        subtitle={t('landing.pluginsSubtitle')}
      />
      <div className="mt-10 gap-x-12 md:columns-2">
        {PLUGIN_GROUPS.map((group) => {
          const items = plugins.filter((p) => p.category === group.category);
          if (items.length === 0) return null;
          return (
            <div key={group.category} className="mb-10 break-inside-avoid">
              <h3 className="flex items-baseline justify-between border-b border-border pb-2 text-sm font-medium text-muted">
                {t(group.labelKey)}
                <span className="nb-num">{items.length}</span>
              </h3>
              <ul className="divide-y divide-border">
                {items.map((p) => (
                  <li key={p.id} dir="auto" className="py-3.5">
                    <p className="font-medium">{txListed(p.defaultName)}</p>
                    <p className="mt-0.5 text-sm text-muted">{txListed(p.defaultDescription)}</p>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function CommandsSection() {
  const { t } = useTranslation();
  const [category, setCategory] = useState<CommandCategory>('moderation');
  const [showAll, setShowAll] = useState(false);
  const counts = useMemo(() => {
    const map = new Map<CommandCategory, number>();
    for (const c of BUILT_IN_COMMANDS) map.set(c.category, (map.get(c.category) ?? 0) + 1);
    return map;
  }, []);
  const inCategory = BUILT_IN_COMMANDS.filter((c) => c.category === category);
  const commands = showAll ? inCategory : inCategory.slice(0, COMMANDS_PREVIEW_COUNT);

  return (
    <section className="mt-24 sm:mt-32">
      <SectionHeading
        title={t('landing.commandsTitle', { count: BUILT_IN_COMMANDS.length })}
        subtitle={t('landing.commandsSubtitle')}
      />

      <div role="tablist" aria-label={t('nav.commands')} className="mt-8 flex flex-wrap gap-2">
        {COMMAND_CATEGORIES.map((c) => {
          const selected = c.id === category;
          return (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                setCategory(c.id);
                setShowAll(false);
              }}
              className={`inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors ${
                selected ? 'bg-white text-black' : 'border border-border bg-surface text-muted hover:text-foreground'
              }`}
            >
              {t(c.labelKey)}
              <span className={`nb-num text-xs ${selected ? 'text-black/60' : ''}`}>{counts.get(c.id) ?? 0}</span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel" className="mt-5 overflow-hidden rounded-2xl border border-border bg-surface">
        <ul className="grid divide-y divide-border sm:grid-cols-2 sm:divide-y-0">
          {commands.map((c) => (
            <li
              key={c.name}
              className="flex items-start justify-between gap-4 border-border px-5 py-4 sm:border-b sm:odd:border-e"
            >
              <div className="min-w-0">
                <p dir="ltr" className="font-mono text-sm text-foreground">
                  /{c.usages[0] ?? c.name}
                </p>
                <p dir="auto" className="mt-1 text-sm text-muted">
                  {txListed(c.description)}
                </p>
              </div>
              <span
                className="shrink-0 rounded-full bg-default px-2.5 py-0.5 text-xs text-muted"
                title={t('landing.commandsPermission')}
              >
                {t(PERMISSION_KEYS[c.defaultPermission])}
              </span>
            </li>
          ))}
        </ul>
        {inCategory.length > COMMANDS_PREVIEW_COUNT && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="w-full border-t border-border px-5 py-3 text-sm font-medium text-accent hover:bg-surface-secondary"
          >
            {showAll ? t('landing.showLess') : t('landing.showAll', { count: inCategory.length })}
          </button>
        )}
      </div>
    </section>
  );
}

function SpecsSection() {
  const { t } = useTranslation();
  return (
    <section className="mt-24 sm:mt-32">
      <h2 className="text-3xl font-medium tracking-[-0.02em] sm:text-4xl">{t('landing.specsTitle')}</h2>
      <dl className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
        {SPECS.map((s) => (
          <div key={s.key} className="bg-background p-6">
            <dt className="flex items-center gap-2.5 font-medium">
              <s.icon className="h-4 w-4 text-accent" />
              {t(`landing.specs.${s.key}Title`)}
            </dt>
            <dd className="mt-2 text-sm leading-relaxed text-muted">{t(`landing.specs.${s.key}Body`)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function CloseSection({ authenticated }: { authenticated: boolean }) {
  const { t } = useTranslation();
  return (
    <section className="mt-24 flex flex-col items-start gap-6 rounded-[28px] border border-border bg-surface p-8 sm:mt-32 sm:p-12 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-center gap-5">
        <NightBotMark size={64} />
        <div>
          <h2 className="text-3xl font-medium tracking-[-0.02em] sm:text-4xl">{t('landing.closeTitle')}</h2>
          <p className="mt-3 text-muted">{t('landing.closeBody')}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        <PrimaryAction authenticated={authenticated} />
        <Link to="/docs" className={pillDark}>
          <BookOpen className="h-4 w-4" />
          {t('landing.ctaDocs')}
        </Link>
      </div>
    </section>
  );
}
