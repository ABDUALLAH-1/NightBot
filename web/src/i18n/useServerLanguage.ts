import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../lib/authContext.js';
import { applyDocumentLanguage, type NightBotLang } from './index.js';

/**
 * For public pages: a visitor who never chose a language here sees the language of the server.
 * It is not saved, and people who are logged in keep their own.
 */
export function useServerLanguage(language: NightBotLang | undefined): void {
  const { i18n } = useTranslation();
  const { authenticated, loading } = useAuth();
  useEffect(() => {
    if (!language || loading || authenticated) return;
    applyDocumentLanguage(language);
    void i18n.changeLanguage(language);
  }, [language, loading, authenticated, i18n]);
}
