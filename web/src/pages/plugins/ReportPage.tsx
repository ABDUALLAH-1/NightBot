import React from 'react';
import { Card, Input, Label, Switch } from '@heroui/react';
import type { ReportConfig } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { TagInput } from '../../components/common/TagInput.js';
import { useSectionConfig } from './useSectionConfig.js';

export function ReportPage() {
  const { data, setData, loading, saving, dirty, save, reset } = useSectionConfig<ReportConfig>('report');

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="report" />
      {loading || !data ? (
        <p className="py-10 text-center text-sm text-muted">Loading Report configuration...</p>
      ) : (
        <div className="space-y-6 pb-20">
          <Card className="nb-glow-card">
            <Card.Content className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>Report Queue Channel</Label>
                <SingleChannelPicker
                  value={data.queueChannelId}
                  onChange={(queueChannelId) => setData({ ...data, queueChannelId })}
                />
              </div>
              <div>
                <Label>Notify Roles on Queued Reports</Label>
                <MultiRolePicker
                  values={data.notifyRoles}
                  onChange={(notifyRoles) => setData({ ...data, notifyRoles })}
                />
              </div>
              <div>
                <Label>Blocked Roles (Cannot Report)</Label>
                <MultiRolePicker
                  values={data.blockedRoles}
                  onChange={(blockedRoles) => setData({ ...data, blockedRoles })}
                />
              </div>
              <div>
                <Label>Exempt Roles (Cannot Be Reported)</Label>
                <MultiRolePicker
                  values={data.exemptRoles}
                  onChange={(exemptRoles) => setData({ ...data, exemptRoles })}
                />
              </div>

              <div>
                <Label>Required Distinct Reporters Before Queue</Label>
                <Input
                  type="number"
                  min={1}
                  value={String(data.requiredReportCount)}
                  onChange={(e) => setData({ ...data, requiredReportCount: Number(e.target.value) || 2 })}
                />
              </div>
              <div>
                <Label>Auto-Delete Message Threshold</Label>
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
                    Require Multiple Distinct Reports Before Queueing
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
                    Auto-Delete Reported Messages Over Threshold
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
                    Allow Anonymous Reports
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
                    DM Reporters When Resolved/Discarded
                  </Switch.Content>
                </Switch>
              </div>

              <div className="sm:col-span-2 space-y-3 border-t border-separator pt-3">
                <div>
                  <Label>Preset Message Report Reasons</Label>
                  <TagInput
                    values={data.messageReasons}
                    onChange={(messageReasons) => setData({ ...data, messageReasons })}
                  />
                </div>
                <div>
                  <Label>Preset User Report Reasons</Label>
                  <TagInput values={data.userReasons} onChange={(userReasons) => setData({ ...data, userReasons })} />
                </div>
              </div>
            </Card.Content>
          </Card>
        </div>
      )}
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
