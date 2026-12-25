import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Chip, Label, toast } from '@heroui/react';
import { Lock, Send, TriangleAlert, Unlock } from 'lucide-react';
import type { AntiNukeConfig, SecurityConfig } from '@nightbot/shared';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { NumberField, SwitchField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { TagInput } from '../../components/common/TagInput.js';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { tx, txDate, txListed } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { useSectionConfig } from './useSectionConfig.js';

interface HeldMember {
  userId: string;
  username: string | null;
  reason: string;
  byAntiNuke: boolean;
  roleCount: number;
  createdAt: string;
}

interface SecurityStatus {
  isOwner: boolean;
  antiNuke: AntiNukeConfig;
  health: { missingPermissions: string[]; rolesOutOfReach: string[] };
  quarantined: HeldMember[];
}

export function SecurityPage() {
  const { guildId } = useParams();
  const { data, setData, loading, saving, dirty, save, reset } = useSectionConfig<SecurityConfig>('security');
  const [status, setStatus] = useState<SecurityStatus | null>(null);
  const [antiNuke, setAntiNuke] = useState<AntiNukeConfig | null>(null);
  const [savingNuke, setSavingNuke] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch<SecurityStatus>(`/api/v1/guilds/${guildId}/security`);
    setStatus(res);
    setAntiNuke(res.antiNuke);
  }, [guildId]);

  useEffect(() => {
    void load().catch(() => null); // apiFetch already showed the reason
  }, [load]);

  const nukeDirty = Boolean(status && JSON.stringify(antiNuke) !== JSON.stringify(status.antiNuke));

  const saveAntiNuke = async () => {
    setSavingNuke(true);
    try {
      const res = await apiFetch<{ antiNuke: AntiNukeConfig }>(`/api/v1/guilds/${guildId}/security/anti-nuke`, {
        method: 'PUT',
        body: JSON.stringify(antiNuke),
      });
      setAntiNuke(res.antiNuke);
      setStatus((s) => s && { ...s, antiNuke: res.antiNuke });
      toast.success(tx('Anti-nuke settings saved'));
    } catch {
      // apiFetch already showed the reason; keep the edits so they can be corrected.
    } finally {
      setSavingNuke(false);
    }
  };

  const postNotice = () =>
    apiFetch(`/api/v1/guilds/${guildId}/security/honeypot-notice`, { method: 'POST' })
      .then(() => toast.success(tx('Posted the warning')))
      .catch(() => null);

  const release = (userId: string) =>
    apiFetch(`/api/v1/guilds/${guildId}/security/quarantine/${userId}/release`, { method: 'POST' })
      .then(async () => {
        toast.success(tx('Released, and gave the roles back'));
        await load();
      })
      .catch(() => null);

  const setRaid = (patch: Partial<SecurityConfig['raid']>) =>
    data && setData({ ...data, raid: { ...data.raid, ...patch } });
  const setHoneypot = (patch: Partial<SecurityConfig['honeypot']>) =>
    data && setData({ ...data, honeypot: { ...data.honeypot, ...patch } });

  const health = status?.health;
  const ownerOnly = !status?.isOwner;

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="security" />
      {loading || !data || !status || !antiNuke ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Security...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          {health && (health.missingPermissions.length > 0 || health.rolesOutOfReach.length > 0) && (
            <Card className="border border-warning/40 bg-warning/10" role="alert">
              <Card.Header className="flex flex-row items-center gap-2">
                <TriangleAlert className="h-5 w-5 shrink-0 text-warning" />
                <Card.Title>{tx('NightBot cannot protect everything yet')}</Card.Title>
              </Card.Header>
              <Card.Content className="space-y-2 text-sm">
                {health.missingPermissions.length > 0 && (
                  <p>
                    {tx('Missing permissions: {permissions}.', {
                      permissions: health.missingPermissions.map(txListed).join(', '),
                    })}
                  </p>
                )}
                {health.rolesOutOfReach.length > 0 && (
                  <p>
                    {tx(
                      'People with these roles cannot be stopped, because the roles are not below the NightBot role: {roles}. In Discord, open Server Settings, then Roles, and drag NightBot to the top.',
                      { roles: health.rolesOutOfReach.join(', ') }
                    )}
                  </p>
                )}
              </Card.Content>
            </Card>
          )}

          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Alerts')}</Card.Title>
            </Card.Header>
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{tx('Security Log Channel')}</Label>
                <SingleChannelPicker
                  value={data.logChannelId}
                  onChange={(logChannelId) => setData({ ...data, logChannelId })}
                />
              </div>
              <div>
                <Label>{tx('Roles to Ping in an Emergency')}</Label>
                <MultiRolePicker values={data.alertRoles} onChange={(alertRoles) => setData({ ...data, alertRoles })} />
              </div>
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Raid Protection')}</Card.Title>
              <Card.Description>
                {tx('Removes a wave of accounts that all join at once. Real people can join again when it is over.')}
              </Card.Description>
            </Card.Header>
            <Card.Content className="space-y-4">
              <SwitchField
                label={tx('Remove Raids')}
                value={data.raid.enabled}
                onChange={(enabled) => setRaid({ enabled })}
              />
              {data.raid.enabled && (
                <div className="grid gap-4 sm:grid-cols-3">
                  <NumberField
                    label={tx('Accounts That Join')}
                    min={3}
                    max={100}
                    value={data.raid.joins}
                    onChange={(joins) => setRaid({ joins })}
                  />
                  <NumberField
                    label={tx('Within (Seconds)')}
                    min={3}
                    max={120}
                    value={data.raid.windowSec}
                    onChange={(windowSec) => setRaid({ windowSec })}
                  />
                  <NumberField
                    label={tx('Over After (Quiet Minutes)')}
                    hint={tx('Until then, everyone who joins is removed.')}
                    min={1}
                    max={120}
                    value={data.raid.quietMinutes}
                    onChange={(quietMinutes) => setRaid({ quietMinutes })}
                  />
                </div>
              )}
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <Card.Title>{tx('Honeypot Channel')}</Card.Title>
                <Card.Description>
                  {tx(
                    'A trap channel. Hacked accounts write in every channel they see, so whoever writes here is removed and their messages from the last day are deleted. Staff are safe.'
                  )}
                </Card.Description>
              </div>
              <Button
                size="sm"
                variant="outline"
                isDisabled={dirty || !data.honeypot.channelId}
                onPress={() => void postNotice()}
              >
                <Send className="h-3.5 w-3.5 me-1" /> {tx('Post a Warning There')}
              </Button>
            </Card.Header>
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <SwitchField
                label={tx('Use a Honeypot Channel')}
                hint={tx('Post the warning first, so real members know not to write there.')}
                value={data.honeypot.enabled}
                onChange={(enabled) => setHoneypot({ enabled })}
              />
              <div>
                <Label>{tx('Channel')}</Label>
                <SingleChannelPicker
                  value={data.honeypot.channelId}
                  onChange={(channelId) => setHoneypot({ channelId: channelId ?? null })}
                />
              </div>
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header className="flex flex-row flex-wrap items-start justify-between gap-2">
              <div>
                <Card.Title>{tx('Anti-Nuke')}</Card.Title>
                <Card.Description>
                  {tx(
                    'Watches deleted channels and roles, bans, kicks, and webhook changes. Whoever does too many too fast loses their roles, and the server owner gets a DM.'
                  )}
                </Card.Description>
              </div>
              <Chip size="sm" variant="soft" color={ownerOnly ? 'default' : 'accent'}>
                <Lock className="h-3 w-3" />
                <Chip.Label>{tx('Server owner only')}</Chip.Label>
              </Chip>
            </Card.Header>
            <Card.Content>
              <fieldset disabled={ownerOnly} className="space-y-4 disabled:pointer-events-none disabled:opacity-60">
                <SwitchField
                  label={tx('Stop Nukes')}
                  value={antiNuke.enabled}
                  onChange={(enabled) => setAntiNuke({ ...antiNuke, enabled })}
                />
                {antiNuke.enabled && (
                  <div className="grid gap-4 sm:grid-cols-3">
                    <NumberField
                      label={tx('Stop at This Many Destructive Actions')}
                      min={2}
                      max={100}
                      value={antiNuke.limit}
                      onChange={(limit) => setAntiNuke({ ...antiNuke, limit })}
                    />
                    <NumberField
                      label={tx('For Trusted Staff')}
                      min={2}
                      max={500}
                      value={antiNuke.trustedLimit}
                      onChange={(trustedLimit) => setAntiNuke({ ...antiNuke, trustedLimit })}
                    />
                    <NumberField
                      label={tx('Within (Seconds)')}
                      min={10}
                      max={600}
                      value={antiNuke.windowSec}
                      onChange={(windowSec) => setAntiNuke({ ...antiNuke, windowSec })}
                    />
                    <div className="sm:col-span-3">
                      <Label>{tx('Trusted Staff (User IDs)')}</Label>
                      <TagInput
                        values={antiNuke.trustedUsers}
                        maxItems={50}
                        onChange={(trustedUsers) => setAntiNuke({ ...antiNuke, trustedUsers })}
                      />
                      <p className="mt-1 text-xs text-muted">
                        {tx(
                          'They get the higher limit, never a free pass, because a trusted account can be hacked too. Add other moderation bots here. To copy an ID, turn on Developer Mode in Discord, then right-click the person.'
                        )}
                      </p>
                    </div>
                  </div>
                )}
              </fieldset>
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('In Quarantine ({count})', { count: status.quarantined.length })}</Card.Title>
              <Card.Description>
                {tx('They have no roles and cannot write until someone releases them. Use /quarantine to add someone.')}
              </Card.Description>
            </Card.Header>
            <Card.Content className="space-y-2">
              {status.quarantined.length === 0 && (
                <p className="text-sm text-muted">{tx('Nobody is in quarantine.')}</p>
              )}
              {status.quarantined.map((held) => (
                <div
                  key={held.userId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-secondary/40 px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <p dir="auto" className="font-medium">
                      {held.username ?? held.userId}
                    </p>
                    <p dir="auto" className="text-xs text-muted">
                      {held.reason}
                    </p>
                    <p className="text-xs text-muted">
                      {tx('{date} · {count} saved roles', {
                        date: txDate(held.createdAt),
                        count: held.roleCount,
                      })}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    isDisabled={held.byAntiNuke && ownerOnly}
                    onPress={() => void release(held.userId)}
                  >
                    <Unlock className="h-3.5 w-3.5 me-1" />
                    {held.byAntiNuke && ownerOnly ? tx('Owner Only') : tx('Release')}
                  </Button>
                </div>
              ))}
            </Card.Content>
          </Card>
        </div>
      )}
      <UnsavedChangesBar
        dirty={dirty || nukeDirty}
        saving={saving || savingNuke}
        onSave={async () => {
          if (dirty) await save();
          if (nukeDirty) await saveAntiNuke();
        }}
        onDiscard={() => {
          reset();
          setAntiNuke(status?.antiNuke ?? null);
        }}
      />
    </AppShell>
  );
}
