import { BUILT_IN_COMMANDS, PLUGINS_REGISTRY } from '@nightbot/shared';
import { CustomCommandModel } from '../../db/models/Automation.js';
import { loadEnv } from '../../config/env.js';
import { buildNightEmbed, type UnifiedCommandContext } from './helpers.js';

export async function executeInfoCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  const { commandName, args, guild, config } = ctx;
  const env = loadEnv();

  switch (commandName) {
    case 'ping': {
      const wsMs = Math.max(0, Math.round(guild.client.ws.ping));
      const inMs = args[0]?.toLowerCase() === 'ms';
      const val = inMs ? `${wsMs}ms` : `${(wsMs / 1000).toFixed(3)}s`;
      await ctx.reply(`Pong! Gateway latency is **${val}**.`);
      return true;
    }

    case 'uptime': {
      const upSec = Math.floor(process.uptime());
      const days = Math.floor(upSec / 86400);
      const hrs = Math.floor((upSec % 86400) / 3600);
      const mins = Math.floor((upSec % 3600) / 60);
      const secs = upSec % 60;
      await ctx.reply(`NightBot uptime: **${days}d ${hrs}h ${mins}m ${secs}s**`);
      return true;
    }

    case 'shard': {
      const shardId = guild.shardId ?? 0;
      const total = guild.client.shard?.count ?? 1;
      await ctx.reply(
        `Server **${guild.name}** is running on Shard **#${shardId}** of **${total}** (${Math.max(0, Math.round(guild.client.ws.ping))}ms).`
      );
      return true;
    }

    case 'status': {
      const guildsCount = guild.client.guilds.cache.size;
      const ping = Math.max(0, Math.round(guild.client.ws.ping));
      await ctx.reply({
        embed: buildNightEmbed(
          'NightBot System Status',
          `**Gateway:** Operational (${ping}ms)\n**Database:** Connected\n**Active Servers:** ${guildsCount}\n**Dashboard:** ${env.publicUrl}`
        ),
      });
      return true;
    }

    case 'info': {
      await ctx.reply({
        embed: buildNightEmbed(
          'NightBot — All-in-One Discord Platform',
          `**Prefix:** \`${config.core.prefix}\`\n**Servers:** ${guild.client.guilds.cache.size}\n**Dashboard:** ${env.publicUrl}/dashboard/${guild.id}\n**Documentation:** ${env.publicUrl}/docs`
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
      }).map((p) => `${config.enabledPlugins?.[p.id] ? '🟢' : '⚫'} **${p.defaultName}** — ${p.defaultDescription}`);
      await ctx.reply({
        embed: buildNightEmbed(`NightBot Plugins (${rows.length})`, rows.join('\n')),
      });
      return true;
    }

    case 'docs': {
      const q = args.join(' ').trim().toLowerCase();
      if (!q) {
        await ctx.reply(`Browse all NightBot guides & plugin docs: ${env.publicUrl}/docs`);
        return true;
      }
      const pluginMatch = PLUGINS_REGISTRY.find(
        (p) => p.slug.includes(q) || p.defaultName.toLowerCase().includes(q)
      );
      if (pluginMatch) {
        await ctx.reply(
          `**${pluginMatch.defaultName} Docs:** ${env.publicUrl}/docs#${pluginMatch.slug}`
        );
      } else {
        await ctx.reply(`Search NightBot Docs for \`${q}\`: ${env.publicUrl}/docs?q=${encodeURIComponent(q)}`);
      }
      return true;
    }

    case 'help': {
      const query = args[0]?.toLowerCase();
      if (query === 'custom') {
        const customs = await CustomCommandModel.find({ guildId: guild.id, enabled: true }).lean();
        const list =
          customs.length > 0
            ? customs.map((c) => `\`${config.core.prefix}${c.name}\` — ${c.description || 'Custom command'}`).join('\n')
            : 'No custom commands enabled in this server.';
        await ctx.reply({ embed: buildNightEmbed('Custom Commands', list) });
        return true;
      }

      if (query) {
        const cmd = BUILT_IN_COMMANDS.find(
          (c) => c.name === query || c.defaultAliases.includes(query)
        );
        if (cmd) {
          await ctx.reply({
            embed: buildNightEmbed(
              `Command: ${config.core.prefix}${cmd.name}`,
              `${cmd.description}\n\n**Usage:**\n${cmd.usages.map((u) => `\`${config.core.prefix}${u}\``).join('\n')}\n\n**Aliases:** ${cmd.defaultAliases.join(', ') || 'None'}\n**Docs:** ${env.publicUrl}/docs#commands`
            ),
          });
          return true;
        }
        const byCat = BUILT_IN_COMMANDS.filter((c) => c.category === query);
        if (byCat.length > 0) {
          await ctx.reply({
            embed: buildNightEmbed(
              `${query.toUpperCase()} Commands (${byCat.length})`,
              byCat.map((c) => `\`${c.name}\``).join(', ')
            ),
          });
          return true;
        }
      }

      const categories = ['information', 'moderation', 'admin', 'roblox', 'utility'] as const;
      const summary = categories
        .map((cat) => {
          const items = BUILT_IN_COMMANDS.filter((c) => c.category === cat).map((c) => `\`${c.name}\``);
          return `**${cat.charAt(0).toUpperCase() + cat.slice(1)} (${items.length})**\n${items.join(', ')}`;
        })
        .join('\n\n');
      await ctx.reply({
        embed: buildNightEmbed(
          `NightBot Commands (${BUILT_IN_COMMANDS.length})`,
          `${summary}\n\nUse \`${config.core.prefix}help <command>\` for detailed usage or visit ${env.publicUrl}/docs`
        ),
      });
      return true;
    }

    default:
      return false;
  }
}
