import React, { useState } from 'react';
import { Button, Label, Switch, TextArea } from '@heroui/react';
import type { MessagePayload } from '@nightbot/shared';
import { useTranslation } from 'react-i18next';
import { EmbedBuilder } from './EmbedBuilder.js';
import { ComponentsV2Builder } from './ComponentsV2Builder.js';
import { VariablePickerTab } from './VariablePickerTab.js';
import { StickerPicker } from '../common/StickerPicker.js';
import { tx } from '../../i18n/tx.js';

export function UnifiedMessageEditor({
  value,
  onChange,
  extras = true,
}: {
  value: MessagePayload;
  onChange: (next: MessagePayload) => void;
  /** False hides the mentions switch and the stickers, where they would do nothing. */
  extras?: boolean;
}) {
  const { t } = useTranslation();
  const [showVars, setShowVars] = useState(false);

  return (
    <div className="space-y-4 rounded-2xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator pb-3">
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={value.mode === 'text' ? 'primary' : 'outline'}
            onPress={() => onChange({ ...value, mode: 'text' })}
          >
            {t('builders.modeText')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={value.mode === 'embed' ? 'primary' : 'outline'}
            onPress={() =>
              onChange({
                ...value,
                mode: 'embed',
                embed: value.embed ?? { title: '', description: '', color: '#3b82f6' },
              })
            }
          >
            {t('builders.modeEmbed')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={value.mode === 'components_v2' ? 'primary' : 'outline'}
            onPress={() =>
              onChange({
                ...value,
                mode: 'components_v2',
                componentsV2: value.componentsV2 ?? [
                  {
                    type: 'container',
                    accentColor: '#006fee',
                    items: [{ type: 'text_display', content: tx('Welcome to **{server.name}**!') }],
                  },
                ],
              })
            }
          >
            {t('builders.modeComponentsV2')}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {extras && (
            <Switch
              isSelected={Boolean(value.allowMentions)}
              onChange={(v) => onChange({ ...value, allowMentions: v })}
            >
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                {t('builders.allowMentions')}
              </Switch.Content>
            </Switch>
          )}
          <Button type="button" size="sm" variant="ghost" onPress={() => setShowVars((s) => !s)}>
            {t('builders.variablesHelp')}
          </Button>
        </div>
      </div>

      {showVars && (
        <div className="rounded-xl border border-[#3B82F6]/30 bg-surface-secondary/30 p-3">
          <VariablePickerTab />
        </div>
      )}

      {value.mode !== 'components_v2' && (
        <div className="space-y-1.5">
          <Label>{tx('Message Content (Optional)')}</Label>
          <TextArea
            rows={3}
            value={value.content ?? ''}
            onChange={(e) => onChange({ ...value, content: e.target.value })}
            placeholder={tx('Supports Discord Markdown, emojis & {variables}...')}
          />
        </div>
      )}

      {value.mode === 'embed' && (
        <EmbedBuilder embed={value.embed ?? { color: '#3b82f6' }} onChange={(embed) => onChange({ ...value, embed })} />
      )}

      {value.mode === 'components_v2' && (
        <ComponentsV2Builder
          blocks={value.componentsV2 ?? []}
          onChange={(componentsV2) => onChange({ ...value, componentsV2 })}
        />
      )}

      {extras && <StickerPicker value={value.stickerId} onChange={(stickerId) => onChange({ ...value, stickerId })} />}
    </div>
  );
}
