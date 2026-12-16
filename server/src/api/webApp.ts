import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';

// Vite puts a content hash in every file name under /assets, so those can be cached forever.
// index.html must always be revalidated, otherwise browsers keep pointing at deleted bundles.
const HASHED_ASSET_CACHE = 'public, max-age=31536000, immutable';
const HTML_CACHE = 'no-cache';

export async function registerWebApp(app: FastifyInstance, webDistDir: string) {
  const hasWeb = fs.existsSync(webDistDir);

  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
      cacheControl: false,
      setHeaders(reply, filePath) {
        const isAsset = filePath.replace(/\\/g, '/').includes('/assets/');
        reply.header('Cache-Control', isAsset ? HASHED_ASSET_CACHE : HTML_CACHE);
      },
    });
  }

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/') || !hasWeb) {
      return reply.code(404).send({ error: 'API_ROUTE_NOT_FOUND' });
    }
    // A missing bundle must be a real, uncached 404: answering with index.html makes
    // browsers and the CDN store HTML under a .js URL and the page stays blank.
    if (req.url.startsWith('/assets/')) {
      return reply.code(404).header('Cache-Control', 'no-store').send({ error: 'ASSET_NOT_FOUND' });
    }
    return reply.header('Cache-Control', HTML_CACHE).sendFile('index.html');
  });
}
