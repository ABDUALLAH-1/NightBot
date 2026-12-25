import { Events } from 'discord.js';
import { createApiServer } from './api/server.js';
import { createDiscordClient, syncApplicationCommands } from './bot/client.js';
import { wireBotEvents } from './bot/wireEvents.js';
import { describeEnvProblems, loadEnv } from './config/env.js';
import { connectNightbotDb, disconnectNightbotDb } from './db/connection.js';
import { taskScheduler } from './scheduler/taskScheduler.js';
import { getGuildConfig } from './services/guildConfigCache.js';
import { reconcileDepartedGuilds } from './services/guildDataService.js';
import { recoverNightNews } from './services/nightNews.js';
import { nightNewsQueue } from './services/nightNewsQueue.js';
import { flushXp } from './services/levelStore.js';
import { flushCoins } from './services/wallet.js';
import { reconcileTickets } from './services/ticketService.js';
import { encryptStoredSessionTokens } from './services/tokenCrypto.js';

// A single failed promise (Discord 50013, a DB blip) must never take the whole bot down.
process.on('unhandledRejection', (reason) => {
  console.error('[NightBot] Unhandled promise rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[NightBot] Uncaught exception:', err);
});

async function bootstrap() {
  const env = loadEnv();
  console.log(`[NightBot] Booting in ${env.nodeEnv} mode (port=${env.port}, db=${env.mongodbDbName})`);
  for (const problem of describeEnvProblems(env)) {
    console.warn(`[NightBot] Config: ${problem}`);
  }

  if (env.mongodbUri) {
    await connectNightbotDb(env.mongodbUri, env.mongodbDbName, env.mongodbDnsServers);
    console.log(`[NightBot] Connected cleanly to MongoDB database "${env.mongodbDbName}"`);
    try {
      const upgraded = await encryptStoredSessionTokens();
      if (upgraded > 0) console.log(`[NightBot] Encrypted stored Discord tokens for ${upgraded} session(s)`);
    } catch (err) {
      console.error('[NightBot] Could not encrypt stored Discord tokens:', err);
    }
  } else {
    console.warn('[NightBot] MONGODB_URI not configured; running without persistent database');
  }

  const client = createDiscordClient();
  client.on(Events.Error, (err) => console.error('[NightBot] Discord client error:', err));
  client.on(Events.ShardError, (err, shardId) => console.error(`[NightBot] Shard ${shardId} error:`, err));
  client.on(Events.Warn, (msg) => console.warn('[NightBot] Discord warning:', msg));
  wireBotEvents(client);

  const api = await createApiServer(client);
  await api.listen({ port: env.port, host: env.host });
  console.log(`[NightBot] Web & API server listening on http://${env.host}:${env.port}`);

  if (env.discordToken) {
    client.once(Events.ClientReady, async () => {
      console.log(`[NightBot] Discord bot online as ${client.user?.tag} (${client.guilds.cache.size} guilds)`);
      if (env.discordClientId) {
        try {
          const count = await syncApplicationCommands(env.discordToken, env.discordClientId);
          console.log(`[NightBot] Registered ${count} slash & context commands globally`);
        } catch (err) {
          console.error('[NightBot] Command registration failed:', err);
        }
      }
      if (env.mongodbUri) {
        await reconcileDepartedGuilds([...client.guilds.cache.keys()], client.user!.id).catch((err) =>
          console.error('[NightBot] Could not check for servers that removed the bot:', err)
        );
        await reconcileTickets(client, getGuildConfig).catch((err) =>
          console.error('[NightBot] Could not check open tickets:', err)
        );
        await recoverNightNews(client).catch((err) =>
          console.error('[NightBot] Could not check unfinished NightNews:', err)
        );
        nightNewsQueue.start(client);
      }
      taskScheduler.start(client);
    });
    await client.login(env.discordToken);
  } else {
    console.warn('[NightBot] DISCORD_TOKEN not set; web dashboard started in standby mode');
  }

  const shutdown = async () => {
    taskScheduler.stop();
    await nightNewsQueue.stop();
    await flushCoins().catch((err) => console.error('[NightBot] Could not save the latest Coins:', err));
    await flushXp().catch((err) => console.error('[NightBot] Could not save the latest XP:', err));
    await api.close().catch(() => null);
    await client.destroy();
    await disconnectNightbotDb().catch(() => null);
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

bootstrap().catch((err) => {
  console.error('[NightBot] Fatal startup error:', err);
  process.exit(1);
});
