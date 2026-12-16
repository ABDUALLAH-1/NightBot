import React from 'react';
import { NavLink, useParams } from 'react-router-dom';
import { PLUGINS_REGISTRY, type PluginId } from '@nightbot/shared';
import {
  Activity,
  Award,
  Bell,
  Blocks,
  FileText,
  Flag,
  Gamepad2,
  Gavel,
  Gauge,
  LayoutDashboard,
  Lightbulb,
  MessageSquare,
  Scale,
  ScrollText,
  Settings,
  ShieldAlert,
  Sparkles,
  Terminal,
  UserPlus,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../../lib/authContext.js';
import { useTranslation } from 'react-i18next';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Settings,
  ShieldAlert,
  Scale,
  MessageSquareReply: MessageSquare,
  Gauge,
  Gavel,
  Terminal,
  FileText,
  ScrollText,
  Blocks,
  Wrench,
  Sparkles,
  Bell,
  Flag,
  Gamepad2,
  Award,
  Lightbulb,
  UserPlus,
};

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { guildId } = useParams();
  const { guildSummary, hasPagePerm } = useAuth();
  const { t } = useTranslation();

  if (!guildId) return null;
  const base = `/dashboard/${guildId}`;

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
      isActive
        ? 'bg-[#006FEE]/20 text-[#38BDF8] ring-1 ring-[#3B82F6]/35'
        : 'text-muted hover:bg-surface-secondary hover:text-foreground'
    }`;

  const categories: Array<{ key: PluginId[]; label: string }> = [
    { key: ['automod', 'auto-punish', 'auto-slowmode', 'moderation', 'ban-appeal', 'report'], label: 'Moderation' },
    { key: ['logging', 'custom-commands', 'auto-reply', 'message-builder', 'recurring-reminders'], label: 'Automation' },
    { key: ['welcome', 'reaction-roles', 'suggestions', 'forms', 'starboard', 'roblox'], label: 'Community & Integrations' },
  ];

  return (
    <nav aria-label="Dashboard Navigation" className="space-y-5 p-3">
      <div className="space-y-1">
        <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-muted">Core</p>
        <NavLink to={base} end className={linkClass} onClick={onNavigate}>
          <span className="inline-flex items-center gap-2.5">
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            {t('nav.overview')}
          </span>
        </NavLink>
        {hasPagePerm('settings', 'view') && (
          <NavLink to={`${base}/settings`} className={linkClass} onClick={onNavigate}>
            <span className="inline-flex items-center gap-2.5">
              <Settings className="h-4 w-4 shrink-0" />
              {t('nav.settings')}
            </span>
          </NavLink>
        )}
        {hasPagePerm('commands', 'view') && (
          <NavLink to={`${base}/commands`} className={linkClass} onClick={onNavigate}>
            <span className="inline-flex items-center gap-2.5">
              <Terminal className="h-4 w-4 shrink-0" />
              {t('nav.commands')}
            </span>
          </NavLink>
        )}
        {hasPagePerm('usage-logs', 'view') && (
          <NavLink to={`${base}/usage-logs`} className={linkClass} onClick={onNavigate}>
            <span className="inline-flex items-center gap-2.5">
              <Activity className="h-4 w-4 shrink-0" />
              {t('nav.usageLogs')}
            </span>
          </NavLink>
        )}
      </div>

      {categories.map((cat) => {
        const plugins = PLUGINS_REGISTRY.filter((p) => cat.key.includes(p.id) && hasPagePerm(p.pageKey, 'view'));
        if (plugins.length === 0) return null;
        return (
          <div key={cat.label} className="space-y-1">
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
              {cat.label}
            </p>
            {plugins.map((p) => {
              const Icon = ICON_MAP[p.icon] ?? Blocks;
              const isEnabled = Boolean(guildSummary?.enabledPlugins?.[p.id]);
              return (
                <NavLink key={p.id} to={`${base}/${p.slug}`} className={linkClass} onClick={onNavigate}>
                  <span className="inline-flex items-center gap-2.5 truncate">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{p.defaultName}</span>
                  </span>
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      isEnabled ? 'bg-emerald-400 shadow-[0_0_8px_#17C964]' : 'bg-surface-tertiary'
                    }`}
                  />
                </NavLink>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}
