import React, { useState } from 'react';
import { Button, Input, Label, Switch, TextArea } from '@heroui/react';
import { Plus, Trash2, Sun, Moon } from 'lucide-react';
import type { EmbedPayload } from '@nightbot/shared';
import { DiscordMarkdown } from './DiscordMarkdown.js';
import { validateEmbedDraft } from './validation.js';
import { tx } from '../../i18n/tx.js';

export function EmbedBuilder({ embed, onChange }: { embed: EmbedPayload; onChange: (next: EmbedPayload) => void }) {
  const [previewLight, setPreviewLight] = useState(false);
  const errors = validateEmbedDraft(embed);

  const patch = (partial: Partial<EmbedPayload>) => onChange({ ...embed, ...partial });

  const fields = embed.fields ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Left: Form */}
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>{tx('Author Name')}</Label>
            <Input
              value={embed.authorName ?? ''}
              onChange={(e) => patch({ authorName: e.target.value })}
              placeholder={tx('NightBot Moderation')}
            />
          </div>
          <div>
            <Label>{tx('Embed Accent Color')}</Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label={tx('Embed Accent Color')}
                value={embed.color || '#3b82f6'}
                onChange={(e) => patch({ color: e.target.value })}
                className="h-9 w-12 cursor-pointer rounded-lg border border-border bg-transparent"
              />
              <Input
                value={embed.color ?? '#3b82f6'}
                onChange={(e) => patch({ color: e.target.value })}
                placeholder="#3b82f6"
              />
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>{tx('Title')}</Label>
            <Input
              value={embed.title ?? ''}
              onChange={(e) => patch({ title: e.target.value })}
              placeholder={tx('Welcome to {server.name}')}
            />
          </div>
          <div>
            <Label>{tx('Title URL')}</Label>
            <Input
              value={embed.titleUrl ?? ''}
              onChange={(e) => patch({ titleUrl: e.target.value })}
              placeholder="https://nightbot.awtadlabs.com"
            />
          </div>
        </div>

        <div>
          <Label>{tx('Description')}</Label>
          <TextArea
            rows={4}
            value={embed.description ?? ''}
            onChange={(e) => patch({ description: e.target.value })}
            placeholder={tx('Supports Markdown & {variables}...')}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>{tx('Image URL')}</Label>
            <Input
              value={embed.imageUrl ?? ''}
              onChange={(e) => patch({ imageUrl: e.target.value })}
              placeholder="https://..."
            />
          </div>
          <div>
            <Label>{tx('Thumbnail URL')}</Label>
            <Input
              value={embed.thumbnailUrl ?? ''}
              onChange={(e) => patch({ thumbnailUrl: e.target.value })}
              placeholder="https://..."
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>{tx('Footer Text')}</Label>
            <Input
              value={embed.footerText ?? ''}
              onChange={(e) => patch({ footerText: e.target.value })}
              placeholder={tx('NightBot System')}
            />
          </div>
          <div className="flex items-end pb-1">
            <Switch isSelected={Boolean(embed.timestamp)} onChange={(v) => patch({ timestamp: v })}>
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                {tx('Include Timestamp')}
              </Switch.Content>
            </Switch>
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-border bg-surface-secondary/40 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              {tx('Fields ({count}/25)', { count: fields.length })}
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              isDisabled={fields.length >= 25}
              onPress={() =>
                patch({
                  fields: [...fields, { name: tx('New Field'), value: tx('Field value'), inline: false }],
                })
              }
            >
              <Plus className="h-3.5 w-3.5 me-1" /> {tx('Add Field')}
            </Button>
          </div>

          {fields.map((f, idx) => (
            <div key={idx} className="space-y-2 rounded-lg border border-border bg-surface p-2.5">
              <div className="flex items-center gap-2">
                <Input
                  value={f.name}
                  placeholder={tx('Field name')}
                  onChange={(e) => {
                    const copy = [...fields];
                    copy[idx] = { ...f, name: e.target.value };
                    patch({ fields: copy });
                  }}
                />
                <Switch
                  isSelected={Boolean(f.inline)}
                  onChange={(v) => {
                    const copy = [...fields];
                    copy[idx] = { ...f, inline: v };
                    patch({ fields: copy });
                  }}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    {tx('Inline')}
                  </Switch.Content>
                </Switch>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  isIconOnly
                  onPress={() => patch({ fields: fields.filter((_, i) => i !== idx) })}
                >
                  <Trash2 className="h-3.5 w-3.5 text-red-400" />
                </Button>
              </div>
              <TextArea
                rows={2}
                value={f.value}
                placeholder={tx('Field value')}
                onChange={(e) => {
                  const copy = [...fields];
                  copy[idx] = { ...f, value: e.target.value };
                  patch({ fields: copy });
                }}
              />
            </div>
          ))}
        </div>

        {errors.length > 0 && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300 space-y-1">
            {errors.map((e, i) => (
              <div key={i}>• {e}</div>
            ))}
          </div>
        )}
      </div>

      {/* Right: Isolated Discord Embed Preview */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted">
            {tx('Live Discord Embed Preview')}
          </span>
          <Button type="button" variant="ghost" size="sm" onPress={() => setPreviewLight((l) => !l)}>
            {previewLight ? <Moon className="h-3.5 w-3.5 me-1" /> : <Sun className="h-3.5 w-3.5 me-1" />}
            {previewLight ? tx('Dark Preview') : tx('Light Preview')}
          </Button>
        </div>

        <div className={`rounded-2xl p-4 ${previewLight ? 'discord-preview-light' : 'discord-preview-dark'}`}>
          <div
            className="rounded-lg border-s-4 bg-black/10 p-3.5 space-y-2"
            style={{ borderInlineStartColor: embed.color || '#3b82f6' }}
          >
            {embed.authorName && <div className="text-xs font-semibold opacity-90">{embed.authorName}</div>}
            <div className="flex justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1.5">
                {embed.title && (
                  <div className="font-bold text-base">
                    {embed.titleUrl ? <span className="text-[#00a8fc] underline">{embed.title}</span> : embed.title}
                  </div>
                )}
                {embed.description && <DiscordMarkdown text={embed.description} />}
              </div>
              {embed.thumbnailUrl && (
                <img src={embed.thumbnailUrl} alt="" className="h-16 w-16 rounded-lg object-cover shrink-0" />
              )}
            </div>

            {fields.length > 0 && (
              <div className="grid grid-cols-12 gap-2 pt-1">
                {fields.map((f, i) => (
                  <div key={i} className={f.inline ? 'col-span-4' : 'col-span-12'}>
                    <div className="text-xs font-bold">{f.name}</div>
                    <div className="text-xs opacity-90">
                      <DiscordMarkdown text={f.value} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {embed.imageUrl && (
              <img src={embed.imageUrl} alt="" className="mt-2 max-h-56 w-full rounded-lg object-cover" />
            )}

            {(embed.footerText || embed.timestamp) && (
              <div className="pt-1 text-[11px] opacity-70">
                {embed.footerText}
                {embed.footerText && embed.timestamp ? ' • ' : ''}
                {embed.timestamp ? tx('Today at 12:00 PM') : ''}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
