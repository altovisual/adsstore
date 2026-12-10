import { mkdirSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { loadConfig } from './config.js';
import { createOrderStore } from './orders.js';
import { createAnalytics } from './analytics.js';
import { createCatalog } from './catalog.js';
import { createRateProvider } from './rates.js';
import { createAdminAuth } from './auth.js';
import { createAdminApi } from './admin.js';
import { createApi } from './api.js';

/**
 * Aplicación HTTP de AndresStore, independiente del transporte.
 *
 * Devuelve un único `handler(request, response)` compatible con el `http` de
 * Node, con Vercel (`api/index.js`) y con cualquier runtime que entregue
 * `IncomingMessage`/`ServerResponse`. Se construye una sola vez por proceso
 * para que el catálogo y la cotización sobrevivan entre invocaciones.
 */

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

/** Rutas que nunca se sirven como archivos estáticos. */
const BLOCKED_PREFIXES = ['/data/', '/server/', '/scripts/', '/ref/', '/docs/', '/node_modules/', '/api/'];

/** @param {string} pathname */
function isBlocked(pathname) {
  if (BLOCKED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  const first = pathname.split('/')[1] ?? '';
  return first.startsWith('.'); // .env, .git, .gitignore…
}

async function readIfFile(path) {
  const info = await stat(path).catch(() => null);
  if (!info) return null;
  if (info.isDirectory()) {
    const index = join(path, 'index.html');
    const nested = await stat(index).catch(() => null);
    return nested?.isFile() ? { path: index, size: nested.size } : null;
  }
  return info.isFile() ? { path, size: info.size } : null;
}

/** @returns {import('./app.js').App} */
export function buildApp() {
  const config = loadConfig();
  const root = process.cwd();

  // En hostings sin disco propio (Vercel) los datos viven en /tmp.
  try {
    mkdirSync(config.dataDir, { recursive: true });
    mkdirSync(config.mediaDir, { recursive: true });
  } catch {
    // Si el disco es de solo lectura seguimos: el catálogo se siembra en memoria.
  }

  const store = createOrderStore(config.ordersFile);
  const catalog = createCatalog(config.catalogFile, {
    publicDir: config.publicDir,
    seedFile: join(root, 'data', 'catalog.seed.json'),
  });
  const rates = createRateProvider({
    fallback: config.usdArsRate,
    source: config.p2p.source,
    ttlMs: config.p2p.ttlMs,
    enabled: config.p2p.enabled,
  });
  const auth = createAdminAuth({ password: config.admin.password, secret: config.admin.secret });
  const analytics = createAnalytics(join(config.dataDir, 'analytics.json'));
  const admin = createAdminApi({ config, catalog, rates, auth, store, analytics });
  const api = createApi({ config, store, catalog, rates, analytics, admin });

  /** @type {(request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse) => Promise<void>} */
  async function handler(request, response) {
    try {
      if (await api.handle(request, response)) return;

      const url = new URL(request.url ?? '/', `http://${request.headers.host ?? '127.0.0.1'}`);
      const pathname = decodeURIComponent(url.pathname);

      if (isBlocked(pathname)) {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('No encontrado');
        return;
      }

      /** @type {string[]} */
      const candidates = [resolve(join(root, pathname)), resolve(join(root, 'public', pathname))];
      for (const candidate of candidates) {
        if (candidate !== root && !candidate.startsWith(root)) {
          response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('Prohibido');
          return;
        }
      }

      // Las fotos subidas desde el panel viven en el disco de datos (volumen),
      // fuera de public/. Se buscan antes que las originales del repo.
      if (pathname.startsWith('/media/')) {
        const name = pathname.slice('/media/'.length);
        if (name && !name.includes('/') && !name.includes('..')) {
          candidates.unshift(resolve(join(config.mediaDir, name)));
        }
      }

      let found = null;
      for (const candidate of candidates) {
        found = await readIfFile(candidate);
        if (found) break;
      }
      if (!found && extname(pathname) === '') found = await readIfFile(join(root, 'index.html'));

      if (!found) {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('No encontrado');
        return;
      }

      const body = await readFile(found.path);
      response.writeHead(200, {
        'content-type': TYPES[extname(found.path).toLowerCase()] ?? 'application/octet-stream',
        'content-length': body.byteLength,
        'cache-control': 'no-store',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch (error) {
      if (!response.headersSent) {
        response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      }
      response.end('Error del servidor');
      console.error(error);
    }
  }

  return { config, catalog, rates, handler };
}

/** @type {App|null} */
let cached = null;

/** Instancia única por proceso. @returns {App} */
export function getApp() {
  if (!cached) cached = buildApp();
  return cached;
}

/**
 * @typedef {{
 *   config: ReturnType<typeof loadConfig>,
 *   catalog: ReturnType<typeof createCatalog>,
 *   rates: ReturnType<typeof createRateProvider>,
 *   handler: (request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse) => Promise<void>,
 * }} App
 */
