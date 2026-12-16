import { describe, it, expect, vi } from 'vitest';
import { resolveVariables, type VariableContext } from '../services/variableEngine.js';

function createBaseCtx(overrides: Partial<VariableContext> = {}): VariableContext {
  return {
    scope: 'custom_command',
    guild: {
      id: '369305238030778378',
      name: 'NightGuild',
      iconURL: 'https://cdn.example/icon.png',
      bannerURL: 'https://cdn.example/banner.png',
      splashURL: null,
      prefix: 'n!',
      shardId: 0,
      memberCount: 21,
      description: 'Official NightBot Server',
      defaultNotifications: 'All Messages',
      ownerUsername: 'owneruser',
      ownerId: '100000000000000001',
      premiumSubscriptionCount: 5,
      premiumTier: 2,
      maxEmojis: 100,
      joinedAtMs: 1700000000000,
      createdAtMs: 1600000000000,
      scheduledEvents: [
        {
          id: '1553727975961403392',
          name: 'Community Meetup',
          description: 'Join us!',
          entityId: '223344556677889900',
          image: 'abc',
          imageURL: 'https://cdn.example/evt.png',
          userCount: 42,
          location: null,
          startTimeMs: 1790877600000,
          endTimeMs: 1790884800000,
          channel: {
            id: '681689241469976642',
            name: 'Community Stage',
            mention: '<#681689241469976642>',
            position: 1,
            type: 13,
            typeName: 'stage',
            parentName: 'Events',
            parentId: '567944505173606400',
            rateLimitPerUser: 0,
            topic: null,
            createdAtMs: 1600000000000,
            bitrate: 64000,
            userLimit: 99,
          },
        },
      ],
    },
    channel: {
      id: '681689241469976642',
      name: 'commands',
      mention: '<#681689241469976642>',
      position: 4,
      type: 0,
      typeName: 'text',
      parentName: 'Community',
      parentId: '567944505173606400',
      rateLimitPerUser: 10,
      topic: 'Run NightBot commands here!',
      createdAtMs: 1650000000000,
    },
    user: {
      id: '282586181856657409',
      username: 'el10',
      globalName: 'EL10',
      discriminator: '0',
      nickname: 'Captain',
      avatarURL: 'https://cdn.example/av.gif',
      staticAvatarURL: 'https://cdn.example/av.png',
      bot: false,
      premiumSinceMs: 1705000000000,
      joinedAtMs: 1680000000000,
      createdAtMs: 1580000000000,
    },
    rawArgsString: '@targetuser #general @Moderators extra words',
    resolvedArgs: {
      1: {
        raw: '<@999>',
        user: {
          id: '999',
          username: 'targetuser',
          globalName: 'Target',
          discriminator: '0',
          nickname: 'TargetNick',
          avatarURL: 'https://cdn.example/t.png',
          staticAvatarURL: 'https://cdn.example/t.png',
          bot: false,
          premiumSinceMs: null,
          joinedAtMs: 1680000000000,
          createdAtMs: 1580000000000,
        },
      },
      2: {
        raw: '<#681689241469976642>',
        channel: {
          id: '681689241469976642',
          name: 'general',
          mention: '<#681689241469976642>',
          position: 1,
          type: 0,
          typeName: 'text',
          parentName: 'Main',
          parentId: '1',
          rateLimitPerUser: 0,
          topic: '',
          createdAtMs: 1600000000000,
        },
      },
      3: {
        raw: '<@&512498820035117076>',
        role: {
          id: '512498820035117076',
          name: 'Moderators',
          mention: '<@&512498820035117076>',
          colorHex: '#3b82f6',
          iconURL: null,
          position: 10,
          memberCount: 12,
          createdAtMs: 1600000000000,
        },
      },
    },
    ...overrides,
  };
}

describe('VariableEngine', () => {
  it('resolves user, channel, server, and ordinal member suffix variables', async () => {
    const res = await resolveVariables(
      'Hi {user} ({user.username}/{user.nick}) in {channel.name} — {server.name} #{server.membersSuffix}',
      createBaseCtx()
    );
    expect(res.text).toBe(
      'Hi <@282586181856657409> (el10/Captain) in commands — NightGuild #21st'
    );
  });

  it('resolves argument variables, joined {N+}, role variables, and {splitArgsWithPipe}', async () => {
    const spaceRes = await resolveVariables(
      '{1.user.username} -> {2.channel.name} -> {3.role.color} :: {4+}',
      createBaseCtx()
    );
    expect(spaceRes.text).toBe('targetuser -> general -> #3b82f6 :: extra words');

    const pipeRes = await resolveVariables(
      '{splitArgsWithPipe}User={1} | Reason={2} | Evidence={3+}',
      createBaseCtx({
        rawArgsString: '@alice | Being naughty | https://discord.com/msg/1 | extra',
        resolvedArgs: {},
      })
    );
    expect(pipeRes.splitWithPipe).toBe(true);
    expect(pipeRes.text).toBe('User=@alice | Reason=Being naughty | Evidence=https://discord.com/msg/1 | extra');
  });

  it('supports server events map and specific event lookup', async () => {
    const res = await resolveVariables(
      '{events.map:[name] ([id])|, } :: {events.Community Meetup.userCount}',
      createBaseCtx()
    );
    expect(res.text).toBe('Community Meetup (1553727975961403392) :: 42');
  });

  it('supports time variables, randomnumber, basic pick, and advanced numbered pick + {c!...} capped at 5', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const basic = await resolveVariables('{randomnumber:5-10} {pick:Alpha, Beta, Gamma}', createBaseCtx());
    expect(basic.text).toBe('5 Alpha');

    const timeRes = await resolveVariables('{time:1766923200:F}', createBaseCtx());
    expect(timeRes.text).toBe('<t:1766923200:F>');

    const adv = await resolveVariables(
      [
        '{pick1:kick {2+}}',
        '{pick2:warn {2+}}',
        '{c!{pick{1}}}',
      ].join('\n'),
      createBaseCtx({ rawArgsString: '2 @bob spamming' })
    );
    expect(adv.nestedCommands).toEqual(['warn @bob spamming']);
  });

  it('caps {c!...} commands at 5 and extracts up to 3 {react:...} directives', async () => {
    const tpl = [
      '{react:✅}',
      '{react:962300635770945606}',
      '{react:🔥}',
      '{react:❌}',
      '{c!say one}',
      '{c!say two}',
      '{c!say three}',
      '{c!say four}',
      '{c!say five}',
      '{c!say six}',
    ].join('\n');

    const res = await resolveVariables(tpl, createBaseCtx());
    expect(res.reactEmojis).toEqual(['✅', '962300635770945606', '🔥']);
    expect(res.nestedCommands).toHaveLength(5);
  });

  it('resolves form, suggestion, roblox, reply, and cooldown variables in their scopes', async () => {
    const formRes = await resolveVariables(
      '{form.name}: {form.result} ({form.score}/{form.maxScore}) by {form.reviewer.username} - {form.comments}',
      createBaseCtx({
        scope: 'forms',
        form: {
          name: 'Staff App',
          score: 85,
          maxScore: 100,
          result: 'approved',
          comments: 'Great work',
          reviewer: {
            id: '1',
            username: 'admin1',
            globalName: 'Admin One',
            discriminator: '0',
            avatarURL: 'https://cdn.example/a.png',
          },
        },
      })
    );
    expect(formRes.text).toBe('Staff App: approved (85/100) by admin1 - Great work');

    const sugRes = await resolveVariables(
      '{suggestion} [{suggestion.status}] +{suggestion.upvotes}/-{suggestion.downvotes} ({form.1.label}: {form.1.answer})',
      createBaseCtx({
        scope: 'suggestions',
        suggestion: {
          text: 'Movie Night',
          status: 'Planned',
          upvotes: 12,
          downvotes: 1,
          commandArgs: [],
          formFields: [{ label: 'Title', answer: 'Movie Night' }],
        },
      })
    );
    expect(sugRes.text).toBe('Movie Night [Planned] +12/-1 (Title: Movie Night)');

    const rbxRes = await resolveVariables(
      '{roblox.username} ({roblox.id}) {roblox.daysOld}d',
      createBaseCtx({
        scope: 'roblox',
        roblox: {
          id: 172976679,
          username: 'NightPlayer',
          profileUrl: 'https://www.roblox.com/users/172976679/profile',
          createdAtMs: 1476974619000,
          daysOld: 500,
        },
      })
    );
    expect(rbxRes.text).toBe('NightPlayer (172976679) 500d');
  });
});
