import React from 'react';
import { Card, Input, Label, Switch } from '@heroui/react';
import type { StarboardConfig } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { MultiChannelPicker, SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { EmojiPicker } from '../../components/common/EmojiPicker.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { useSectionConfig } from './useSectionConfig.js';
import { tx } from '../../i18n/tx.js';

export function StarboardPage() {
  const { data, setData, loading, saving, dirty, save, reset } = useSectionConfig<StarboardConfig>('starboard');

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="starboard" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Starboard...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{tx('Starboard Channel')}</Label>
                <SingleChannelPicker value={data.channelId} onChange={(channelId) => setData({ ...data, channelId })} />
              </div>
              <div>
                <Label>{tx('Star Emoji')}</Label>
                <div className="pt-1">
                  <EmojiPicker value={data.emoji} onSelect={(emoji) => setData({ ...data, emoji })} />
                </div>
              </div>
              <div>
                <Label>{tx('Required Star Count')}</Label>
                <Input
                  type="number"
                  min={1}
                  value={String(data.requiredReactions)}
                  onChange={(e) => setData({ ...data, requiredReactions: Number(e.target.value) || 3 })}
                />
              </div>
              <div>
                <Label>{tx('Super Reaction Weight Multiplier')}</Label>
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={String(data.superReactionValue)}
                  onChange={(e) => setData({ ...data, superReactionValue: Number(e.target.value) || 1 })}
                />
              </div>
              <div>
                <Label>{tx('Embed Color Choice')}</Label>
                <select
                  value={data.colorChoice}
                  onChange={(e) => setData({ ...data, colorChoice: e.target.value as StarboardConfig['colorChoice'] })}
                  className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                >
                  <option value="specific">{tx('Specific Hex Color')}</option>
                  <option value="user_role">{tx('Author Highest Role Color')}</option>
                  <option value="bot_role">{tx('NightBot Role Color')}</option>
                  <option value="random">{tx('Random Accent')}</option>
                </select>
              </div>
              <div>
                <Label>{tx('Custom Starboard Color')}</Label>
                <Input value={data.embedColor} onChange={(e) => setData({ ...data, embedColor: e.target.value })} />
              </div>

              <div>
                <Label>{tx('Ignored Channels')}</Label>
                <MultiChannelPicker
                  values={data.ignoredChannels}
                  onChange={(ignoredChannels) => setData({ ...data, ignoredChannels })}
                />
              </div>
              <div>
                <Label>{tx('Ignored Roles')}</Label>
                <MultiRolePicker
                  values={data.ignoredRoles}
                  onChange={(ignoredRoles) => setData({ ...data, ignoredRoles })}
                />
              </div>

              <div className="sm:col-span-2 grid gap-3 sm:grid-cols-2 border-t border-separator pt-3">
                <Switch
                  isSelected={data.allowSelfStar}
                  onChange={(allowSelfStar) => setData({ ...data, allowSelfStar })}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Allow Authors to Star Own Messages')}
                  </Switch.Content>
                </Switch>
                <Switch
                  isSelected={data.showAttachments}
                  onChange={(showAttachments) => setData({ ...data, showAttachments })}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Include Image Attachments (NSFW protected)')}
                  </Switch.Content>
                </Switch>
                <Switch
                  isSelected={data.showReplyContext}
                  onChange={(showReplyContext) => setData({ ...data, showReplyContext })}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Show Reply Context Quote')}
                  </Switch.Content>
                </Switch>
                <Switch isSelected={data.showNickname} onChange={(showNickname) => setData({ ...data, showNickname })}>
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Show Server Nickname Instead of Username')}
                  </Switch.Content>
                </Switch>
              </div>
            </Card.Content>
          </Card>
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
