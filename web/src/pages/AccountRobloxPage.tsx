import React, { useEffect, useState } from 'react';
import { Button, Card, Chip, Input, Label, toast } from '@heroui/react';
import { CheckCircle2, Gamepad2, Unlink } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { useTranslation } from 'react-i18next';
import { tx } from '../i18n/tx.js';

interface RobloxLink {
  discordUserId: string;
  robloxUserId: number;
  robloxUsername: string;
  verifiedAt: string;
}

export function AccountRobloxPage() {
  const { authenticated } = useAuth();
  const { t } = useTranslation();
  const [link, setLink] = useState<RobloxLink | null>(null);
  const [pendingCode, setPendingCode] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await apiFetch<{ link: RobloxLink | null; pendingCode: string | null }>('/api/v1/roblox/account');
    setLink(res.link);
    setPendingCode(res.pendingCode);
  };

  useEffect(() => {
    if (authenticated) void load();
  }, [authenticated]);

  const startVerify = async () => {
    if (!username.trim()) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ code: string }>('/api/v1/roblox/verify/start', {
        method: 'POST',
        body: JSON.stringify({ username }),
      });
      setPendingCode(res.code);
      toast.success(tx('Verification code generated!'));
    } finally {
      setBusy(false);
    }
  };

  const confirmVerify = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ link: RobloxLink }>('/api/v1/roblox/verify/confirm', {
        method: 'POST',
      });
      setLink(res.link);
      setPendingCode(null);
      toast.success(tx('Verified as {robloxUsername}!', { robloxUsername: res.link.robloxUsername }));
    } finally {
      setBusy(false);
    }
  };

  const unlink = async () => {
    await apiFetch('/api/v1/roblox/account', { method: 'DELETE' });
    setLink(null);
    toast.success(tx('Unlinked Roblox account'));
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-xl py-6">
        <Card className="nb-glow-card">
          <Card.Header className="flex flex-row items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/20 text-accent">
              <Gamepad2 className="h-5 w-5" />
            </span>
            <div>
              <Card.Title>{t('nav.accountRoblox')}</Card.Title>
              <Card.Description>{tx('Link your Roblox profile across all NightBot servers.')}</Card.Description>
            </div>
          </Card.Header>

          <Card.Content className="space-y-4">
            {!authenticated ? (
              <Button
                variant="primary"
                onPress={() => {
                  window.location.href = '/api/v1/auth/login';
                }}
              >
                {t('nav.login')}
              </Button>
            ) : link ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex items-center justify-between gap-3">
                <div className="space-y-1">
                  <Chip size="sm" color="success" variant="soft">
                    <Chip.Label className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" /> {tx('Verified')}
                    </Chip.Label>
                  </Chip>
                  <div className="text-lg font-bold">{link.robloxUsername}</div>
                  <div className="text-xs text-muted font-mono">
                    {tx('ID: {robloxUserId}', { robloxUserId: link.robloxUserId })}
                  </div>
                </div>
                <Button variant="danger-soft" size="sm" onPress={() => void unlink()}>
                  <Unlink className="h-4 w-4 me-1" /> {tx('Unlink')}
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>{tx('Roblox Username')}</Label>
                  <div className="flex gap-2">
                    <Input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={tx('BuilderMan')}
                    />
                    <Button variant="primary" isDisabled={busy} onPress={() => void startVerify()}>
                      {tx('Get Code')}
                    </Button>
                  </div>
                </div>

                {pendingCode && (
                  <div className="rounded-xl border border-accent/40 bg-accent/10 p-4 space-y-3">
                    <p className="text-sm">
                      {tx('Copy this code into your Roblox Profile About / Bio section, then click Verify:')}
                    </p>
                    <code className="block rounded-lg bg-black/50 p-2.5 text-center font-mono text-base font-bold text-accent">
                      {pendingCode}
                    </code>
                    <Button variant="primary" fullWidth isDisabled={busy} onPress={() => void confirmVerify()}>
                      {tx('Verify Bio Now')}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </Card.Content>
        </Card>
      </div>
    </AppShell>
  );
}
