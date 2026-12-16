import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DashboardPageKey, GuildCoreSettings, PluginId, RbacAction } from '@nightbot/shared';
import { applyDocumentLanguage, type NightBotLang } from '../i18n/index.js';
import { apiFetch } from './api.js';

export interface AuthUser {
  userId: string;
  username: string;
  globalName: string;
  avatarUrl: string | null;
  scopes: string[];
}

export interface AccessibleGuild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  botPresent: boolean;
  canManage: boolean;
  memberCount?: number;
}

export interface GuildChannelItem {
  id: string;
  name: string;
  type: number;
  parentId: string | null;
  position: number;
  isCategory: boolean;
  isText: boolean;
  isForum: boolean;
  nsfw: boolean;
}

export interface GuildRoleItem {
  id: string;
  name: string;
  color: string;
  position: number;
  managed: boolean;
  aboveBot: boolean;
  hasDangerousPerms: boolean;
  memberCount: number;
}

export interface GuildEmojiItem {
  id: string;
  name: string;
  animated: boolean;
  url: string;
}

export interface GuildStickerItem {
  id: string;
  name: string;
  url: string;
}

export interface GuildSummary {
  guild: {
    id: string;
    name: string;
    iconUrl: string | null;
    memberCount: number;
    boostCount: number;
    premiumTier: number;
    ownerId: string;
    isOwner: boolean;
  };
  stats: {
    activeCases: number;
    pendingAppeals: number;
    openSuggestions: number;
    enabledPluginCount: number;
    totalPlugins: number;
  };
  enabledPlugins: Record<PluginId, boolean>;
  core: GuildCoreSettings;
  permissionsByPage: Record<
    string,
    { view: boolean; create: boolean; edit: boolean; delete: boolean }
  >;
  channels: GuildChannelItem[];
  roles: GuildRoleItem[];
  emojis: GuildEmojiItem[];
  stickers: GuildStickerItem[];
}

export interface UserPreferences {
  pinnedGuildIds: string[];
  lastGuildId: string | null;
  showQuickReturn: boolean;
  language: 'en' | 'ar';
  theme: 'dark' | 'light';
}

interface AuthContextValue {
  loading: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  guilds: AccessibleGuild[];
  preferences: UserPreferences;
  theme: 'dark' | 'light';
  lang: NightBotLang;
  activeGuildId: string | null;
  guildSummary: GuildSummary | null;
  guildLoading: boolean;
  setActiveGuildId: (guildId: string | null) => void;
  refreshAuth: () => Promise<void>;
  refreshGuildSummary: (guildId?: string) => Promise<void>;
  toggleTheme: () => void;
  setLanguage: (lang: NightBotLang) => void;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  hasPagePerm: (page: DashboardPageKey, action: RbacAction) => boolean;
}

const DEFAULT_PREFS: UserPreferences = {
  pinnedGuildIds: [],
  lastGuildId: null,
  showQuickReturn: true,
  language: 'en',
  theme: 'dark',
};

const AuthContext = createContext<AuthContextValue | null>(null);

function applyThemeToDom(theme: 'dark' | 'light') {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.remove('dark', 'light');
  document.documentElement.classList.add(theme);
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('nightbot_theme', theme);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { i18n } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [guilds, setGuilds] = useState<AccessibleGuild[]>([]);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFS);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('nightbot_theme') : null;
    return saved === 'light' ? 'light' : 'dark';
  });
  const [lang, setLangState] = useState<NightBotLang>(() => (i18n.language === 'ar' ? 'ar' : 'en'));
  const [activeGuildId, setActiveGuildId] = useState<string | null>(null);
  const [guildSummary, setGuildSummary] = useState<GuildSummary | null>(null);
  const [guildLoading, setGuildLoading] = useState(false);

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  const refreshAuth = useCallback(async () => {
    try {
      const data = await apiFetch<{
        authenticated: boolean;
        user: AuthUser | null;
        guilds: AccessibleGuild[];
        preferences: UserPreferences | null;
      }>('/api/v1/auth/me', { silent: true });

      setAuthenticated(Boolean(data.authenticated));
      setUser(data.user ?? null);
      setGuilds(data.guilds ?? []);
      if (data.preferences) {
        setPreferences(data.preferences);
        if (data.preferences.theme) setTheme(data.preferences.theme);
        if (data.preferences.language) {
          setLangState(data.preferences.language);
          applyDocumentLanguage(data.preferences.language);
          void i18n.changeLanguage(data.preferences.language);
        }
      }
    } catch {
      setAuthenticated(false);
    } finally {
      setLoading(false);
    }
  }, [i18n]);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const refreshGuildSummary = useCallback(
    async (explicitId?: string) => {
      const id = explicitId ?? activeGuildId;
      if (!id) {
        setGuildSummary(null);
        return;
      }
      setGuildLoading(true);
      try {
        const summary = await apiFetch<GuildSummary>(`/api/v1/guilds/${id}/summary`, { silent: true });
        setGuildSummary(summary);
      } catch {
        setGuildSummary(null);
      } finally {
        setGuildLoading(false);
      }
    },
    [activeGuildId]
  );

  useEffect(() => {
    if (activeGuildId && authenticated) {
      void refreshGuildSummary(activeGuildId);
    }
  }, [activeGuildId, authenticated, refreshGuildSummary]);

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      setPreferences((prev) => ({ ...prev, ...patch }));
      if (!authenticated) return;
      try {
        const updated = await apiFetch<UserPreferences>('/api/v1/auth/preferences', {
          method: 'PATCH',
          body: JSON.stringify(patch),
          silent: true,
        });
        if (updated) setPreferences(updated);
      } catch {
        // Optimistic update remains locally
      }
    },
    [authenticated]
  );

  const toggleTheme = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    void updatePreferences({ theme: next });
  }, [theme, updatePreferences]);

  const setLanguage = useCallback(
    (nextLang: NightBotLang) => {
      setLangState(nextLang);
      applyDocumentLanguage(nextLang);
      void i18n.changeLanguage(nextLang);
      void updatePreferences({ language: nextLang });
    },
    [i18n, updatePreferences]
  );

  const hasPagePerm = useCallback(
    (page: DashboardPageKey, action: RbacAction): boolean => {
      if (!guildSummary) return false;
      return Boolean(guildSummary.permissionsByPage?.[page]?.[action]);
    },
    [guildSummary]
  );

  return (
    <AuthContext.Provider
      value={{
        loading,
        authenticated,
        user,
        guilds,
        preferences,
        theme,
        lang,
        activeGuildId,
        guildSummary,
        guildLoading,
        setActiveGuildId,
        refreshAuth,
        refreshGuildSummary,
        toggleTheme,
        setLanguage,
        updatePreferences,
        hasPagePerm,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
