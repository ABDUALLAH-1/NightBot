import type { FastifyReply, FastifyRequest } from 'fastify';

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Small in-memory fixed-window rate limiter (single process, no extra dependency).
 * Returns a Fastify preHandler that answers 429 once `max` requests per `windowMs` are used.
 */
export function createRateLimiter(name: string, max: number, windowMs: number) {
  const buckets = new Map<string, Bucket>();

  const sweep = setInterval(
    () => {
      const now = Date.now();
      for (const [key, b] of buckets) if (b.resetAt <= now) buckets.delete(key);
    },
    Math.max(windowMs, 60_000)
  );
  sweep.unref?.();

  return async function rateLimitHandler(req: FastifyRequest, reply: FastifyReply) {
    const key = `${name}:${req.ip}`;
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count++;
    if (bucket.count > max) {
      const retryAfterSec = Math.ceil((bucket.resetAt - now) / 1000);
      reply.header('Retry-After', String(retryAfterSec));
      return reply
        .code(429)
        .send({ error: 'RATE_LIMITED', message: 'Too many requests. Please slow down.', retryAfterSec });
    }
  };
}
