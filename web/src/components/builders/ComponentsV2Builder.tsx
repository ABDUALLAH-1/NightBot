import React, { useState } from 'react';
import { Button, Chip, Input, Label, TextArea, toast } from '@heroui/react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { ComponentsV2Block, ComponentsV2Button, ComponentsV2InnerBlock } from '@nightbot/shared';
import { DiscordMarkdown } from './DiscordMarkdown.js';
import { countComponentsV2Stats, validateComponentsV2Message } from './validation.js';
import { SingleRolePicker } from '../common/RolePicker.js';
import { tx, txNodes } from '../../i18n/tx.js';

export function ComponentsV2Builder({
  blocks,
  onChange,
}: {
  blocks: ComponentsV2Block[];
  onChange: (next: ComponentsV2Block[]) => void;
}) {
  const [jsonOpen, setJsonOpen] = useState(false);
  const [jsonDraft, setJsonDraft] = useState('');

  const stats = countComponentsV2Stats(blocks);
  const errors = validateComponentsV2Message(blocks);

  const addContainer = () =>
    onChange([
      ...blocks,
      {
        type: 'container',
        accentColor: '#006fee',
        spoiler: false,
        items: [{ type: 'text_display', content: tx('## NightBot Announcement\nCustomize this block.') }],
      },
    ]);

  const addInnerToTop = (item: ComponentsV2InnerBlock) => onChange([...blocks, item]);

  const moveBlock = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= blocks.length) return;
    const copy = [...blocks];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onChange(copy);
  };

  const renderInnerEditor = (
    item: ComponentsV2InnerBlock,
    updateItem: (next: ComponentsV2InnerBlock) => void,
    removeItem: () => void
  ) => (
    <div className="rounded-xl border border-border bg-surface p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <Chip size="sm" variant="soft" color="accent">
          <Chip.Label>{item.type.replace('_', ' ').toUpperCase()}</Chip.Label>
        </Chip>
        <Button type="button" size="sm" variant="ghost" isIconOnly onPress={removeItem}>
          <Trash2 className="h-3.5 w-3.5 text-red-400" />
        </Button>
      </div>

      {item.type === 'text_display' && (
        <TextArea
          rows={3}
          value={item.content}
          onChange={(e) => updateItem({ ...item, content: e.target.value })}
          placeholder={tx('Supports headers (#, ##), markdown & {variables}')}
        />
      )}

      {item.type === 'separator' && (
        <div className="flex flex-wrap gap-3 items-center text-sm">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={item.divider}
              onChange={(e) => updateItem({ ...item, divider: e.target.checked })}
            />
            {tx('Show divider line')}
          </label>
          <select
            value={item.spacing}
            onChange={(e) => updateItem({ ...item, spacing: e.target.value as 'small' | 'large' })}
            className="rounded-lg border border-field-border bg-field-background px-2 py-1 text-xs"
          >
            <option value="small">{tx('Small Spacing')}</option>
            <option value="large">{tx('Large Spacing')}</option>
          </select>
        </div>
      )}

      {item.type === 'section' && (
        <div className="space-y-2">
          {item.texts.map((line, tIdx) => (
            <div key={tIdx} className="flex gap-2">
              <Input
                value={line}
                onChange={(e) => {
                  const next = [...item.texts];
                  next[tIdx] = e.target.value;
                  updateItem({ ...item, texts: next });
                }}
              />
              {item.texts.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onPress={() => updateItem({ ...item, texts: item.texts.filter((_, i) => i !== tIdx) })}
                >
                  ×
                </Button>
              )}
            </div>
          ))}
          {item.texts.length < 3 && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onPress={() => updateItem({ ...item, texts: [...item.texts, tx('New text line')] })}
            >
              {tx('+ Line ({count}/3)', { count: item.texts.length })}
            </Button>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant={item.accessory?.kind === 'thumbnail' ? 'primary' : 'outline'}
              onPress={() =>
                updateItem({
                  ...item,
                  accessory:
                    item.accessory?.kind === 'thumbnail'
                      ? undefined
                      : { kind: 'thumbnail', url: 'https://cdn.discordapp.com/embed/avatars/0.png' },
                })
              }
            >
              {tx('Thumbnail Accessory')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={item.accessory?.kind === 'button' ? 'primary' : 'outline'}
              onPress={() =>
                updateItem({
                  ...item,
                  accessory:
                    item.accessory?.kind === 'button'
                      ? undefined
                      : {
                          kind: 'button',
                          button: { kind: 'link', label: tx('Open Link'), url: 'https://nightbot.awtadlabs.com' },
                        },
                })
              }
            >
              {tx('Button Accessory')}
            </Button>
          </div>
          {item.accessory?.kind === 'thumbnail' && (
            <Input
              value={item.accessory.url}
              placeholder={tx('Thumbnail image URL')}
              onChange={(e) =>
                updateItem({
                  ...item,
                  accessory: { kind: 'thumbnail', url: e.target.value },
                })
              }
            />
          )}
          {item.accessory?.kind === 'button' && (
            <ButtonConfigEditor
              btn={item.accessory.button}
              onChange={(b) => updateItem({ ...item, accessory: { kind: 'button', button: b } })}
            />
          )}
        </div>
      )}

      {item.type === 'media_gallery' && (
        <div className="space-y-2">
          {item.items.map((m, idx) => (
            <div key={idx} className="flex gap-2">
              <Input
                value={m.url}
                placeholder={tx('https://... image URL')}
                onChange={(e) => {
                  const next = [...item.items];
                  next[idx] = { ...m, url: e.target.value };
                  updateItem({ ...item, items: next });
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onPress={() => updateItem({ ...item, items: item.items.filter((_, i) => i !== idx) })}
              >
                ×
              </Button>
            </div>
          ))}
          {item.items.length < 10 && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onPress={() =>
                updateItem({
                  ...item,
                  items: [...item.items, { url: 'https://placehold.co/600x300/0f1624/38bdf8?text=NightBot' }],
                })
              }
            >
              {tx('+ Image ({count}/10)', { count: item.items.length })}
            </Button>
          )}
        </div>
      )}

      {item.type === 'button_row' && (
        <div className="space-y-2">
          {item.buttons.map((b, bIdx) => (
            <div key={bIdx} className="rounded-lg border border-border bg-surface-secondary/40 p-2 space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-xs font-medium text-muted">{tx('Button #{bIdx}', { bIdx: bIdx + 1 })}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onPress={() => updateItem({ ...item, buttons: item.buttons.filter((_, i) => i !== bIdx) })}
                >
                  {tx('Remove')}
                </Button>
              </div>
              <ButtonConfigEditor
                btn={b}
                onChange={(nextBtn) => {
                  const copy = [...item.buttons];
                  copy[bIdx] = nextBtn;
                  updateItem({ ...item, buttons: copy });
                }}
              />
            </div>
          ))}
          {item.buttons.length < 5 && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onPress={() =>
                updateItem({
                  ...item,
                  buttons: [
                    ...item.buttons,
                    { kind: 'link', label: tx('Docs'), url: 'https://nightbot.awtadlabs.com/docs' },
                  ],
                })
              }
            >
              {tx('+ Button ({count}/5)', { count: item.buttons.length })}
            </Button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Builder Editor */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-secondary/50 p-3">
          <div className="text-xs text-muted space-x-3">
            <span>{txNodes('Components: {bold}', { bold: <strong>{stats.totalComponents}/40</strong> })}</span>
            <span>{txNodes('Chars: {bold}', { bold: <strong>{stats.totalTextChars}/4000</strong> })}</span>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onPress={() => {
                setJsonDraft(JSON.stringify(blocks, null, 2));
                setJsonOpen((o) => !o);
              }}
            >
              {jsonOpen ? tx('Close JSON') : tx('Import / Export JSON')}
            </Button>
          </div>
        </div>

        {jsonOpen && (
          <div className="rounded-xl border border-border bg-surface p-3 space-y-2">
            <TextArea
              rows={6}
              value={jsonDraft}
              onChange={(e) => setJsonDraft(e.target.value)}
              className="font-mono text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="primary"
              onPress={() => {
                try {
                  const parsed = JSON.parse(jsonDraft) as ComponentsV2Block[];
                  if (Array.isArray(parsed)) {
                    onChange(parsed);
                    setJsonOpen(false);
                    toast.success(tx('Imported Components V2 JSON'));
                  }
                } catch {
                  toast.danger(tx('Invalid JSON array'));
                }
              }}
            >
              {tx('Apply JSON')}
            </Button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="primary" onPress={addContainer}>
            <Plus className="h-3.5 w-3.5 me-1" /> {tx('Container')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onPress={() => addInnerToTop({ type: 'text_display', content: tx('Hello from NightBot!') })}
          >
            {tx('+ Text Display')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onPress={() =>
              addInnerToTop({
                type: 'button_row',
                buttons: [{ kind: 'link', label: tx('Website'), url: 'https://nightbot.awtadlabs.com' }],
              })
            }
          >
            {tx('+ Button Row')}
          </Button>
        </div>

        <div className="space-y-3">
          {blocks.map((block, idx) =>
            block.type === 'container' ? (
              <div key={idx} className="rounded-2xl border border-[#3B82F6]/35 bg-surface-secondary/30 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#38BDF8]">{tx('CONTAINER #{idx}', { idx: idx + 1 })}</span>
                    <input
                      type="color"
                      aria-label={tx('Container Accent Color')}
                      value={block.accentColor || '#006fee'}
                      onChange={(e) => {
                        const copy = [...blocks];
                        copy[idx] = { ...block, accentColor: e.target.value };
                        onChange(copy);
                      }}
                      className="h-6 w-8 rounded border border-border bg-transparent"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <Button type="button" size="sm" variant="ghost" isIconOnly onPress={() => moveBlock(idx, -1)}>
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button type="button" size="sm" variant="ghost" isIconOnly onPress={() => moveBlock(idx, 1)}>
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      isIconOnly
                      onPress={() => onChange(blocks.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-400" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  {block.items.map((item, subIdx) => (
                    <div key={subIdx}>
                      {renderInnerEditor(
                        item,
                        (nextInner) => {
                          const copy = [...blocks];
                          const itemsCopy = [...block.items];
                          itemsCopy[subIdx] = nextInner;
                          copy[idx] = { ...block, items: itemsCopy };
                          onChange(copy);
                        },
                        () => {
                          const copy = [...blocks];
                          copy[idx] = { ...block, items: block.items.filter((_, i) => i !== subIdx) };
                          onChange(copy);
                        }
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onPress={() => {
                      const copy = [...blocks];
                      copy[idx] = {
                        ...block,
                        items: [...block.items, { type: 'text_display', content: tx('New text block') }],
                      };
                      onChange(copy);
                    }}
                  >
                    {tx('+ Text')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onPress={() => {
                      const copy = [...blocks];
                      copy[idx] = {
                        ...block,
                        items: [...block.items, { type: 'section', texts: [tx('Section text')] }],
                      };
                      onChange(copy);
                    }}
                  >
                    {tx('+ Section')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onPress={() => {
                      const copy = [...blocks];
                      copy[idx] = {
                        ...block,
                        items: [
                          ...block.items,
                          {
                            type: 'media_gallery',
                            items: [{ url: 'https://placehold.co/600x300/0f1624/38bdf8?text=NightBot' }],
                          },
                        ],
                      };
                      onChange(copy);
                    }}
                  >
                    {tx('+ Gallery')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onPress={() => {
                      const copy = [...blocks];
                      copy[idx] = {
                        ...block,
                        items: [...block.items, { type: 'separator', divider: true, spacing: 'small' }],
                      };
                      onChange(copy);
                    }}
                  >
                    {tx('+ Separator')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onPress={() => {
                      const copy = [...blocks];
                      copy[idx] = {
                        ...block,
                        items: [
                          ...block.items,
                          {
                            type: 'button_row',
                            buttons: [{ kind: 'link', label: tx('Visit'), url: 'https://nightbot.awtadlabs.com' }],
                          },
                        ],
                      };
                      onChange(copy);
                    }}
                  >
                    {tx('+ Buttons')}
                  </Button>
                </div>
              </div>
            ) : (
              <div key={idx}>
                {renderInnerEditor(
                  block,
                  (next) => {
                    const copy = [...blocks];
                    copy[idx] = next;
                    onChange(copy);
                  },
                  () => onChange(blocks.filter((_, i) => i !== idx))
                )}
              </div>
            )
          )}
        </div>

        {errors.length > 0 && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300 space-y-1">
            {errors.map((e, i) => (
              <div key={i}>• {e}</div>
            ))}
          </div>
        )}
      </div>

      {/* Live Preview */}
      <div className="space-y-2">
        <Label>{tx('Live Components V2 Preview')}</Label>
        <div className="discord-preview-dark rounded-2xl p-4 space-y-3">
          {blocks.length === 0 ? (
            <p className="text-xs text-muted">{tx('Add a Container or Text Display block to preview.')}</p>
          ) : (
            blocks.map((b, i) =>
              b.type === 'container' ? (
                <div
                  key={i}
                  className="rounded-xl border border-white/10 border-s-4 bg-[#313338] p-4 space-y-3"
                  style={{ borderInlineStartColor: b.accentColor || '#006fee' }}
                >
                  {b.items.map((item, j) => (
                    <PreviewInner key={j} item={item} />
                  ))}
                </div>
              ) : (
                <PreviewInner key={i} item={b} />
              )
            )
          )}
        </div>
      </div>
    </div>
  );
}

function ButtonConfigEditor({
  btn,
  onChange,
}: {
  btn: ComponentsV2Button;
  onChange: (next: ComponentsV2Button) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <select
        aria-label={tx('Button Action Kind')}
        value={btn.kind}
        onChange={(e) => onChange({ ...btn, kind: e.target.value as ComponentsV2Button['kind'] })}
        className="rounded-lg border border-field-border bg-field-background px-2 py-1.5 text-xs"
      >
        <option value="link">{tx('Link URL')}</option>
        <option value="role">{tx('Role Toggle')}</option>
        <option value="interaction">{tx('Interactive Trigger')}</option>
      </select>
      <Input
        value={btn.label ?? ''}
        placeholder={tx('Label')}
        onChange={(e) => onChange({ ...btn, label: e.target.value })}
      />
      {btn.kind === 'link' ? (
        <Input
          className="sm:col-span-2"
          value={btn.url ?? ''}
          placeholder="https://..."
          onChange={(e) => onChange({ ...btn, url: e.target.value })}
        />
      ) : btn.kind === 'role' ? (
        <div className="sm:col-span-2">
          <SingleRolePicker value={btn.roleId} onChange={(roleId) => onChange({ ...btn, roleId })} />
        </div>
      ) : (
        <Input
          className="sm:col-span-2"
          value={btn.interactionId ?? ''}
          placeholder={tx('Custom action ID')}
          onChange={(e) => onChange({ ...btn, interactionId: e.target.value })}
        />
      )}
    </div>
  );
}

function PreviewInner({ item }: { item: ComponentsV2InnerBlock }) {
  if (item.type === 'text_display') return <DiscordMarkdown text={item.content} />;
  if (item.type === 'separator') {
    return (
      <div className={item.spacing === 'large' ? 'py-2' : 'py-1'}>
        {item.divider && <hr className="border-white/10" />}
      </div>
    );
  }
  if (item.type === 'section') {
    return (
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1 flex-1">
          {item.texts.map((line, i) => (
            <DiscordMarkdown key={i} text={line} />
          ))}
        </div>
        {item.accessory?.kind === 'thumbnail' && (
          <img src={item.accessory.url} alt="" className="h-14 w-14 rounded-lg object-cover" />
        )}
        {item.accessory?.kind === 'button' && (
          <span className="rounded-md bg-[#5865F2] px-3 py-1.5 text-xs font-medium text-white shrink-0">
            {item.accessory.button.label || tx('Button')}
          </span>
        )}
      </div>
    );
  }
  if (item.type === 'media_gallery') {
    return (
      <div className="grid grid-cols-2 gap-2">
        {item.items.map((m, i) => (
          <img key={i} src={m.url} alt="" className="max-h-36 w-full rounded-lg object-cover" />
        ))}
      </div>
    );
  }
  if (item.type === 'button_row') {
    return (
      <div className="flex flex-wrap gap-2">
        {item.buttons.map((b, i) => (
          <span
            key={i}
            className={`rounded-md px-3 py-1.5 text-xs font-medium text-white ${
              b.kind === 'link'
                ? 'bg-[#4e5058]'
                : b.style === 'red'
                  ? 'bg-[#da373c]'
                  : b.style === 'green'
                    ? 'bg-[#248046]'
                    : 'bg-[#5865F2]'
            }`}
          >
            {b.label || tx('Button')}
          </span>
        ))}
      </div>
    );
  }
  return null;
}
