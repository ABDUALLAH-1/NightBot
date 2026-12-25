import React from 'react';
import { Button, Card, Label } from '@heroui/react';
import { Plus, Trash2 } from 'lucide-react';
import type { EconomyConfig, ShopItem } from '@nightbot/shared';
import { MultiChannelPicker } from '../../components/common/ChannelPicker.js';
import { NumberField, SwitchField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker, SingleRolePicker } from '../../components/common/RolePicker.js';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { tx } from '../../i18n/tx.js';
import { useSectionConfig } from './useSectionConfig.js';

export function EconomyPage() {
  const { data, setData, loading, saving, dirty, save, reset } = useSectionConfig<EconomyConfig>('economy');

  const setChat = (patch: Partial<EconomyConfig['chat']>) =>
    data && setData({ ...data, chat: { ...data.chat, ...patch } });
  const setItem = (id: string, patch: Partial<ShopItem>) =>
    data && setData({ ...data, shop: data.shop.map((i) => (i.id === id ? { ...i, ...patch } : i)) });

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="economy" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading the Economy...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('How Members Earn Coins')}</Card.Title>
              <Card.Description>{tx('Coins are separate from XP. No real money is involved.')}</Card.Description>
            </Card.Header>
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <NumberField
                label={tx('Daily Reward')}
                max={100000}
                value={data.dailyAmount}
                onChange={(dailyAmount) => setData({ ...data, dailyAmount })}
              />
              <NumberField
                label={tx('Coins for Each Level')}
                hint={tx('Needs the Levels plugin.')}
                max={100000}
                value={data.perLevel}
                onChange={(perLevel) => setData({ ...data, perLevel })}
              />
              <div className="sm:col-span-2">
                <SwitchField
                  label={tx('Coins for Chatting')}
                  value={data.chat.enabled}
                  onChange={(enabled) => setChat({ enabled })}
                />
              </div>
              <NumberField
                label={tx('Lowest per Message')}
                max={1000}
                value={data.chat.min}
                onChange={(min) => setChat({ min })}
              />
              <NumberField
                label={tx('Highest per Message')}
                max={1000}
                value={data.chat.max}
                onChange={(max) => setChat({ max })}
              />
              <NumberField
                label={tx('Seconds Between Rewards')}
                max={600}
                value={data.chat.cooldownSec}
                onChange={(cooldownSec) => setChat({ cooldownSec })}
              />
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
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Sending Coins')}</Card.Title>
            </Card.Header>
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <SwitchField
                label={tx('Members Can Send Coins')}
                value={data.transfers}
                onChange={(transfers) => setData({ ...data, transfers })}
              />
              <NumberField
                label={tx('Lowest Account Age (Days)')}
                max={365}
                value={data.minAccountDays}
                onChange={(minAccountDays) => setData({ ...data, minAccountDays })}
              />
            </Card.Content>
          </Card>

          <Card className="nb-glow-card">
            <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <Card.Title>{tx('Shop')}</Card.Title>
                <Card.Description>{tx('0 hours sells the role for good.')}</Card.Description>
              </div>
              {data.shop.length < 25 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() =>
                    setData({ ...data, shop: [...data.shop, { id: `s_${Date.now()}`, price: 500, hours: 0 }] })
                  }
                >
                  <Plus className="h-4 w-4" /> {tx('Add Role')}
                </Button>
              )}
            </Card.Header>
            <Card.Content className="space-y-3">
              {data.shop.length === 0 && <p className="text-sm text-muted">{tx('The shop is empty.')}</p>}
              {data.shop.map((item) => (
                <div key={item.id} className="grid items-end gap-3 sm:grid-cols-[1fr_9rem_9rem_auto]">
                  <div>
                    <Label>{tx('Role')}</Label>
                    <SingleRolePicker
                      value={item.roleId}
                      onChange={(roleId) => setItem(item.id, { roleId: roleId ?? null })}
                    />
                  </div>
                  <NumberField
                    label={tx('Price')}
                    min={1}
                    value={item.price}
                    onChange={(price) => setItem(item.id, { price })}
                  />
                  <NumberField
                    label={tx('Hours')}
                    max={8760}
                    value={item.hours}
                    onChange={(hours) => setItem(item.id, { hours })}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={tx('Remove')}
                    onPress={() => setData({ ...data, shop: data.shop.filter((i) => i.id !== item.id) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </Card.Content>
          </Card>
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
