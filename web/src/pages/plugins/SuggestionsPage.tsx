import React, { useEffect, useState } from 'react';
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { Button, Card, Chip, Input, Label, Switch, Tabs, toast } from '@heroui/react';
import { GripVertical, Plus, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import type { SuggestionsConfig } from '@nightbot/shared';
import { AppShell } from '../../components/layout/AppShell.js';
import { UnsavedChangesBar } from '../../components/layout/UnsavedChangesBar.js';
import { MultiChannelPicker, SingleChannelPicker } from '../../components/common/ChannelPicker.js';
import { PluginHeader } from '../../components/common/PluginHeader.js';
import { MultiRolePicker } from '../../components/common/RolePicker.js';
import { TagInput } from '../../components/common/TagInput.js';
import { UnifiedMessageEditor } from '../../components/builders/MessageEditorModal.js';
import { apiFetch } from '../../lib/api.js';
import { useSectionConfig } from './useSectionConfig.js';
import { useTranslation } from 'react-i18next';

interface ColumnDoc {
  _id: string;
  name: string;
  order: number;
}

interface SuggestionDoc {
  _id: string;
  suggestionNumber: number;
  authorTag: string;
  text: string;
  status: string;
  columnId: string | null;
  upvoters: string[];
  downvoters: string[];
}

function SuggestionCard({
  item,
  columns,
  onMove,
}: {
  item: SuggestionDoc;
  columns: ColumnDoc[];
  onMove: (id: string, colId: string, statusName: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform } = useDraggable({ id: item._id });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;

  return (
    <div ref={setNodeRef} style={style} className="rounded-xl border border-border bg-surface p-3 shadow-sm space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-mono text-accent">
          <button
            type="button"
            aria-label="Drag card"
            {...listeners}
            {...attributes}
            className="cursor-grab text-muted hover:text-foreground"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
          <span>#{item.suggestionNumber}</span>
        </div>
        <Chip size="sm" variant="soft" color="accent">
          <Chip.Label>{item.status}</Chip.Label>
        </Chip>
      </div>

      <p className="text-sm text-foreground leading-snug">{item.text}</p>

      <div className="flex items-center justify-between pt-1 text-xs text-muted">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1 text-emerald-400">
            <ThumbsUp className="h-3 w-3" /> {item.upvoters?.length ?? 0}
          </span>
          <span className="inline-flex items-center gap-1 text-red-400">
            <ThumbsDown className="h-3 w-3" /> {item.downvoters?.length ?? 0}
          </span>
        </div>
        <select
          aria-label="Move column"
          value={item.columnId ?? ''}
          onChange={(e) => {
            const col = columns.find((c) => c._id === e.target.value);
            if (col) onMove(item._id, col._id, col.name);
          }}
          className="rounded-md border border-border bg-surface-secondary px-1.5 py-0.5 text-[11px]"
        >
          {columns.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function KanbanColumn({
  col,
  columns,
  items,
  search,
  onSearchChange,
  onDeleteColumn,
  onMove,
}: {
  col: ColumnDoc;
  columns: ColumnDoc[];
  items: SuggestionDoc[];
  search: string;
  onSearchChange: (v: string) => void;
  onDeleteColumn: (id: string) => void;
  onMove: (id: string, colId: string, statusName: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: col._id });
  const visible = items.filter(
    (s) =>
      !search.trim() ||
      s.text.toLowerCase().includes(search.toLowerCase()) ||
      String(s.suggestionNumber).includes(search)
  );

  return (
    <div
      ref={setNodeRef}
      className={`flex w-72 shrink-0 flex-col rounded-2xl border bg-surface-secondary/50 p-3 space-y-3 ${
        isOver ? 'border-accent bg-accent/10' : 'border-border'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-sm truncate">
          {col.name} <span className="text-muted font-normal">({visible.length})</span>
        </span>
        {columns.length > 1 && (
          <Button size="sm" variant="ghost" isIconOnly onPress={() => onDeleteColumn(col._id)}>
            <Trash2 className="h-3.5 w-3.5 text-red-400" />
          </Button>
        )}
      </div>

      <Input
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder="Filter cards..."
        className="text-xs"
      />

      <div className="space-y-2.5 min-h-[12rem] max-h-[30rem] overflow-y-auto">
        {visible.map((item) => (
          <SuggestionCard key={item._id} item={item} columns={columns} onMove={onMove} />
        ))}
      </div>
    </div>
  );
}

export function SuggestionsPage() {
  const { guildId, data, setData, loading, saving, dirty, save, reset } =
    useSectionConfig<SuggestionsConfig>('suggestions');
  const { t } = useTranslation();

  const [columns, setColumns] = useState<ColumnDoc[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionDoc[]>([]);
  const [colSearch, setColSearch] = useState<Record<string, string>>({});
  const [newColName, setNewColName] = useState('');

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const loadBoard = async () => {
    if (!guildId) return;
    const res = await apiFetch<{ columns: ColumnDoc[]; suggestions: SuggestionDoc[] }>(
      `/api/v1/guilds/${guildId}/suggestions/board`
    );
    setColumns(res.columns);
    setSuggestions(res.suggestions);
  };

  useEffect(() => {
    void loadBoard();
  }, [guildId]);

  const moveSuggestion = async (id: string, columnId: string, status: string) => {
    if (!guildId) return;
    setSuggestions((prev) => prev.map((s) => (s._id === id ? { ...s, columnId, status } : s)));
    await apiFetch(`/api/v1/guilds/${guildId}/suggestions/${id}/move`, {
      method: 'PATCH',
      body: JSON.stringify({ columnId, status }),
    });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;
    const col = columns.find((c) => c._id === String(over.id));
    if (col) {
      void moveSuggestion(String(active.id), col._id, col.name);
    }
  };

  const addColumn = async () => {
    if (!guildId || !newColName.trim()) return;
    await apiFetch(`/api/v1/guilds/${guildId}/suggestions/columns`, {
      method: 'POST',
      body: JSON.stringify({ name: newColName.trim() }),
    });
    setNewColName('');
    toast.success('Added Kanban column');
    await loadBoard();
  };

  return (
    <AppShell showSidebar>
      <PluginHeader pluginId="suggestions" />

      <Tabs defaultSelectedKey="board" className="space-y-4 pb-20">
        <Tabs.ListContainer>
          <Tabs.List>
            <Tabs.Tab id="board">
              {t('suggestions.boardTitle')}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="config">
              Plugin Configuration
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>

        <Tabs.Panel id="board" className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="max-w-xs"
              placeholder="New column name..."
              value={newColName}
              onChange={(e) => setNewColName(e.target.value)}
            />
            <Button size="sm" variant="primary" onPress={() => void addColumn()}>
              <Plus className="h-3.5 w-3.5 me-1" /> {t('suggestions.addColumn')}
            </Button>
          </div>

          <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
            <div className="flex gap-4 overflow-x-auto pb-4">
              {columns.map((col, idx) => {
                const colItems = suggestions.filter((s) => s.columnId === col._id || (!s.columnId && idx === 0));
                return (
                  <KanbanColumn
                    key={col._id}
                    col={col}
                    columns={columns}
                    items={colItems}
                    search={colSearch[col._id] ?? ''}
                    onSearchChange={(v) => setColSearch({ ...colSearch, [col._id]: v })}
                    onDeleteColumn={async (colId) => {
                      if (!guildId) return;
                      await apiFetch(`/api/v1/guilds/${guildId}/suggestions/columns/${colId}`, { method: 'DELETE' });
                      await loadBoard();
                    }}
                    onMove={moveSuggestion}
                  />
                );
              })}
            </div>
          </DndContext>
        </Tabs.Panel>

        <Tabs.Panel id="config" className="space-y-6">
          {loading || !data ? (
            <p className="py-10 text-center text-sm text-muted">Loading Suggestions config...</p>
          ) : (
            <>
              <Card className="nb-glow-card">
                <Card.Content className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label>Suggestions Channel</Label>
                    <SingleChannelPicker
                      value={data.channelId}
                      onChange={(channelId) => setData({ ...data, channelId })}
                    />
                  </div>
                  <div>
                    <Label>Manager Roles</Label>
                    <MultiRolePicker
                      values={data.managerRoles}
                      onChange={(managerRoles) => setData({ ...data, managerRoles })}
                    />
                  </div>
                  <div>
                    <Label>Submission Style</Label>
                    <select
                      value={data.submissionStyle}
                      onChange={(e) => setData({ ...data, submissionStyle: e.target.value as 'slash' | 'modal' })}
                      className="w-full rounded-xl border border-field-border bg-field-background px-3 py-2 text-sm"
                    >
                      <option value="slash">Direct Command / Text</option>
                      <option value="modal">Interactive Modal (up to 5 fields)</option>
                    </select>
                  </div>
                  <div className="flex items-end pb-1">
                    <Switch
                      isSelected={data.allowMemberVoting}
                      onChange={(allowMemberVoting) => setData({ ...data, allowMemberVoting })}
                    >
                      <Switch.Content>
                        <Switch.Control>
                          <Switch.Thumb />
                        </Switch.Control>
                        Allow Upvote / Downvote Buttons
                      </Switch.Content>
                    </Switch>
                  </div>

                  <div>
                    <Label>Ignored Channels</Label>
                    <MultiChannelPicker
                      values={data.exclusions.ignoredChannels}
                      onChange={(ignoredChannels) =>
                        setData({ ...data, exclusions: { ...data.exclusions, ignoredChannels } })
                      }
                    />
                  </div>
                  <div>
                    <Label>Excluded Phrases</Label>
                    <TagInput
                      values={data.exclusions.excludedPhrases}
                      onChange={(excludedPhrases) =>
                        setData({ ...data, exclusions: { ...data.exclusions, excludedPhrases } })
                      }
                    />
                  </div>
                </Card.Content>
              </Card>

              <UnifiedMessageEditor
                value={data.newSuggestionMessage}
                onChange={(newSuggestionMessage) => setData({ ...data, newSuggestionMessage })}
              />
            </>
          )}
        </Tabs.Panel>
      </Tabs>
      <UnsavedChangesBar dirty={dirty} saving={saving} onSave={save} onDiscard={reset} />
    </AppShell>
  );
}
