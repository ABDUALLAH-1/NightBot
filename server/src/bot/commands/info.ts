import { ARABIC_COMMAND_NAMES, BUILT_IN_COMMANDS, findArabicCommand, PLUGINS_REGISTRY } from '@nightbot/shared';
import { CustomCommandModel } from '../../db/models/Automation.js';
import { loadEnv } from '../../config/env.js';
import { buildNightEmbed, type UnifiedCommandContext } from './helpers.js';
import { languageOf, tr, trDuration, trListed, type BotText } from '../../i18n/index.js';

const CATEGORY_NAMES: Record<string, BotText> = {
  information: 'Information',
  moderation: 'Moderation',
  admin: 'Admin',
  roblox: 'Roblox',
  utility: 'Utility',
};

export async function executeInfoCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  const { commandName, args, guild, config } = ctx;
  const env = loadEnv();
  /** The Arabic names of a command, for servers that use Arabic. */
  const arabicNames = (name: string) => (languageOf(config) === 'ar' ? (ARABIC_COMMAND_NAMES[name] ?? []) : []);
  const shownName = (name: string) => {
    const [arabic] = arabicNames(name);
    return arabic ? `\`${name}\` (${arabic})` : `\`${name}\``;
  };

  switch (commandName) {
    case 'ping': {
      const wsMs = Math.max(0, Math.round(guild.client.ws.ping));
      const inMs = args[0]?.toLowerCase() === 'ms';
      const val = inMs ? `${wsMs}ms` : `${(wsMs / 1000).toFixed(3)}s`;
      await ctx.reply(tr(config, 'Pong! Gateway latency is **{val}**.', { val }));
      return true;
    }

    case 'uptime': {
      await ctx.reply(tr(config, 'NightBot uptime: **{time}**', { time: trDuration(config, process.uptime() * 1000) }));
      return true;
    }

    case 'shard': {
      const shardId = guild.shardId ?? 0;
      const total = guild.client.shard?.count ?? 1;
      await ctx.reply(
        tr(config, 'Server **{name}** is running on Shard **#{shardId}** of **{total}** ({value}ms).', {
          name: guild.name,
          shardId,
          total,
          value: Math.max(0, Math.round(guild.client.ws.ping)),
        })
      );
      return true;
    }

    case 'status': {
      const guildsCount = guild.client.guilds.cache.size;
      const ping = Math.max(0, Math.round(guild.client.ws.ping));
      await ctx.reply({
        embed: buildNightEmbed(
          tr(config, 'NightBot System Status'),
          tr(
            config,
            '**Gateway:** Operational ({ping}ms)\n**Database:** Connected\n**Active Servers:** {guildsCount}\n**Dashboard:** {publicUrl}',
            { ping, guildsCount, publicUrl: env.publicUrl }
          )
        ),
      });
      return true;
    }

    case 'info': {
      await ctx.reply({
        embed: buildNightEmbed(
          tr(config, 'NightBot — All-in-One Discord Platform'),
          tr(
            config,
            '**Prefix:** `{prefix}`\n**Servers:** {count}\n**Dashboard:** {publicUrl}/dashboard/{guild}\n**Documentation:** {publicUrl}/docs',
            {
              prefix: config.core.prefix,
              count: guild.client.guilds.cache.size,
              publicUrl: env.publicUrl,
              guild: guild.id,
            }
          )
        ),
      });
      return true;
    }

    case 'plugins': {
      const filter = args[0]?.toLowerCase();
      const rows = PLUGINS_REGISTRY.filter((p) => {
        const isOn = Boolean(config.enabledPlugins?.[p.id]);
        if (filter === 'enabled') return isOn;
        if (filter === 'disabled') return !isOn;
        return true;
      }).map(
        (p) =>
          `${config.enabledPlugins?.[p.id] ? '🟢' : '⚫'} **${trListed(config, p.defaultName)}** — ${trListed(config, p.defaultDescription)}`
      );
      await ctx.reply({
        embed: buildNightEmbed(tr(config, 'NightBot Plugins ({count})', { count: rows.length }), rows.join('\n')),
      });
      return true;
    }

    case 'docs': {
      const q = args.join(' ').trim().toLowerCase();
      if (!q) {
        await ctx.reply(
          tr(config, 'Browse all NightBot guides & plugin docs: {publicUrl}/docs', { publicUrl: env.publicUrl })
        );
        return true;
      }
      const pluginMatch = PLUGINS_REGISTRY.find((p) => p.slug.includes(q) || p.defaultName.toLowerCase().includes(q));
      if (pluginMatch) {
        await ctx.reply(
          tr(config, '**{defaultName} Docs:** {publicUrl}/docs#{slug}', {
            defaultName: trListed(config, pluginMatch.defaultName),
            publicUrl: env.publicUrl,
            slug: pluginMatch.slug,
          })
        );
      } else {
        await ctx.reply(
          tr(config, 'Search NightBot Docs for `{q}`: {publicUrl}/docs?q={value}', {
            q,
            publicUrl: env.publicUrl,
            value: encodeURIComponent(q),
          })
        );
      }
      return true;
    }

    case 'help': {
      const query = args[0]?.toLowerCase();
      if (query === 'custom') {
        const customs = await CustomCommandModel.find({ guildId: guild.id, enabled: true }).lean();
        const list =
          customs.length > 0
            ? customs
                .map((c) => `\`${config.core.prefix}${c.name}\` — ${c.description || tr(config, 'Custom command')}`)
                .join('\n')
            : tr(config, 'No custom commands enabled in this server.');
        await ctx.reply({ embed: buildNightEmbed(tr(config, 'Custom Commands'), list) });
        return true;
      }

      if (query) {
        const wanted = findArabicCommand(query) ?? query;
        const cmd = BUILT_IN_COMMANDS.find((c) => c.name === wanted || c.defaultAliases.includes(wanted));
        if (cmd) {
          await ctx.reply({
            embed: buildNightEmbed(
              tr(config, 'Command: {prefix}{name}', { prefix: config.core.prefix, name: cmd.name }),
              tr(
                config,
                '{description}\n\n**Usage:**\n{value}\n\n**Aliases:** {value2}\n**Docs:** {publicUrl}/docs#commands',
                {
                  description: trListed(config, cmd.description),
                  value: cmd.usages.map((u) => `\`${config.core.prefix}${u}\``).join('\n'),
                  value2: [...cmd.defaultAliases, ...arabicNames(cmd.name)].join(', ') || tr(config, 'None'),
                  publicUrl: env.publicUrl,
                }
              )
            ),
          });
          return true;
        }
        const byCat = BUILT_IN_COMMANDS.filter((c) => c.category === query);
        if (byCat.length > 0) {
          await ctx.reply({
            embed: buildNightEmbed(
              tr(config, 'Commands: {category} ({count})', {
                category: tr(config, CATEGORY_NAMES[query]!),
                count: byCat.length,
              }),
              byCat.map((c) => shownName(c.name)).join(', ')
            ),
          });
          return true;
        }
      }

      const categories = ['information', 'moderation', 'admin', 'roblox', 'utility'] as const;
      const summary = categories
        .map((cat) => {
          const items = BUILT_IN_COMMANDS.filter((c) => c.category === cat).map((c) => shownName(c.name));
          return `**${tr(config, CATEGORY_NAMES[cat]!)} (${items.length})**\n${items.join(', ')}`;
        })
        .join('\n\n');
      await ctx.reply({
        embed: buildNightEmbed(
          tr(config, 'NightBot Commands ({count})', { count: BUILT_IN_COMMANDS.length }),
          tr(config, '{summary}\n\nUse `{prefix}help <command>` for detailed usage or visit {publicUrl}/docs', {
            summary,
            prefix: config.core.prefix,
            publicUrl: env.publicUrl,
          })
        ),
      });
      return true;
    }

    default:
      return false;
  }
}
