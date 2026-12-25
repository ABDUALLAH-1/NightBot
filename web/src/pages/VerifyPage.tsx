import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card } from '@heroui/react';
import { CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../components/layout/AppShell.js';
import { applyDocumentLanguage, type NightBotLang } from '../i18n/index.js';
import { tx } from '../i18n/tx.js';
import { apiFetch, type ApiError } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { loadTurnstile } from '../lib/turnstile.js';

interface VerifyInfo {
  guild: { name: string; iconUrl: string | null };
  username: string;
  language: NightBotLang;
  siteKey: string;
  passed: boolean;
}

/** Opened from a private link in Discord. No login: the link says who it is for. */
export function VerifyPage() {
  const { token } = useParams();
  const { t, i18n } = useTranslation();
  const { authenticated, loading: signingIn } = useAuth();
  const [info, setInfo] = useState<VerifyInfo | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [passed, setPassed] = useState(false);
  const [sending, setSending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!token) return;
    apiFetch<VerifyInfo>(`/api/v1/portal/verify/${token}`, { silent: true })
      .then((res) => {
        setInfo(res);
        setPassed(res.passed);
      })
      .catch((err: ApiError) => setProblem(err.message));
  }, [token]);

  // A new member has never chosen a language here, so the page speaks the language of the server.
  useEffect(() => {
    if (!info || signingIn || authenticated) return;
    applyDocumentLanguage(info.language);
    void i18n.changeLanguage(info.language);
  }, [info, signingIn, authenticated, i18n]);

  const send = useCallback(
    async (captcha: string) => {
      setSending(true);
      setProblem(null);
      try {
        await apiFetch(`/api/v1/portal/verify/${token}`, {
          method: 'POST',
          body: JSON.stringify({ captcha }),
          silent: true,
        });
        setPassed(true);
      } catch (err) {
        setProblem((err as ApiError).message);
      } finally {
        setSending(false);
      }
    },
    [token]
  );

  const siteKey = info?.siteKey;
  const { language } = i18n;
  useEffect(() => {
    const element = box.current;
    if (!siteKey || passed || !element) return;
    let widget: string | undefined;
    let gone = false;
    const failed = () => setProblem(tx('The check could not be loaded. Switch off your ad blocker or try again.'));
    loadTurnstile()
      .then((turnstile) => {
        if (gone) return;
        widget = turnstile.render(element, {
          sitekey: siteKey,
          action: 'join',
          language,
          theme: 'auto',
          callback: (captcha) => void send(captcha),
          'error-callback': failed,
          'expired-callback': () => setAttempt((n) => n + 1),
        });
      })
      .catch(failed);
    return () => {
      gone = true;
      if (widget !== undefined) window.turnstile?.remove(widget);
    };
  }, [siteKey, passed, send, language, attempt]);

  return (
    <AppShell>
      <div className="mx-auto max-w-md py-10">
        <Card className="nb-glow-card p-6 text-center">
          {!info ? (
            <p className={problem ? 'text-sm text-amber-400' : 'text-sm text-muted'}>
              {problem ?? t('common.loading')}
            </p>
          ) : passed ? (
            <div className="space-y-3" role="status">
              <CircleCheck className="mx-auto h-10 w-10 text-success" />
              <h1 className="text-xl font-bold">{tx('You are in!')}</h1>
              <p className="text-sm text-muted">
                {tx('You can close this page and go back to {server} in Discord.', { server: info.guild.name })}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {info.guild.iconUrl && <img src={info.guild.iconUrl} alt="" className="mx-auto h-16 w-16 rounded-2xl" />}
              <h1 className="text-xl font-bold">{tx('Enter {server}', { server: info.guild.name })}</h1>
              <p className="text-sm text-muted">
                {tx('Finish this short check to show that you are a real person. You are checking in as {username}.', {
                  username: info.username,
                })}
              </p>
              <div ref={box} className="flex min-h-16 justify-center" />
              {sending && <p className="text-sm text-muted">{tx('One moment...')}</p>}
              {problem && (
                <div className="space-y-2" role="alert">
                  <p className="text-sm text-amber-400">{problem}</p>
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() => {
                      setProblem(null);
                      setAttempt((n) => n + 1);
                    }}
                  >
                    {tx('Try Again')}
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
