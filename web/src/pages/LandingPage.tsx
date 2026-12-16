import React from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Chip } from '@heroui/react';
import { ArrowRight, BookOpen, CheckCircle2, Command, Shield, Sparkles, Terminal, Workflow } from 'lucide-react';
import { BUILT_IN_COMMANDS, PLUGINS_REGISTRY } from '@nightbot/shared';
import { useAuth } from '../lib/authContext.js';
import { AppShell } from '../components/layout/AppShell.js';
import { NightBotLogo } from '../components/NightBotLogo.js';
import { useTranslation } from 'react-i18next';

export function LandingPage() {
  const { authenticated } = useAuth();
  const { t } = useTranslation();

  return (
    <AppShell>
      {/* Hero Banner */}
      <section className="nb-hero-banner relative overflow-hidden rounded-3xl border border-[#3B82F6]/25 px-6 py-14 sm:px-12 sm:py-20 text-center">
        <div className="pointer-events-none absolute -top-24 start-1/2 h-72 w-[38rem] -translate-x-1/2 rounded-full bg-[#006FEE]/20 blur-3xl" />

        <div className="relative mx-auto max-w-3xl space-y-6">
          <div className="flex justify-center">
            <NightBotLogo size={54} />
          </div>

          <Chip color="accent" variant="soft" className="mx-auto">
            <Chip.Label className="inline-flex items-center gap-1.5 px-2">
              <Sparkles className="h-3.5 w-3.5" />
              All 18 Plugins Unlocked • EN / AR RTL • HeroUI Black &amp; Blue
            </Chip.Label>
          </Chip>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">
            <span className="nb-gradient-text">{t('landing.heroTitle')}</span>
          </h1>

          <p className="mx-auto max-w-2xl text-base sm:text-lg text-muted leading-relaxed">
            {t('landing.heroSubtitle')}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              size="lg"
              variant="primary"
              onPress={() => {
                window.location.href = '/api/v1/invite';
              }}
            >
              {t('landing.ctaAdd')}
              <ArrowRight className="h-4 w-4 ms-2" />
            </Button>

            {authenticated ? (
              <Link to="/servers">
                <Button size="lg" variant="secondary">
                  {t('landing.ctaDashboard')}
                </Button>
              </Link>
            ) : (
              <Button
                size="lg"
                variant="secondary"
                onPress={() => {
                  window.location.href = '/api/v1/auth/login';
                }}
              >
                {t('nav.login')}
              </Button>
            )}

            <Link to="/docs">
              <Button size="lg" variant="outline">
                <BookOpen className="h-4 w-4 me-2" />
                {t('landing.ctaDocs')}
              </Button>
            </Link>
          </div>

          {/* Stats Strip */}
          <div className="mx-auto mt-8 grid max-w-2xl grid-cols-3 gap-4 rounded-2xl border border-border bg-surface/60 p-4 backdrop-blur">
            <div>
              <div className="text-2xl font-extrabold text-[#38BDF8]">{BUILT_IN_COMMANDS.length}+</div>
              <div className="text-xs text-muted">{t('landing.statsCommands')}</div>
            </div>
            <div>
              <div className="text-2xl font-extrabold text-[#3B82F6]">{PLUGINS_REGISTRY.length}</div>
              <div className="text-xs text-muted">{t('landing.statsPlugins')}</div>
            </div>
            <div>
              <div className="text-2xl font-extrabold text-emerald-400">60+</div>
              <div className="text-xs text-muted">{t('landing.statsVariables')}</div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Highlights */}
      <section className="mt-12 space-y-6">
        <div className="text-center space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold">{t('landing.featureGridTitle')}</h2>
          <p className="text-sm text-muted">Full functional parity, fast MongoDB isolation, and crisp Discord Components V2.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { icon: Shield, title: '18-Filter Automod + Anti-Bypass', desc: 'Zero-width & leetspeak normalization, poll filtering, invite backslash catching, subdomain allowlist & repeat offender escalation.' },
            { icon: Command, title: 'Components V2 & Embed Studio', desc: 'Visual containers, accessory sections, media galleries, separators, button rows, 25 embed fields, and dark/light previews.' },
            { icon: Workflow, title: 'Forms, Ban Appeals & Kanban', desc: 'Multi-page recruitment forms with quiz grading, Discord-ban verification appeal portals, and drag-and-drop Suggestions Kanban.' },
            { icon: Terminal, title: '61+ Commands + Custom Variables', desc: 'Slash, prefix, reply-to-moderate, --silent flags, nested {c!...} commands, and preset reason shortcuts.' },
            { icon: CheckCircle2, title: 'Roblox Account & Bind Sync', desc: 'Bio-code verification without external secrets, group rank binds, gamepasses, assets, age rules & exclusion lists.' },
            { icon: BookOpen, title: 'Built-In RBAC & Audit Logs', desc: 'Page-level View/Create/Edit/Delete role & user rules, Role Safety escalation guard, and 50-entry command/dashboard logs.' },
          ].map((feat) => (
            <Card key={feat.title} className="nb-glow-card p-1">
              <Card.Header className="flex flex-row items-center gap-3 pb-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#006FEE]/20 text-[#38BDF8]">
                  <feat.icon className="h-5 w-5" />
                </span>
                <Card.Title className="text-base">{feat.title}</Card.Title>
              </Card.Header>
              <Card.Content className="text-sm text-muted">{feat.desc}</Card.Content>
            </Card>
          ))}
        </div>
      </section>
    </AppShell>
  );
}
