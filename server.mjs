import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { loadConfig } from './server/config.js';
import { createOrderStore } from './server/orders.js';
import { createAnalytics } from './server/analytics.js';
import { createCatalog } from './server/catalog.js';
import { createRateProvider } from './server/rates.js';
import { createAdminAuth } from './server/auth.js';
import { createAdminApi } from './server/admin.js';
import { createApi } from './server/api.js';

/**
 * AndresStore server: static storefront + catalogue API + payments + admin panel.
 *
 *   node server.mjs                → http://127.0.0.1:5173
 *   node server.mjs --port=8080
 *
 * Payments are off by default (`PAYMENTS_MODE=demo`); the admin panel is off
 * until `ADMIN_PASSWORD` is set. See docs/pagos-mercadopago.md and docs/admin.md.
 */

const root = process.cwd();

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error(`\n  Config error: ${error instanceof Error ? error.message : error}\n`);
  process.exit(1);
}

const store = createOrderStore(config.ordersFile);
const catalog = createCatalog(config.catalogFile, { publicDir: config.publicDir });
const rates = createRateProvider({
  fallback: config.usdArsRate,
  source: config.p2p.source,
  ttlMs: config.p2p.ttlMs,
  enabled: config.p2p.enabled,
});
const auth = createAdminAuth({ password: config.admin.password, secret: config.admin.secret });
const analytics = createAnalytics(resolve('data/analytics.json'));
const admin = createAdminApi({ config, catalog, rates, auth, store, analytics });
const api = createApi({ config, store, catalog, rates, analytics, admin });

const argPort = process.argv.find((arg) => arg.startsWith('--port='));
const port = Number(argPort ? argPort.split('=')[1] : config.port) || 5173;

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
const BLOCKED_PREFIXES = ['/data/', '/server/', '/scripts/', '/ref/', '/docs/', '/node_modules/'];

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

const server = createServer(async (request, response) => {
  try {
    if (await api.handle(request, response)) return;

    const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`);
    const pathname = decodeURIComponent(url.pathname);

    if (isBlocked(pathname)) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }

    /** @type {string[]} */
    const candidates = [resolve(join(root, pathname)), resolve(join(root, 'public', pathname))];
    for (const candidate of candidates) {
      if (candidate !== root && !candidate.startsWith(root)) {
        response.writeHead(403, { 'content-type': 'text/plain' }).end('Forbidden');
        return;
      }
    }

    let found = null;
    for (const candidate of candidates) {
      found = await readIfFile(candidate);
      if (found) break;
    }
    if (!found && extname(pathname) === '') found = await readIfFile(join(root, 'index.html'));

    if (!found) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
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
    response.end('Server error');
    console.error(error);
  }
});

server.listen(port, '127.0.0.1', () => {
  const payments =
    config.mode === 'mercadopago'
      ? `mercado pago · ${config.currency}`
      : 'demo · sin cobro real';
  const pairs = catalog.list().length;
  const rate = rates.get();

  console.log(`\n  AndresStore — sneakers & streetwear`);
  console.log(`  http://127.0.0.1:${port}`);
  console.log(`  pagos: ${payments}`);
  console.log(`  catálogo: ${pairs} productos · ${config.catalogFile}`);
  console.log(
    `  cotización: ${rate.rate} ARS/USD (${rate.source}${rate.stale ? ', sin actualizar' : ''}) · P2P ${config.p2p.enabled ? config.p2p.source : 'desactivado'}`,
  );
  console.log(`  panel: ${config.admin.password ? '/admin (habilitado)' : '/admin (deshabilitado: falta ADMIN_PASSWORD)'}`);
  for (const warning of config.warnings) console.log(`  ! ${warning}`);
  console.log('');

  // Calienta la cotización sin bloquear el arranque.
  void rates.resolve();
});
