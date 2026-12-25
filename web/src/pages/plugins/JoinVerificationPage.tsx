import React, { useEffect, useState } from 'react';
import { Button, Card, Label, toast } from '@heroui/react';
import { Send, TriangleAlert } from 'lucide-react';
import type { JoinVerificationConfig } from '@nightbot/shared';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { NumberField, SelectField, SwitchField, TextField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { SingleRolePicker } from '../../components/common/RolePicker.js';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { tx } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { useSectionConfig } from './useSectionConfig.js';

export function JoinVerificationPage() {
  const { guildId, data, setData, loading, saving, dirty, save, reset } =
    useSectionConfig<JoinVerificationConfig>('joinVerification');
  const [websiteReady, setWebsiteReady] = useState(true);

  useEffect(() => {
    if (!guildId) return;
    apiFetch<{ websiteReady: boolean }>(`/api/v1/guilds/${guildId}/join-verification`, { silent: true })
      .then((res) => setWebsiteReady(res.websiteReady))
      .catch(() => null);
  }, [guildId]);

  const postPrompt = () =>
    apiFetch(`/api/v1/guilds/${guildId}/join-verification/prompt`, { method: 'POST' })
      .then(() => toast.success(tx('Posted the check')))
      .catch(() => null); // apiFetch already showed the reason

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="join-verification" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Join Verification...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('How to Set It Up')}</Card.Title>
            </Card.Header>
            <Card.Content>
              <ol className="list-decimal space-y-1.5 ps-5 text-sm text-muted">
                <li>{tx('In Discord, make a role for people who passed, and a channel for the check.')}</li>
                <li>
                  {tx(
                    'In the channel permissions, let only that role see your channels, and let @everyone see only the check channel.'
                  )}
                </li>
                <li>{tx('Give the role to the members you already have, so they keep their access.')}</li>
                <li>{tx('Pick both below, save, and post the check.')}</li>
              </ol>
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label={tx('The Check')}
                hint={
                  data.method === 'website'
                    ? tx(
                        'Opens a private link with a Cloudflare check. Stops most bots. IP addresses are never stored.'
                      )
                    : tx('One press on a button. Easy, but it only stops simple bots.')
                }
                value={data.method}
                options={[
                  ['website', tx('Check on the website (recommended)')],
                  ['button', tx('Press a button')],
                ]}
                onChange={(method) => setData({ ...data, method })}
              />
              <div>
                <Label>{tx('Role for People Who Passed')}</Label>
                <SingleRolePicker
                  value={data.verifiedRoleId}
                  onChange={(verifiedRoleId) => setData({ ...data, verifiedRoleId })}
                />
                {!data.verifiedRoleId && (
                  <p className="mt-1 text-xs text-warning">{tx('Without a role, nobody is asked to check in.')}</p>
                )}
              </div>
              {data.method === 'website' && !websiteReady && (
                <p role="alert" className="flex items-start gap-2 text-sm text-warning sm:col-span-2">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  {tx(
                    'The website check needs two free Cloudflare Turnstile keys. Whoever runs the bot has to add them to its .env file first.'
                  )}
                </p>
              )}
              <div>
                <Label>{tx('Check Channel')}</Label>
                <SingleChannelPicker value={data.channelId} onChange={(channelId) => setData({ ...data, channelId })} />
              </div>
              <div>
                <Label>{tx('Log Channel')}</Label>
                <SingleChannelPicker
                  value={data.logChannelId}
                  onChange={(logChannelId) => setData({ ...data, logChannelId })}
                />
              </div>
              <p className="text-xs text-muted sm:col-span-2">
                {tx('Welcome messages, automatic roles, and Roblox roles wait until the member passes.')}
              </p>
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <SwitchField
                label={tx('Remove People Who Never Check In')}
                hint={tx('Only for people who join while this is on. They can join again.')}
                value={data.kickUnverified}
                onChange={(kickUnverified) => setData({ ...data, kickUnverified })}
              />
              {data.kickUnverified && (
                <NumberField
                  label={tx('After (Hours)')}
                  min={1}
                  max={720}
                  value={data.kickAfterHours}
                  onChange={(kickAfterHours) => setData({ ...data, kickAfterHours })}
                />
              )}
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2">
              <Card.Title>{tx('The Message')}</Card.Title>
              <Button
                size="sm"
                variant="primary"
                isDisabled={dirty || !data.channelId || !data.verifiedRoleId}
                onPress={() => void postPrompt()}
              >
                <Send className="h-3.5 w-3.5 me-1" /> {tx('Post the Check')}
              </Button>
            </Card.Header>
            <Card.Content className="space-y-3">
              <TextField
                label={tx('Button Text')}
                maxLength={80}
                value={data.promptButtonLabel}
                onChange={(promptButtonLabel) => setData({ ...data, promptButtonLabel })}
              />
              <UnifiedMessageEditor
                value={data.promptMessage}
                onChange={(promptMessage) => setData({ ...data, promptMessage })}
              />
            </Card.Content>
          </Card>
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
