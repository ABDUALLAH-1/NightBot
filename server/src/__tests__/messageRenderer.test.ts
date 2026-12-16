import { describe, it, expect } from 'vitest';
import { MessageFlags } from 'discord.js';
import { renderMessagePayload } from '../services/messageRenderer.js';
import type { VariableContext } from '../services/variableEngine.js';

const minimalCtx: VariableContext = {
  scope: 'message_builder',
  guild: {
    id: '1',
    name: 'NightServer',
    iconURL: null,
    bannerURL: null,
    splashURL: null,
    prefix: 'n!',
    shardId: 0,
    memberCount: 5,
    description: null,
    defaultNotifications: 'All Messages',
    ownerUsername: 'owner',
    ownerId: '1',
    premiumSubscriptionCount: 0,
    premiumTier: 0,
    maxEmojis: 50,
    joinedAtMs: 1700000000000,
    createdAtMs: 1600000000000,
    scheduledEvents: [],
  },
};

describe('renderMessagePayload', () => {
  it('renders plain content and embed with disabled mentions when allowMentions=false', async () => {
    const result = await renderMessagePayload(
      {
        mode: 'embed',
        content: 'Hello @everyone in {server.name}',
        allowMentions: false,
        embed: {
          title: 'Welcome to {server.name}',
          description: 'Rules below',
          color: '#3b82f6',
          fields: [{ name: 'Rule 1', value: 'Be kind', inline: true }],
          timestamp: true,
        },
      },
      minimalCtx
    );

    expect(result.content).toBe('Hello @everyone in NightServer');
    expect(result.allowedMentions).toEqual({ parse: [] });
    expect(result.embeds).toHaveLength(1);
  });

  it('serializes Components V2 payload with IsComponentsV2 flag and downgrades accessory-less Section to TextDisplays', async () => {
    const result = await renderMessagePayload(
      {
        mode: 'components_v2',
        allowMentions: false,
        componentsV2: [
          {
            type: 'container',
            accentColor: '#006fee',
            spoiler: true,
            items: [
              { type: 'text_display', content: '## Header for {server.name}' },
              {
                type: 'section',
                texts: ['Line 1', 'Line 2'],
                accessory: undefined,
              },
              {
                type: 'separator',
                divider: true,
                spacing: 'large',
              },
            ],
          },
        ],
      },
      minimalCtx
    );

    expect((result.flags ?? 0) & MessageFlags.IsComponentsV2).toBeTruthy();
    expect(result.content).toBeUndefined();
    expect(result.embeds).toBeUndefined();
    expect(result.components).toHaveLength(1);
  });
});
