import React from 'react';
import { Button, Card, Label } from '@heroui/react';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { LEVEL_LIMITS, totalXpForLevel, type LevelReward, type LevelsConfig } from '@nightbot/shared';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { CardStyleEditor } from '../../components/common/CardStyleEditor.js';
import { MultiChannelPicker, SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { NumberField, SelectField, SwitchField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker, SingleRolePicker } from '../../components/common/RolePicker.js';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { tx, txOptions } from '../../i18n/tx.js';
import { useSectionConfig } from './useSectionConfig.js';

const PLACES = [
  ['same', 'Where the member is'],
  ['channel', 'In one channel'],
  ['dm', 'As a DM'],
  ['off', 'Nowhere'],
] as const;

interface CardProps {
  data: LevelsConfig;
  onChange: (next: LevelsConfig) => void;
}

function XpCard({ data, onChange }: CardProps) {
  const text = (patch: Partial<LevelsConfig['textXp']>) => onChange({ ...data, textXp: { ...data.textXp, ...patch } });
  const voice = (patch: Partial<LevelsConfig['voiceXp']>) =>
    onChange({ ...data, voiceXp: { ...data.voiceXp, ...patch } });
  return (
    <Card className="nb-glow-card">
      <Card.Header>
        <Card.Title>{tx('Earning XP')}</Card.Title>
        <Card.Description>{tx('Commands and deleted messages earn nothing.')}</Card.Description>
      </Card.Header>
      <Card.Content className="space-y-5">
        <SwitchField
          label={tx('XP for Messages')}
          value={data.textXp.enabled}
          onChange={(enabled) => text({ enabled })}
        />
        {data.textXp.enabled && (
          <div className="grid gap-4 sm:grid-cols-3">
            <NumberField
              label={tx('Lowest XP')}
              max={LEVEL_LIMITS.MAX_TEXT_XP}
              value={data.textXp.min}
              onChange={(min) => text({ min })}
            />
            <NumberField
              label={tx('Highest XP')}
              hint={tx('Each message gives a random amount between the two.')}
              max={LEVEL_LIMITS.MAX_TEXT_XP}
              value={data.textXp.max}
              onChange={(max) => text({ max })}
            />
            <NumberField
              label={tx('Wait Between Messages (Seconds)')}
              hint={tx('Stops people from earning XP with spam.')}
              max={600}
              value={data.textXp.cooldownSec}
              onChange={(cooldownSec) => text({ cooldownSec })}
            />
          </div>
        )}
        <SwitchField
          label={tx('XP for Voice')}
          hint={tx('Not for members who are alone, muted, or deafened.')}
          value={data.voiceXp.enabled}
          onChange={(enabled) => voice({ enabled })}
        />
        {data.voiceXp.enabled && (
          <div className="sm:max-w-xs">
            <NumberField
              label={tx('XP per Minute')}
              max={LEVEL_LIMITS.MAX_VOICE_XP}
              value={data.voiceXp.perMinute}
              onChange={(perMinute) => voice({ perMinute })}
            />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label>{tx('Channels Without XP')}</Label>
            <MultiChannelPicker
              filter="all"
              values={data.ignoredChannels}
              onChange={(ignoredChannels) => onChange({ ...data, ignoredChannels })}
            />
            <p className="mt-1 text-xs text-muted">{tx('A category stands for every channel in it.')}</p>
          </div>
          <div>
            <Label>{tx('Roles Without XP')}</Label>
            <MultiRolePicker
              values={data.ignoredRoles}
              onChange={(ignoredRoles) => onChange({ ...data, ignoredRoles })}
            />
          </div>
        </div>
      </Card.Content>
    </Card>
  );
}

function RewardsCard({ data, onChange }: CardProps) {
  const update = (id: string, patch: Partial<LevelReward>) =>
    onChange({ ...data, rewards: data.rewards.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const add = () => {
    const highest = Math.max(0, ...data.rewards.map((r) => r.level));
    const reward = { id: `r_${Date.now()}`, level: Math.min(LEVEL_LIMITS.MAX_LEVEL, highest + 5), roleId: '' };
    onChange({ ...data, rewards: [...data.rewards, reward] });
  };
  return (
    <Card className="nb-glow-card">
      <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <Card.Title>{tx('Level Rewards')}</Card.Title>
          <Card.Description>
            {tx(
              'Roles members get for reaching a level. They keep the earlier ones, and get them back when they rejoin.'
            )}
          </Card.Description>
        </div>
        {data.rewards.length < LEVEL_LIMITS.REWARDS && (
          <Button size="sm" variant="secondary" onPress={add}>
            <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Reward')}
          </Button>
        )}
      </Card.Header>
      <Card.Content className="space-y-3">
        {data.rewards.length === 0 && <p className="text-sm text-muted">{tx('No rewards yet.')}</p>}
        {data.rewards.map((reward) => (
          <div
            key={reward.id}
            className="grid items-start gap-3 rounded-xl border border-border bg-surface-secondary/40 p-3 sm:grid-cols-[9rem_1fr_auto]"
          >
            <NumberField
              label={tx('Level')}
              hint={tx('{xp} XP in total', { xp: totalXpForLevel(reward.level).toLocaleString('en-US') })}
              min={1}
              max={LEVEL_LIMITS.MAX_LEVEL}
              value={reward.level}
              onChange={(level) => update(reward.id, { level })}
            />
            <div>
              <Label>{tx('Role')}</Label>
              <SingleRolePicker
                value={reward.roleId}
                onChange={(roleId) => update(reward.id, { roleId: roleId ?? '' })}
              />
              {!reward.roleId && <p className="mt-1 text-xs text-warning">{tx('Pick a role before you save.')}</p>}
            </div>
            <Button
              variant="ghost"
              size="sm"
              isIconOnly
              className="sm:mt-6"
              aria-label={tx('Remove the reward for level {level}', { level: reward.level })}
              onPress={() => onChange({ ...data, rewards: data.rewards.filter((r) => r.id !== reward.id) })}
            >
              <Trash2 className="h-4 w-4 text-red-400" />
            </Button>
          </div>
        ))}
      </Card.Content>
    </Card>
  );
}

function AnnounceCard({ data, onChange }: CardProps) {
  const { announce } = data;
  const update = (patch: Partial<LevelsConfig['announce']>) =>
    onChange({ ...data, announce: { ...announce, ...patch } });
  return (
    <Card className="nb-glow-card">
      <Card.Header>
        <Card.Title>{tx('Level-Up Message')}</Card.Title>
      </Card.Header>
      <Card.Content className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={tx('Send It')}
            value={announce.where}
            options={txOptions(PLACES)}
            onChange={(where) => update({ where })}
          />
          {announce.where === 'channel' && (
            <div>
              <Label>{tx('Channel')}</Label>
              <SingleChannelPicker
                value={announce.channelId}
                onChange={(channelId) => update({ channelId: channelId ?? null })}
              />
            </div>
          )}
        </div>
        {announce.where !== 'off' && (
          <>
            <SwitchField
              label={tx('Add the Level Card')}
              value={announce.showCard}
              onChange={(showCard) => update({ showCard })}
            />
            <UnifiedMessageEditor value={announce.message} onChange={(message) => update({ message })} />
            <p className="text-xs text-muted">
              {tx('Write {user} for the member, {level} for the new level, and {xp} for all their XP.', {
                user: '{user}',
                level: '{level}',
                xp: '{xp}',
              })}
            </p>
          </>
        )}
      </Card.Content>
    </Card>
  );
}

export function LevelsPage() {
  const { guildId, data, setData, loading, saving, dirty, save, reset } = useSectionConfig<LevelsConfig>('levels');

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="levels" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Levels...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          <XpCard data={data} onChange={setData} />
          <RewardsCard data={data} onChange={setData} />
          <AnnounceCard data={data} onChange={setData} />
          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Level Card')}</Card.Title>
              <Card.Description>{tx('The picture members see with /rank.')}</Card.Description>
            </Card.Header>
            <Card.Content>
              <CardStyleEditor
                page="levels"
                style={data.card}
                previewBody={data.card}
                onChange={(card) => setData({ ...data, card })}
              />
            </Card.Content>
          </Card>
          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Leaderboard on the Website')}</Card.Title>
            </Card.Header>
            <Card.Content className="space-y-3">
              <SwitchField
                label={tx('Make It Public')}
                hint={tx('Anyone with the link sees the names, avatars, and levels of the top 100 members.')}
                value={data.webLeaderboard}
                onChange={(webLeaderboard) => setData({ ...data, webLeaderboard })}
              />
              {data.webLeaderboard && !dirty && (
                <a
                  href={`/leaderboard/${guildId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sm text-accent hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> {tx('Open the leaderboard')}
                </a>
              )}
            </Card.Content>
          </Card>
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
