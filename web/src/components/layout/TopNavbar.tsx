import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@heroui/react';
import { BookOpen, Globe, LogOut, Menu, Moon, Search, Sun, User } from 'lucide-react';
import { useAuth } from '../../lib/authContext.js';
import { NightBotLogo } from '../NightBotLogo.js';
import { ServerSwitcher } from './ServerSwitcher.js';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../lib/api.js';

export function TopNavbar({
  onOpenPalette,
  onToggleMobileNav,
  showSidebarToggle = false,
}: {
  onOpenPalette: () => void;
  onToggleMobileNav?: () => void;
  showSidebarToggle?: boolean;
}) {
  const { authenticated, user, theme, toggleTheme, lang, setLanguage, refreshAuth } = useAuth();
  const { t } = useTranslation();
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const handleLogout = async () => {
    await apiFetch('/api/v1/auth/logout', { method: 'POST', silent: true });
    setUserMenuOpen(false);
    await refreshAuth();
    window.location.href = '/';
  };

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {showSidebarToggle && (
            <Button
              variant="ghost"
              size="sm"
              isIconOnly
              className="lg:hidden"
              aria-label="Open navigation"
              onPress={onToggleMobileNav}
            >
              <Menu className="h-5 w-5" />
            </Button>
          )}
          <Link to="/" className="shrink-0">
            <NightBotLogo size={30} showText />
          </Link>
          {authenticated && (
            <div className="hidden sm:block">
              <ServerSwitcher />
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            className="hidden md:inline-flex items-center gap-2 border border-border text-muted"
            onPress={onOpenPalette}
          >
            <Search className="h-3.5 w-3.5" />
            <span>{t('nav.commandPalette')}</span>
            <kbd className="rounded bg-surface-tertiary px-1.5 py-0.5 text-[10px] font-mono">Ctrl K</kbd>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            isIconOnly
            className="md:hidden"
            aria-label={t('nav.commandPalette')}
            onPress={onOpenPalette}
          >
            <Search className="h-4 w-4" />
          </Button>

          <Link to="/docs" className="hidden sm:inline-flex">
            <Button variant="ghost" size="sm">
              <BookOpen className="h-4 w-4 me-1.5" />
              {t('nav.docs')}
            </Button>
          </Link>

          <Button
            variant="ghost"
            size="sm"
            onPress={() => setLanguage(lang === 'en' ? 'ar' : 'en')}
            aria-label={t('nav.language')}
          >
            <Globe className="h-4 w-4 me-1" />
            <span className="text-xs font-semibold">{lang === 'en' ? 'AR' : 'EN'}</span>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            isIconOnly
            onPress={toggleTheme}
            aria-label={t('nav.theme')}
          >
            {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-[#006FEE]" />}
          </Button>

          {authenticated && user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((o) => !o)}
                className="flex items-center gap-2 rounded-full border border-border bg-surface p-1 pe-3 text-sm hover:border-[#3B82F6]/50"
              >
                {user.avatarUrl ? (
                  <img src={user.avatarUrl} alt="" className="h-7 w-7 rounded-full" />
                ) : (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#006FEE]/20 text-[#38BDF8]">
                    <User className="h-4 w-4" />
                  </span>
                )}
                <span className="hidden sm:inline max-w-[8rem] truncate font-medium">
                  {user.globalName}
                </span>
              </button>

              {userMenuOpen && (
                <div className="absolute end-0 z-50 mt-2 w-52 rounded-2xl border border-border bg-overlay p-1.5 shadow-2xl">
                  <Link
                    to="/servers"
                    onClick={() => setUserMenuOpen(false)}
                    className="block rounded-xl px-3 py-2 text-sm hover:bg-surface-secondary"
                  >
                    {t('nav.servers')}
                  </Link>
                  <Link
                    to="/account/roblox"
                    onClick={() => setUserMenuOpen(false)}
                    className="block rounded-xl px-3 py-2 text-sm hover:bg-surface-secondary"
                  >
                    {t('nav.accountRoblox')}
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start text-sm text-red-400 hover:bg-red-500/10"
                  >
                    <LogOut className="h-4 w-4" />
                    {t('nav.logout')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Button
              variant="primary"
              size="sm"
              onPress={() => {
                window.location.href = '/api/v1/auth/login';
              }}
            >
              <span className="sm:hidden">{lang === 'ar' ? 'دخول' : 'Login'}</span>
              <span className="hidden sm:inline">{t('nav.login')}</span>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
