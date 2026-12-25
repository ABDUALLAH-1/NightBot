import { BUILT_IN_COMMANDS, PLUGINS_REGISTRY } from '@nightbot/shared';
import { tx, txListed } from '../i18n/tx.js';

export interface DocArticle {
  slug: string;
  category: 'getting-started' | 'guides' | 'plugins' | 'reference';
  title: string;
  summary: string;
  sections: Array<{ heading: string; body: string; code?: string }>;
}

const guideDocs = (): DocArticle[] => [
  {
    slug: 'getting-started',
    category: 'getting-started',
    title: tx('Getting Started with NightBot'),
    summary: tx('Invite NightBot, configure role hierarchy, prefix, and explore unlocked all-in-one features.'),
    sections: [
      {
        heading: tx('Invite & Role Hierarchy'),
        body: tx(
          'Drag NightBot’s managed role above any moderation, muted, welcome, or reaction roles in Server Settings -> Roles so hierarchy actions succeed reliably.'
        ),
      },
      {
        heading: tx('No Paywalls'),
        body: tx(
          'Every plugin, custom bot profile option, unlimited forms, and Suggestions Kanban board are unlocked out of the box.'
        ),
      },
    ],
  },
  {
    slug: 'command-palette',
    category: 'guides',
    title: tx('Quick Search Command Palette (Ctrl+K)'),
    summary: tx('Jump across servers, plugins, dashboard actions, settings, and docs from anywhere.'),
    sections: [
      {
        heading: tx('Search Prefixes'),
        body: tx(
          'Open with Ctrl+K (or Cmd+K) and prefix your query: * for Servers, > for Theme/Language Actions, / for Plugins, # for Settings, or ? for Documentation.'
        ),
        code: '*community   >dark mode   /automod   #log channel   ?variables',
      },
    ],
  },
  {
    slug: 'building-embeds',
    category: 'guides',
    title: tx('Building Rich Embeds'),
    summary: tx('Design Discord Embeds with live dark/light preview, colors, 25 fields, and variable interpolation.'),
    sections: [
      {
        heading: tx('Limits & Validation'),
        body: tx(
          'Titles allow 256 chars, descriptions 4,096 chars, up to 25 fields, and 6,000 total characters per embed. Mentions stay safe when Allow Mentions is off.'
        ),
      },
    ],
  },
  {
    slug: 'building-components-v2',
    category: 'guides',
    title: tx('Building Components V2 Messages'),
    summary: tx(
      'Compose Containers, Sections with Thumbnail/Button accessories, Media Galleries, Separators, and Button Rows.'
    ),
    sections: [
      {
        heading: tx('Containers, Sections & Limits'),
        body: tx(
          'Components V2 messages support up to 40 total nested components and 4,000 Text Display characters. Accessory-less Sections automatically downgrade to clean Text Displays when sent.'
        ),
      },
    ],
  },
  {
    slug: 'commands',
    category: 'guides',
    title: tx('Built-in Commands ({count})', { count: BUILT_IN_COMMANDS.length }),
    summary: tx('Configure aliases, required/ignored roles & channels, bulk permissions, and disable toggles.'),
    sections: [
      {
        heading: tx('Categories & Essential Commands'),
        body: tx(
          'Commands are grouped into Information, Moderation, Admin, Roblox, and Utility, plus Fun commands and right-click menus. Help, Ping, and Diagnose are always on. Typed commands also have Arabic names.'
        ),
      },
    ],
  },
  {
    slug: 'dashboard-permissions',
    category: 'guides',
    title: tx('Dashboard Permissions & Role Safety'),
    summary: tx('Fine-grained View/Create/Edit/Delete RBAC per page with Manager Roles, Sync Links, and Owner Lock.'),
    sections: [
      {
        heading: tx('Protecting Privilege Escalation'),
        body: tx(
          'Enable Lock to Owner Only to restrict dashboard changes exclusively to the server owner. Role Safety prevents non-admins from granting Administrator/Manage Server roles.'
        ),
      },
    ],
  },
  {
    slug: 'variable-reference',
    category: 'reference',
    title: tx('Dynamic Variable Reference'),
    summary: tx('All dynamic placeholders across Custom Commands, Welcome, Forms, Suggestions, Roblox, and Events.'),
    sections: [
      {
        heading: tx('Core Variables'),
        body: tx(
          'Use {user}, {user.username}, {user.nick}, {server.name}, {server.membersSuffix}, {channel.mention}, {1}, {2+}, {splitArgsWithPipe}, {time:ts:F}, {randomnumber:1-10}, {pick:a,b}, {react:✅}, and {c!cmd}.'
        ),
        code: '{splitArgsWithPipe}Welcome {1.user.username} to {server.name} (#{server.membersSuffix})!',
      },
      {
        heading: tx('Events & Scoped Variables'),
        body: tx(
          'Inspect scheduled events via {events.map:[name] ([userCount])|, }, forms via {form.result}/{form.score}, suggestions via {suggestion.status}, and Roblox via {roblox.username}.'
        ),
      },
    ],
  },
];

const pluginDocs = (): DocArticle[] =>
  PLUGINS_REGISTRY.map((p) => ({
    slug: p.slug,
    category: 'plugins',
    title: txListed(p.defaultName),
    summary: txListed(p.defaultDescription),
    sections: [
      {
        heading: tx('Setting Up {plugin}', { plugin: txListed(p.defaultName) }),
        body: tx(
          'Turn it on and change it from the sidebar of your server dashboard, or press Ctrl+K and type /{slug}.',
          {
            slug: p.slug,
          }
        ),
      },
      ...(p.slug === 'automod'
        ? [
            {
              heading: tx('18 Anti-Bypass Filters'),
              body: tx(
                'Includes Anti-Spam, Multi-User Spam, Scam Patterns, Bad Words (zero-width/leetspeak normalization & poll scanning), Invite Links (backslash bypass detection), Subdomain-aware Links Allowlist/Blocklist, Ghost Mentions timeout protection, and Repeat Offender escalation.'
              ),
            },
          ]
        : []),
      ...(p.slug === 'suggestions'
        ? [
            {
              heading: tx('Kanban Board & Custom Review Actions'),
              body: tx(
                'Drag & drop suggestions between custom columns on the Suggestions Kanban board, link auto-move review actions, configure Slash or 5-field Modal submissions, and enforce phrase exclusions.'
              ),
            },
          ]
        : []),
    ],
  }));

/** Every article in the person's language. Call it again when the language changes. */
export const docArticles = (): DocArticle[] => [...guideDocs(), ...pluginDocs()];
