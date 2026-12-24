import React from 'react';
import { Card, Input, Label, Switch } from '@heroui/react';
import type { ReportConfig } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { SwitchField } from '../../components/common/fields.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { TagInput } from '../../components/common/TagInput.js';
import { useSectionConfig } from './useSectionConfig.js';
import { tx } from '../../i18n/tx.js';

export function ReportPage() {
  const { data, setData, loading, saving, dirty, save, reset } = useSectionConfig<ReportConfig>('report');

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="report" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">{tx('Loading Report configuration...')}</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{tx('Report Queue Channel')}</Label>
                <SingleChannelPicker
                  value={data.queueChannelId}
                  onChange={(queueChannelId) => setData({ ...data, queueChannelId })}
                />
              </div>
              <div>
                <Label>{tx('Notify Roles on Queued Reports')}</Label>
                <MultiRolePicker
                  values={data.notifyRoles}
                  onChange={(notifyRoles) => setData({ ...data, notifyRoles })}
                />
              </div>
              <div>
                <Label>{tx('Blocked Roles (Cannot Report)')}</Label>
                <MultiRolePicker
                  values={data.blockedRoles}
                  onChange={(blockedRoles) => setData({ ...data, blockedRoles })}
                />
              </div>
              <div>
                <Label>{tx('Exempt Roles (Cannot Be Reported)')}</Label>
                <MultiRolePicker
                  values={data.exemptRoles}
                  onChange={(exemptRoles) => setData({ ...data, exemptRoles })}
                />
              </div>

              <div>
                <Label>{tx('Required Distinct Reporters Before Queue')}</Label>
                <Input
                  type="number"
                  min={1}
                  value={String(data.requiredReportCount)}
                  onChange={(e) => setData({ ...data, requiredReportCount: Number(e.target.value) || 2 })}
                />
              </div>
              <div>
                <Label>{tx('Auto-Delete Message Threshold')}</Label>
                <Input
                  type="number"
                  min={1}
                  value={String(data.autoDeleteThreshold)}
                  onChange={(e) => setData({ ...data, autoDeleteThreshold: Number(e.target.value) || 5 })}
                />
              </div>

              <div className="sm:col-span-2 grid gap-3 sm:grid-cols-2 border-t border-separator pt-3">
                <Switch
                  isSelected={data.requireMultipleReports}
                  onChange={(requireMultipleReports) => setData({ ...data, requireMultipleReports })}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Require Multiple Distinct Reports Before Queueing')}
                  </Switch.Content>
                </Switch>
                <Switch
                  isSelected={data.autoDeleteEnabled}
                  onChange={(autoDeleteEnabled) => setData({ ...data, autoDeleteEnabled })}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Auto-Delete Reported Messages Over Threshold')}
                  </Switch.Content>
                </Switch>
                <Switch
                  isSelected={data.allowAnonymous}
                  onChange={(allowAnonymous) => setData({ ...data, allowAnonymous })}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Allow Anonymous Reports')}
                  </Switch.Content>
                </Switch>
                <Switch
                  isSelected={data.notifyReportersOnReview}
                  onChange={(notifyReportersOnReview) => setData({ ...data, notifyReportersOnReview })}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('DM Reporters When Resolved/Discarded')}
                  </Switch.Content>
                </Switch>
              </div>

              <div className="sm:col-span-2 space-y-4 border-t border-separator pt-3">
                <SwitchField
                  label={tx('Require a Reason')}
                  hint={tx('Right-clicking a message and choosing Report opens a small form.')}
                  value={data.askReason}
                  onChange={(askReason) => setData({ ...data, askReason })}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>{tx('Preset Reasons for Messages')}</Label>
                    <TagInput
                      values={data.messageReasons}
                      maxItems={25}
                      onChange={(messageReasons) => setData({ ...data, messageReasons })}
                    />
                    {data.messageReasons.length > 0 && (
                      <SwitchField
                        label={tx('Also Allow Their Own Words')}
                        value={data.allowCustomMessageReason}
                        onChange={(allowCustomMessageReason) => setData({ ...data, allowCustomMessageReason })}
                      />
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label>{tx('Preset Reasons for Members')}</Label>
                    <TagInput
                      values={data.userReasons}
                      maxItems={25}
                      onChange={(userReasons) => setData({ ...data, userReasons })}
                    />
                    {data.userReasons.length > 0 && (
                      <SwitchField
                        label={tx('Also Allow Their Own Words')}
                        value={data.allowCustomUserReason}
                        onChange={(allowCustomUserReason) => setData({ ...data, allowCustomUserReason })}
                      />
                    )}
                  </div>
                </div>
                <SwitchField
                  label={tx('Several Members Can Report the Same Message')}
                  hint={tx('Always on while you require several reports or use auto-delete.')}
                  value={data.allowMultipleUsersOnSameMessage}
                  onChange={(allowMultipleUsersOnSameMessage) => setData({ ...data, allowMultipleUsersOnSameMessage })}
                />
              </div>
            </Card.Content>
          </Card>
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
