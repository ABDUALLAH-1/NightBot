/* eslint-disable @typescript-eslint/no-explicit-any -- loose stand-ins for Discord and database objects */
import { ButtonStyle, ChannelType, ComponentType, MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ created: [] as Array<Record<string, any>>, doc: null as any, cfg: null as any }));
vi.mock('../db/models/Community.js', () => ({
  SuggestionModel: {
    create: async (d: Record<string, unknown>) => void store.created.push(d),
    findOne: async () => store.doc,
  },
}));
vi.mock('../db/models/GuildConfig.js', () => ({ allocateSuggestionNumber: async () => 7 }));
vi.mock('../services/guildConfigCache.js', () => ({ getGuildConfig: async () => store.cfg }));

const { composeSuggestionText, handleSuggestionSubmission, relabelButtons, reviewSuggestion, suggestionPings } =
  await import('../bot/plugins/suggestions.js');

const AUTHOR = '222222222222222222';
const suggestions = (over: object = {}) => ({
  channelId: 'sug',
  managerRoles: ['managers'],
  notifyRoles: [],
  submissionStyle: 'slash',
  modalTitle: 'Idea',
  modalFields: [],
  newSuggestionMessage: {
    mode: 'embed',
    embed: { description: '{suggestion}', footerText: 'Status: {suggestion.status}' },
  },
  allowMemberVoting: true,
  upvoteButton: { label: 'Up', style: 'green' },
  downvoteButton: { label: 'Down', style: 'red' },
  actions: [],
  reviewButtons: [],
  exclusions: {
    ignoredChannels: [],
    ignoredRoles: [],
    ignoredUsers: [],
    excludedPhrases: [],
    showMatchedPhrases: true,
    filterAutomodBadWords: false,
  },
  ...over,
});

let sent: Array<Record<string, any>>;
let threads: Array<Record<string, any>>;
let replies: string[];

function channel(forum = false) {
  return {
    id: 'sug',
    type: forum ? ChannelType.GuildForum : ChannelType.GuildText,
    isTextBased: () => !forum,
    isDMBased: () => false,
    availableTags: [
      { id: 't1', name: 'Events' },
      { id: 't2', name: 'Roles' },
    ],
    send: async (p: Record<string, unknown>) => {
      sent.push(p);
      return { id: 'm1' };
    },
    threads: {
      create: async (p: Record<string, unknown>) => {
        threads.push(p);
        return { id: 'th1' };
      },
    },
  };
}
const guild = (forum = false) => ({
  id: '111111111111111111',
  name: 'T',
  memberCount: 1,
  ownerId: 'owner',
  channels: { fetch: async () => channel(forum) },
  client: { users: { fetch: async () => null } },
});

function submit(over: { sug?: object; automod?: object; text?: string; form?: object; forum?: boolean }) {
  return handleSuggestionSubmission({
    config: {
      enabledPlugins: { suggestions: true },
      suggestions: suggestions(over.sug),
      automod: over.automod ?? { filters: { badWords: { action: 'disabled', words: [] } } },
    },
    guild: guild(over.forum),
    member: { roles: { cache: new Map() }, displayAvatarURL: () => 'https://x.test/a.png' },
    rawArgs: over.text ?? 'Add a music night',
    suggestionForm: over.form,
    channelId: 'chat',
    authorId: AUTHOR,
    authorTag: 'sam',
    reply: async (p: string | { content: string }) => void replies.push(typeof p === 'string' ? p : p.content),
  } as never);
}

beforeEach(() => {
  store.created = [];
  sent = [];
  threads = [];
  replies = [];
});

describe('submitting a suggestion', () => {
  it('keeps the content of a Components V2 message and adds the vote buttons', async () => {
    const v2 = { mode: 'components_v2', componentsV2: [{ type: 'text_display', content: 'Idea: {suggestion}' }] };
    await submit({ sug: { newSuggestionMessage: v2 } });
    const json = JSON.stringify(sent[0]!.components);
    expect(json).toContain('Idea: Add a music night');
    expect(json).toContain('nb_sug_up:7');
    expect(sent[0]!.flags).toBe(MessageFlags.IsComponentsV2);
    expect(sent[0]!.content).toBeUndefined();
  });

  it('pings the notify roles and nobody else', async () => {
    await submit({ sug: { notifyRoles: ['r1'], notifyManagers: true } });
    expect(sent[0]!.content).toBe('<@&r1> <@&managers>');
    expect(sent[0]!.allowedMentions).toEqual({ parse: [], roles: ['r1', 'managers'] });
  });

  it('managers are only pinged when staff chose that', () => {
    expect(suggestionPings(suggestions() as never)).toEqual([]);
  });

  it('refuses words blocked by Automod when that is switched on', async () => {
    const automod = { filters: { badWords: { action: 'disabled', words: ['badword'], antiBypass: true } } };
    await submit({ automod, text: 'a b4dw0rd idea' });
    expect(sent).toHaveLength(1);
    await submit({
      automod,
      text: 'a b4dw0rd idea',
      sug: { exclusions: { ...suggestions().exclusions, filterAutomodBadWords: true } },
    });
    expect(sent).toHaveLength(1);
    expect(replies.at(-1)).toMatch(/not allowed|restricted/i);
  });

  it('tells excluded members instead of staying silent', async () => {
    await submit({ sug: { exclusions: { ...suggestions().exclusions, ignoredUsers: [AUTHOR] } } });
    expect(sent).toEqual([]);
    expect(replies[0]).toMatch(/can't/i);
  });

  it('posts in a forum and applies tags named like the chosen answers', async () => {
    const form = {
      answers: [
        { label: 'Topic', answer: 'events', choices: ['events'] },
        { label: 'Idea', answer: 'Music night', choices: [] },
      ],
      files: [],
    };
    await submit({ forum: true, form });
    expect(threads[0]!.appliedTags).toEqual(['t1']);
    expect(threads[0]!.name).toContain('Music night');
    expect(store.created[0]).toMatchObject({ threadId: 'th1', messageId: 'th1', submissionStyle: 'modal' });
  });

  it('attaches uploaded files', async () => {
    const files = [{ name: 'a.png', url: 'https://cdn.test/a.png' }];
    await submit({ form: { answers: [{ label: 'Idea', answer: 'x', choices: [] }], files } });
    expect(sent[0]!.files).toEqual([{ name: 'a.png', attachment: 'https://cdn.test/a.png' }]);
  });
});

describe('form answers as one text', () => {
  it('a single answer stands alone; several get their question as a heading', () => {
    expect(composeSuggestionText([{ label: 'Idea', answer: 'x', choices: [] }])).toBe('x');
    expect(
      composeSuggestionText([
        { label: 'Idea', answer: 'x', choices: [] },
        { label: 'Why', answer: '', choices: [] },
        { label: 'When', answer: 'now', choices: [] },
      ])
    ).toBe('**Idea**\nx\n\n**When**\nnow');
  });
});

describe('vote buttons', () => {
  it('only the vote labels change, wherever they are in the message', () => {
    const before = [
      { type: ComponentType.TextDisplay, content: 'Idea' },
      {
        type: ComponentType.ActionRow,
        components: [{ type: 2, style: ButtonStyle.Success, custom_id: 'nb_sug_up:7', label: 'Up (0)' }],
      },
    ];
    expect(relabelButtons(before, { 'nb_sug_up:7': 'Up (1)' })).toEqual([
      { type: ComponentType.TextDisplay, content: 'Idea' },
      {
        type: ComponentType.ActionRow,
        components: [{ type: 2, style: ButtonStyle.Success, custom_id: 'nb_sug_up:7', label: 'Up (1)' }],
      },
    ]);
  });
});

describe('reviewing a suggestion', () => {
  const action = (over: object) => ({
    id: 'ok',
    name: 'Approve',
    newStatus: 'Approved',
    askReason: false,
    messageMode: 'none',
    removeButtonsAfter: false,
    ...over,
  });
  let updates: Array<Record<string, any>>;
  let extra: Array<Record<string, any>>;

  async function review(act: object, reason = '', sug: object = {}) {
    updates = [];
    extra = [];
    store.doc = {
      suggestionNumber: 7,
      authorId: AUTHOR,
      authorTag: 'sam',
      text: 'Music night',
      status: 'Pending',
      upvoters: [],
      downvoters: [],
      formFields: [],
      save: async () => null,
    };
    store.cfg = { suggestions: suggestions({ actions: [action(act)], ...sug }) };
    const g = guild();
    g.channels.fetch = async () => ({
      ...channel(),
      send: async (p: Record<string, unknown>) => (extra.push(p), { id: 'x' }),
    });
    await reviewSuggestion(
      {
        guild: g,
        user: { id: 'boss', username: 'boss' },
        message: { reply: async (p: Record<string, unknown>) => void extra.push(p) },
        update: async (p: Record<string, unknown>) => void updates.push(p),
      } as never,
      store.doc,
      store.cfg,
      'ok',
      reason
    );
  }

  it('updates the status in the original message and keeps the buttons', async () => {
    await review({});
    expect(store.doc).toMatchObject({ status: 'Approved', reviewedBy: 'boss' });
    expect(updates[0]!.embeds[0].data.footer.text).toBe('Status: Approved');
    expect(JSON.stringify(updates[0]!.components)).toContain('nb_sug_up:7');
  });

  it('removes the buttons when asked to', async () => {
    await review({ removeButtonsAfter: true });
    expect(updates[0]!.components).toEqual([]);
  });

  it('can replace the original with its own message, with reviewer and reason', async () => {
    const message = { mode: 'text', content: '{suggestion.status} by {reviewer}: {reviewer.reason}' };
    await review({ messageMode: 'edit_original', message }, 'great');
    expect(updates[0]!.content).toBe('Approved by <@boss>: great');
    expect(store.doc.reviewReason).toBe('great');
  });

  it('can answer under the original or post in another channel', async () => {
    const message = { mode: 'text', content: 'Done' };
    await review({ messageMode: 'send_original', message });
    expect(extra).toMatchObject([{ content: 'Done' }]);
    await review({ messageMode: 'send_channel', targetChannelId: 'news', message });
    expect(extra).toMatchObject([{ content: 'Done' }]);
  });

  it('a Components V2 message keeps its content and shows the result', async () => {
    const v2 = { mode: 'components_v2', componentsV2: [{ type: 'text_display', content: 'Idea: {suggestion}' }] };
    await review({}, '', { newSuggestionMessage: v2 });
    expect(updates[0]!.content).toBeUndefined();
    const json = JSON.stringify(updates[0]!.components);
    expect(json).toContain('Idea: Music night');
    expect(json).toContain('Approved');
  });

  it('moves the card to the chosen board column', async () => {
    await review({ moveToColumnId: 'col2' });
    expect(store.doc.columnId).toBe('col2');
  });
});
