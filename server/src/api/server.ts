import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyError } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import type { Client } from 'discord.js';
import { loadEnv } from '../config/env.js';
import { createRateLimiter } from './rateLimit.js';
import { registerAppealRoutes } from './routes/appeals.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerEventRoutes } from './routes/events.js';
import { registerNightNewsRoutes } from './routes/nightNews.js';
import { registerFormRoutes } from './routes/forms.js';
import { registerGuildRoutes } from './routes/guilds.js';
import { registerLevelRoutes } from './routes/levels.js';
import { registerPluginRoutes } from './routes/plugins.js';
import { registerSecurityRoutes } from './routes/security.js';
import { registerSocialRoutes } from './routes/social.js';
import { registerTicketRoutes } from './routes/tickets.js';
import { registerVoiceRoutes } from './routes/voice.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerWebApp } from './webApp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export async function createApiServer(discordClient: Client) {
  const env = loadEnv();
  const app = Fastify({
    logger: { level: env.logLevel },
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });

  await app.register(cookie, { secret: env.sessionSecret });

  // Only the dashboard's own origin may make credentialed cross-origin calls.
  const allowedOrigins = new Set([env.publicUrl, ...env.extraCorsOrigins]);
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true); // same-origin / server-to-server
      cb(null, allowedOrigins.has(origin.replace(/\/+$/, '')));
    },
    credentials: true,
  });

  app.addHook('onSend', async (_req, reply, payload) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) reply.header(k, v);
    if (env.publicUrl.startsWith('https://')) {
      reply.header('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    }
    return payload;
  });

  // Global API rate limit (per IP). Public portals have stricter limits on their own routes.
  const apiLimiter = createRateLimiter('api', 300, 60_000);
  app.addHook('onRequest', async (req, reply) => {
    if (req.url.startsWith('/api/')) await apiLimiter(req, reply);
  });

  app.setErrorHandler((err: FastifyError, req, reply) => {
    // Malformed ObjectIds in URLs (e.g. /portal/forms/not-an-id) are "not found", not server errors.
    if (err.name === 'CastError' || err.name === 'BSONError') {
      return reply.code(404).send({ error: 'NOT_FOUND' });
    }
    if (err.name === 'ValidationError' || err.name === 'StrictModeError') {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: err.message });
    }
    if ((err as unknown as { code?: unknown }).code === 11000) {
      return reply.code(409).send({ error: 'DUPLICATE', message: 'An item with that name already exists.' });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.code ?? 'BAD_REQUEST', message: err.message });
    }
    req.log.error({ err, url: req.url }, 'Unhandled API error');
    return reply.code(500).send({ error: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' });
  });

  await registerAuthRoutes(app, discordClient);
  await registerGuildRoutes(app, discordClient);
  await registerSettingsRoutes(app, discordClient);
  await registerPluginRoutes(app, discordClient);
  await registerFormRoutes(app, discordClient);
  await registerAppealRoutes(app, discordClient);
  await registerSecurityRoutes(app, discordClient);
  await registerTicketRoutes(app, discordClient);
  await registerLevelRoutes(app, discordClient);
  await registerEventRoutes(app, discordClient);
  await registerNightNewsRoutes(app, discordClient);
  await registerVoiceRoutes(app, discordClient);
  await registerSocialRoutes(app, discordClient);

  await registerWebApp(app, path.resolve(__dirname, '../../../web/dist'));

  return app;
}
