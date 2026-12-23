import { BUILT_IN_COMMANDS, PLUGINS_REGISTRY } from '@nightbot/shared';

export interface DocArticle {
  slug: string;
  category: 'getting-started' | 'guides' | 'plugins' | 'reference';
  title: string;
  summary: string;
  sections: Array<{ heading: string; body: string; code?: string }>;
}

const GUIDE_DOCS: DocArticle[] = [
  {
    slug: 'getting-started',
    category: 'getting-started',
    title: 'Getting Started with NightBot',
    summary: 'Invite NightBot, configure role hierarchy, prefix, and explore unlocked all-in-one features.',
    sections: [
      {
        heading: 'Invite & Role Hierarchy',
        body: 'Drag NightBot’s managed role above any moderation, muted, welcome, or reaction roles in Server Settings -> Roles so hierarchy actions succeed reliably.',
      },
      {
        heading: 'No Paywalls',
        body: 'Every plugin, custom bot profile option, unlimited forms, and Suggestions Kanban board are unlocked out of the box.',
      },
    ],
  },
  {
    slug: 'command-palette',
    category: 'guides',
    title: 'Quick Search Command Palette (Ctrl+K)',
    summary: 'Jump across servers, plugins, dashboard actions, settings, and docs from anywhere.',
    sections: [
      {
        heading: 'Search Prefixes',
        body: 'Open with Ctrl+K (or Cmd+K) and prefix your query: * for Servers, > for Theme/Language Actions, / for Plugins, # for Settings, or ? for Documentation.',
        code: '*community   >dark mode   /automod   #log channel   ?variables',
      },
    ],
  },
  {
    slug: 'building-embeds',
    category: 'guides',
    title: 'Building Rich Embeds',
    summary: 'Design Discord Embeds with live dark/light preview, colors, 25 fields, and variable interpolation.',
    sections: [
      {
        heading: 'Limits & Validation',
        body: 'Titles allow 256 chars, descriptions 4,096 chars, up to 25 fields, and 6,000 total characters per embed. Mentions stay safe when Allow Mentions is off.',
      },
    ],
  },
  {
    slug: 'building-components-v2',
    category: 'guides',
    title: 'Building Components V2 Messages',
    summary:
      'Compose Containers, Sections with Thumbnail/Button accessories, Media Galleries, Separators, and Button Rows.',
    sections: [
      {
        heading: 'Containers, Sections & Limits',
        body: 'Components V2 messages support up to 40 total nested components and 4,000 Text Display characters. Accessory-less Sections automatically downgrade to clean Text Displays when sent.',
      },
    ],
  },
  {
    slug: 'commands',
    category: 'guides',
    title: `Built-in Commands (${BUILT_IN_COMMANDS.length}+)`,
    summary: 'Configure aliases, required/ignored roles & channels, bulk permissions, and disable toggles.',
    sections: [
      {
        heading: 'Categories & Essential Commands',
        body: 'Commands span Information (8), Moderation (25), Admin (14), Roblox (3), and Utility (11), plus Fun & Context Menus. Help, Ping, and Diagnose remain always enabled.',
      },
    ],
  },
  {
    slug: 'dashboard-permissions',
    category: 'guides',
    title: 'Dashboard Permissions & Role Safety',
    summary: 'Fine-grained View/Create/Edit/Delete RBAC per page with Manager Roles, Sync Links, and Owner Lock.',
    sections: [
      {
        heading: 'Protecting Privilege Escalation',
        body: 'Enable Lock to Owner Only to restrict dashboard changes exclusively to the server owner. Role Safety prevents non-admins from granting Administrator/Manage Server roles.',
      },
    ],
  },
  {
    slug: 'variable-reference',
    category: 'reference',
    title: 'Dynamic Variable Reference',
    summary: 'All dynamic placeholders across Custom Commands, Welcome, Forms, Suggestions, Roblox, and Events.',
    sections: [
      {
        heading: 'Core Variables',
        body: 'Use {user}, {user.username}, {user.nick}, {server.name}, {server.membersSuffix}, {channel.mention}, {1}, {2+}, {splitArgsWithPipe}, {time:ts:F}, {randomnumber:1-10}, {pick:a,b}, {react:✅}, and {c!cmd}.',
        code: '{splitArgsWithPipe}Welcome {1.user.username} to {server.name} (#{server.membersSuffix})!',
      },
      {
        heading: 'Events & Scoped Variables',
        body: 'Inspect scheduled events via {events.map:[name] ([userCount])|, }, forms via {form.result}/{form.score}, suggestions via {suggestion.status}, and Roblox via {roblox.username}.',
      },
    ],
  },
];

const PLUGIN_DOCS: DocArticle[] = PLUGINS_REGISTRY.map((p) => ({
  slug: p.slug,
  category: 'plugins',
  title: p.defaultName,
  summary: p.defaultDescription,
  sections: [
    {
      heading: `Configuring ${p.defaultName}`,
      body: `${p.defaultDescription} Enable or customize this plugin directly from your server dashboard sidebar or use /${p.slug} in Ctrl+K Quick Search.`,
    },
    ...(p.slug === 'automod'
      ? [
          {
            heading: '18 Anti-Bypass Filters',
            body: 'Includes Anti-Spam, Multi-User Spam, Scam Patterns, Bad Words (zero-width/leetspeak normalization & poll scanning), Invite Links (backslash bypass detection), Subdomain-aware Links Allowlist/Blocklist, Ghost Mentions timeout protection, and Repeat Offender escalation.',
          },
        ]
      : []),
    ...(p.slug === 'suggestions'
      ? [
          {
            heading: 'Kanban Board & Custom Review Actions',
            body: 'Drag & drop suggestions between custom columns on the Suggestions Kanban board, link auto-move review actions, configure Slash or 5-field Modal submissions, and enforce phrase exclusions.',
          },
        ]
      : []),
  ],
}));

export const NIGHTBOT_DOCS: readonly DocArticle[] = [...GUIDE_DOCS, ...PLUGIN_DOCS];
