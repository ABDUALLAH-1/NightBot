import React, { useEffect, useState } from 'react';
import { Button, Card, Chip, Label, toast } from '@heroui/react';
import { ExternalLink, Search, Send, Trash2 } from 'lucide-react';
import {
  SOCIAL_LIMITS,
  SOCIAL_PLATFORMS,
  type SocialAccount,
  type SocialAlertsConfig,
  type SocialPlatform,
} from '@nightbot/shared';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { SelectField, TextField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { SingleRolePicker } from '../../components/common/RolePicker.js';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { tx } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { useSectionConfig } from './useSectionConfig.js';

interface Status {
  available: Record<SocialPlatform, boolean>;
  failing: string[];
}

/** The names of the services are brands, so they are the same in every language. */
const SERVICE_NAMES: Record<SocialPlatform, string> = { youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick' };

const defaultMessage = (platform: SocialPlatform): SocialAccount['message'] => {
  const vars = { creator: '{creator}', title: '{title}', url: '{url}' };
  return {
    mode: 'text',
    content:
      platform === 'youtube'
        ? tx('{creator} posted a new video: **{title}**\n{url}', vars)
        : tx('{creator} is live: **{title}**\n{url}', vars),
    allowMentions: false,
  };
};

function AddAccount({
  guildId,
  status,
  onAdd,
}: {
  guildId: string;
  status: Status;
  onAdd: (a: SocialAccount) => void;
}) {
  const [platform, setPlatform] = useState<SocialPlatform>('youtube');
  const [input, setInput] = useState('');
  const [searching, setSearching] = useState(false);
  const ready = status.available[platform];

  const find = async () => {
    setSearching(true);
    await apiFetch<{ account: { accountId: string; name: string; url: string } }>(
      `/api/v1/guilds/${guildId}/social-alerts/find`,
      { method: 'POST', body: JSON.stringify({ platform, input }) }
    )
      .then(({ account }) => {
        onAdd({ id: `s_${Date.now()}`, platform, ...account, message: defaultMessage(platform) });
        setInput('');
      })
      .catch(() => null); // apiFetch already showed the reason
    setSearching(false);
  };

  return (
    <Card className="nb-glow-card">
      <Card.Header>
        <Card.Title>{tx('Follow an Account')}</Card.Title>
      </Card.Header>
      <Card.Content className="space-y-3">
        <div className="grid items-start gap-3 sm:grid-cols-[10rem_1fr_auto]">
          <SelectField
            label={tx('Service')}
            value={platform}
            options={SOCIAL_PLATFORMS.map((p) => [p, SERVICE_NAMES[p]] as const)}
            onChange={setPlatform}
          />
          <TextField
            label={tx('Name or Link')}
            maxLength={200}
            placeholder={platform === 'youtube' ? `@${tx('name')}` : tx('name')}
            value={input}
            onChange={setInput}
          />
          <Button
            variant="primary"
            className="sm:mt-6"
            isDisabled={!ready || !input.trim() || searching}
            onPress={() => void find()}
          >
            <Search className="h-3.5 w-3.5 me-1" /> {tx('Find and Add')}
          </Button>
        </div>
        {!ready && (
          <p role="alert" className="text-sm text-warning">
            {tx('The keys for this service are missing. Whoever runs the bot has to add them to its .env file first.')}
          </p>
        )}
      </Card.Content>
    </Card>
  );
}

export function SocialAlertsPage() {
  const { guildId, data, setData, loading, saving, dirty, save, reset } =
    useSectionConfig<SocialAlertsConfig>('socialAlerts');
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    if (!guildId) return;
    apiFetch<Status>(`/api/v1/guilds/${guildId}/social-alerts`, { silent: true })
      .then(setStatus)
      .catch(() => null);
  }, [guildId]);

  const update = (id: string, patch: Partial<SocialAccount>) =>
    data && setData({ accounts: data.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)) });
  const test = (account: SocialAccount) =>
    apiFetch(`/api/v1/guilds/${guildId}/social-alerts/test`, { method: 'POST', body: JSON.stringify(account) })
      .then(() => toast.success(tx('Sent a test alert')))
      .catch(() => null);

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="social-alerts" />
      {loading || !data || !status ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Social Alerts...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          {data.accounts.length < SOCIAL_LIMITS.ACCOUNTS && (
            <AddAccount
              guildId={guildId!}
              status={status}
              onAdd={(account) => setData({ accounts: [...data.accounts, account] })}
            />
          )}
          <p className="text-xs text-muted">
            {tx(
              'New videos are seen within about 5 minutes, streams within about 2 minutes. A stream message changes when the stream ends.'
            )}
          </p>
          {data.accounts.length === 0 && <p className="text-sm text-muted">{tx('You follow no account yet.')}</p>}
          {data.accounts.map((account) => (
            <Card key={account.id} className="nb-glow-card">
              <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Chip size="sm" variant="soft" color="accent">
                    <Chip.Label>{SERVICE_NAMES[account.platform]}</Chip.Label>
                  </Chip>
                  <a
                    href={account.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-w-0 items-center gap-1 font-medium hover:underline"
                  >
                    <bdi className="truncate">{account.name}</bdi>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted" />
                  </a>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    isDisabled={!account.channelId}
                    onPress={() => void test(account)}
                  >
                    <Send className="h-3.5 w-3.5 me-1" /> {tx('Send a Test')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    isIconOnly
                    aria-label={tx('Stop following {name}', { name: account.name })}
                    onPress={() => setData({ accounts: data.accounts.filter((a) => a.id !== account.id) })}
                  >
                    <Trash2 className="h-4 w-4 text-red-400" />
                  </Button>
                </div>
              </Card.Header>
              <Card.Content className="space-y-4">
                {status.failing.includes(account.id) && (
                  <p role="alert" className="text-sm text-warning">
                    {tx('NightBot could not check this account the last time. It keeps trying.')}
                  </p>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label>{tx('Post In')}</Label>
                    <SingleChannelPicker
                      value={account.channelId}
                      onChange={(channelId) => update(account.id, { channelId: channelId ?? null })}
                    />
                    {!account.channelId && (
                      <p className="mt-1 text-xs text-warning">{tx('Without a channel, nothing is posted.')}</p>
                    )}
                  </div>
                  <div>
                    <Label>{tx('Ping This Role')}</Label>
                    <SingleRolePicker
                      value={account.pingRoleId}
                      onChange={(pingRoleId) => update(account.id, { pingRoleId: pingRoleId ?? null })}
                    />
                  </div>
                </div>
                <UnifiedMessageEditor value={account.message} onChange={(message) => update(account.id, { message })} />
                <p className="text-xs text-muted">
                  {tx('You can write {creator}, {title}, {url}, and for streams {category}.', {
                    creator: '{creator}',
                    title: '{title}',
                    url: '{url}',
                    category: '{category}',
                  })}
                </p>
              </Card.Content>
            </Card>
          ))}
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
