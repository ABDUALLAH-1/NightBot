import React, { useEffect, useState } from 'react';
import { Button, Card, Label } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { formatCalendarDay, type BirthdaysConfig } from '@nightbot/shared';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { SelectField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { SingleRolePicker } from '../../components/common/RolePicker.js';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { tx } from '../../i18n/tx.js';
import { apiFetch } from '../../lib/api.js';
import { useSectionConfig } from './useSectionConfig.js';

interface NextBirthday {
  userId: string;
  name: string;
  day: number;
  month: number;
}

const HOURS = Array.from({ length: 24 }, (_, h) => [String(h), `${String(h).padStart(2, '0')}:00`] as const);
const OWN_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const ZONES = [...new Set(['UTC', OWN_ZONE, ...Intl.supportedValuesOf('timeZone')])];

export function BirthdaysPage() {
  const { i18n } = useTranslation();
  const { guildId, data, setData, loading, saving, dirty, save, reset } =
    useSectionConfig<BirthdaysConfig>('birthdays');
  const [next, setNext] = useState<NextBirthday[]>([]);

  useEffect(() => {
    if (!guildId) return;
    apiFetch<{ next: NextBirthday[] }>(`/api/v1/guilds/${guildId}/birthdays`, { silent: true })
      .then((res) => setNext(res.next))
      .catch(() => null);
  }, [guildId]);

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="birthdays" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Birthdays...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('On the Day')}</Card.Title>
              <Card.Description>
                {tx(
                  'Members share their birthday with /birthday set. NightBot stores only the day and the month, and deletes it when they leave.'
                )}
              </Card.Description>
            </Card.Header>
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{tx('Birthday Channel')}</Label>
                <SingleChannelPicker value={data.channelId} onChange={(channelId) => setData({ ...data, channelId })} />
              </div>
              <div>
                <Label>{tx('Role for the Day')}</Label>
                <SingleRolePicker value={data.roleId} onChange={(roleId) => setData({ ...data, roleId })} />
                <p className="mt-1 text-xs text-muted">{tx('Taken away again after 24 hours.')}</p>
              </div>
              <SelectField
                label={tx('Time of Day')}
                value={String(data.hour)}
                options={HOURS}
                onChange={(hour) => setData({ ...data, hour: Number(hour) })}
              />
              <div>
                <SelectField
                  label={tx('Time Zone')}
                  value={data.timeZone}
                  options={(ZONES.includes(data.timeZone) ? ZONES : [data.timeZone, ...ZONES]).map(
                    (zone) => [zone, zone.replaceAll('_', ' ')] as const
                  )}
                  onChange={(timeZone) => setData({ ...data, timeZone })}
                />
                {data.timeZone !== OWN_ZONE && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="mt-1"
                    onPress={() => setData({ ...data, timeZone: OWN_ZONE })}
                  >
                    {tx('Use mine: {zone}', { zone: OWN_ZONE.replaceAll('_', ' ') })}
                  </Button>
                )}
              </div>
            </Card.Content>
          </Card>
          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Birthday Message')}</Card.Title>
            </Card.Header>
            <Card.Content>
              <UnifiedMessageEditor value={data.message} onChange={(message) => setData({ ...data, message })} />
            </Card.Content>
          </Card>
          <Card className="nb-glow-card">
            <Card.Header>
              <Card.Title>{tx('Next Birthdays')}</Card.Title>
            </Card.Header>
            <Card.Content>
              {next.length === 0 ? (
                <p className="text-sm text-muted">{tx('Nobody has shared a birthday yet.')}</p>
              ) : (
                <ul className="divide-y divide-separator">
                  {next.map((b) => (
                    <li key={b.userId} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <bdi className="truncate">{b.name}</bdi>
                      <span className="shrink-0 text-muted">
                        {formatCalendarDay(b, i18n.language === 'ar' ? 'ar' : 'en')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card.Content>
          </Card>
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
