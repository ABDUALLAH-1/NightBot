import React from 'react';
import { Button, Card, Input, Label, Switch } from '@heroui/react';
import { Plus, Trash2 } from 'lucide-react';
import { CARD_TEXT_LIMITS, type WelcomeCard, type WelcomeConfig, type WelcomeMessageItem } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { CardStyleEditor, DEFAULT_CARD_STYLE } from '../../components/common/CardStyleEditor.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { SwitchField, TextField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { useSectionConfig } from './useSectionConfig.js';
import { tx } from '../../i18n/tx.js';

function WelcomeCardEditor({ card, onChange }: { card?: WelcomeCard; onChange: (next: WelcomeCard) => void }) {
  const value = card ?? {
    enabled: false,
    title: tx('Welcome {user.nick}!'),
    subtitle: tx('You are member number {server.members}'),
    style: DEFAULT_CARD_STYLE,
  };
  return (
    <div className="space-y-4 rounded-xl border border-border bg-surface-secondary/40 p-3">
      <SwitchField
        label={tx('Add an Image Card')}
        hint={tx('A picture with the avatar and name of the member.')}
        value={value.enabled}
        onChange={(enabled) => onChange({ ...value, enabled })}
      />
      {value.enabled && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={tx('Big Text')}
              maxLength={CARD_TEXT_LIMITS.TITLE}
              value={value.title}
              onChange={(title) => onChange({ ...value, title })}
            />
            <TextField
              label={tx('Small Text')}
              maxLength={CARD_TEXT_LIMITS.SUBTITLE}
              value={value.subtitle}
              onChange={(subtitle) => onChange({ ...value, subtitle })}
            />
          </div>
          <CardStyleEditor
            page="welcome"
            style={value.style}
            previewBody={value}
            onChange={(style) => onChange({ ...value, style })}
          />
        </>
      )}
    </div>
  );
}

export function WelcomePage() {
  const { data, setData, loading, saving, dirty, save, reset } = useSectionConfig<WelcomeConfig>('welcome');

  const addMessage = () => {
    if (!data) return;
    const item: WelcomeMessageItem = {
      id: `wm_${Date.now()}`,
      type: 'join',
      sendInDm: false,
      deleteAfterMinutes: null,
      skipOnRejoin: false,
      message: {
        mode: 'embed',
        content: tx('Welcome {user}!'),
        embed: {
          title: tx('Welcome to {server.name}'),
          description: tx('You are our #{server.membersSuffix} member!'),
          color: '#3b82f6',
        },
        allowMentions: true,
      },
    };
    setData({ ...data, messages: [...data.messages, item] });
  };

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="welcome" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Welcome settings...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Autoroles & Screening')}</Card.Title>
            </Card.Header>
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{tx('Regular Member Autoroles')}</Label>
                <MultiRolePicker
                  values={data.regularAutoroles}
                  onChange={(regularAutoroles) => setData({ ...data, regularAutoroles })}
                />
              </div>
              <div>
                <Label>{tx('Bot Autoroles')}</Label>
                <MultiRolePicker
                  values={data.botAutoroles}
                  onChange={(botAutoroles) => setData({ ...data, botAutoroles })}
                />
              </div>
              <Switch
                isSelected={data.ignoreBotsForRegularAutoroles}
                onChange={(ignoreBotsForRegularAutoroles) => setData({ ...data, ignoreBotsForRegularAutoroles })}
              >
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  {tx('Ignore Bots for Regular Autoroles')}
                </Switch.Content>
              </Switch>
              <Switch
                isSelected={data.waitForMembershipScreening}
                onChange={(waitForMembershipScreening) => setData({ ...data, waitForMembershipScreening })}
              >
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  {tx('Wait Until Member Completes Screening')}
                </Switch.Content>
              </Switch>
            </Card.Content>
          </Card>

          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">
              {tx('Join, Goodbye & Ban Messages ({count})', { count: data.messages.length })}
            </h2>
            <Button variant="primary" size="sm" onPress={addMessage}>
              <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Message')}
            </Button>
          </div>

          {data.messages.map((item, idx) => (
            <Card key={item.id} className="nb-glow-card">
              <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={item.type}
                    onChange={(e) => {
                      const copy = [...data.messages];
                      copy[idx] = { ...item, type: e.target.value as WelcomeMessageItem['type'] };
                      setData({ ...data, messages: copy });
                    }}
                    className="rounded-xl border border-field-border bg-field-background px-3 py-1.5 text-sm font-medium"
                  >
                    <option value="join">{tx('Join Welcome')}</option>
                    <option value="goodbye">{tx('Goodbye')}</option>
                    <option value="ban">{tx('Ban Departure')}</option>
                  </select>

                  <Switch
                    isSelected={Boolean(item.sendInDm)}
                    onChange={(sendInDm) => {
                      const copy = [...data.messages];
                      copy[idx] = { ...item, sendInDm };
                      setData({ ...data, messages: copy });
                    }}
                  >
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      {tx('Send in DM')}
                    </Switch.Content>
                  </Switch>

                  {item.type === 'join' && (
                    <Switch
                      isSelected={Boolean(item.skipOnRejoin)}
                      onChange={(skipOnRejoin) => {
                        const copy = [...data.messages];
                        copy[idx] = { ...item, skipOnRejoin };
                        setData({ ...data, messages: copy });
                      }}
                    >
                      <Switch.Content>
                        <Switch.Control>
                          <Switch.Thumb />
                        </Switch.Control>
                        {tx('Skip on Rejoin')}
                      </Switch.Content>
                    </Switch>
                  )}
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  isIconOnly
                  onPress={() => setData({ ...data, messages: data.messages.filter((_, i) => i !== idx) })}
                >
                  <Trash2 className="h-4 w-4 text-red-400" />
                </Button>
              </Card.Header>

              <Card.Content className="space-y-4">
                {!item.sendInDm && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>{tx('Target Channel')}</Label>
                      <SingleChannelPicker
                        value={item.channelId}
                        onChange={(channelId) => {
                          const copy = [...data.messages];
                          copy[idx] = { ...item, channelId };
                          setData({ ...data, messages: copy });
                        }}
                      />
                    </div>
                    <div>
                      <Label>{tx('Auto-Delete After (Minutes, 0 = Never)')}</Label>
                      <Input
                        type="number"
                        min={0}
                        value={String(item.deleteAfterMinutes ?? 0)}
                        onChange={(e) => {
                          const v = Number(e.target.value) || 0;
                          const copy = [...data.messages];
                          copy[idx] = { ...item, deleteAfterMinutes: v > 0 ? v : null };
                          setData({ ...data, messages: copy });
                        }}
                      />
                    </div>
                  </div>
                )}

                <WelcomeCardEditor
                  card={item.card}
                  onChange={(card) => {
                    const copy = [...data.messages];
                    copy[idx] = { ...item, card };
                    setData({ ...data, messages: copy });
                  }}
                />

                <UnifiedMessageEditor
                  value={item.message}
                  onChange={(message) => {
                    const copy = [...data.messages];
                    copy[idx] = { ...item, message };
                    setData({ ...data, messages: copy });
                  }}
                />
              </Card.Content>
            </Card>
          ))}
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
