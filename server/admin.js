import { CatalogError } from './catalog.js';
import { saveUpload } from './images.js';
import {
  HttpError,
  clientIp,
  createRateLimiter,
  isSecureUrl,
  matchPath,
  readBody,
  readJson,
  resolvePublicUrl,
  sendJson,
} from './http.js';
import { sameSiteRequest } from './auth.js';
import { buildCustomers, buildOverview } from './stats.js';

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const FULFILLMENT_STATUSES = ['pending', 'packed', 'shipped', 'delivered', 'cancelled'];

/**
 * Panel de administración: sesión, métricas, pedidos, clientes y catálogo.
 *
 * @param {{
 *   config: any,
 *   catalog: any,
 *   rates: any,
 *   auth: any,
 *   store: any,
 *   analytics: any,
 *   logger?: Console,
 * }} options
 */
export function createAdminApi({ config, catalog, rates, auth, store, analytics, logger = console }) {
  const loginLimiter = createRateLimiter({ windowMs: 5 * 60_000, max: 8 });

  /** @param {import('node:http').IncomingMessage} req */
  function requireAdmin(req) {
    if (!auth.enabled) throw new HttpError(404, 'El panel está deshabilitado');
    if (!auth.authenticated(req)) throw new HttpError(401, 'No hay sesión iniciada');
    if (!sameSiteRequest(req)) throw new HttpError(403, 'Petición de otro sitio bloqueada');
  }

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @returns {Promise<boolean>}
   */
  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;
    if (!pathname.startsWith('/api/admin/')) return false;

    const secure = isSecureUrl(resolvePublicUrl(config, req));

    /* ------------------------------- sesión ------------------------------- */

    if (req.method === 'GET' && pathname === '/api/admin/session') {
      sendJson(res, 200, {
        enabled: auth.enabled,
        authenticated: auth.authenticated(req),
        rate: rates.get(),
      });
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/admin/login') {
      if (!auth.enabled) throw new HttpError(404, 'El panel está deshabilitado');
      if (!loginLimiter.hit(`login:${clientIp(req)}`)) {
        throw new HttpError(429, 'Demasiados intentos. Esperá cinco minutos.');
      }
      const body = await readJson(req, 4096);
      if (!auth.checkPassword(String(body.password ?? ''))) {
        logger.warn(`[admin] login fallido desde ${clientIp(req)}`);
        throw new HttpError(401, 'Contraseña incorrecta');
      }
      auth.startSession(res, { secure });
      logger.log(`[admin] sesión iniciada desde ${clientIp(req)}`);
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/admin/logout') {
      auth.endSession(res);
      sendJson(res, 200, { ok: true });
      return true;
    }

    // A partir de acá, todo requiere sesión.
    requireAdmin(req);

    /* ------------------------------ métricas ------------------------------ */

    if (req.method === 'GET' && pathname === '/api/admin/overview') {
      const days = Number(url.searchParams.get('days') ?? 30) || 30;
      const now = new Date();
      const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
      const traffic = analytics.totals(from, now);
      sendJson(res, 200, buildOverview(store.all(), { days, now, traffic }));
      return true;
    }

    if (req.method === 'GET' && pathname === '/api/admin/customers') {
      sendJson(res, 200, { customers: buildCustomers(store.all()) });
      return true;
    }

    /* ------------------------------- pedidos ------------------------------ */

    if (req.method === 'GET' && pathname === '/api/admin/orders') {
      const status = url.searchParams.get('status');
      const query = String(url.searchParams.get('q') ?? '').trim().toLowerCase();
      let orders = store.all();

      if (status && status !== 'all') {
        if (status === 'to-ship') {
          orders = orders.filter(
            (order) => order.status === 'paid' && !['shipped', 'delivered', 'cancelled'].includes(order.fulfillment?.status ?? 'pending'),
          );
        } else {
          orders = orders.filter((order) => order.status === status);
        }
      }

      if (query) {
        orders = orders.filter((order) => {
          const haystack = [
            order.id,
            order.customer?.email,
            order.customer?.firstName,
            order.customer?.lastName,
            order.customer?.city,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return haystack.includes(query);
        });
      }

      sendJson(res, 200, { orders: orders.slice(0, 200) });
      return true;
    }

    const orderMatch = matchPath('/api/admin/orders/:id', pathname);
    if (orderMatch && req.method === 'PATCH') {
      const body = await readJson(req, 8192);
      const fulfillment = body?.fulfillment ?? {};
      const status = String(fulfillment.status ?? '').trim();
      if (!FULFILLMENT_STATUSES.includes(status)) {
        throw new HttpError(400, `El estado de envío debe ser uno de: ${FULFILLMENT_STATUSES.join(', ')}`);
      }
      const tracking = String(fulfillment.tracking ?? '').trim().slice(0, 80);

      const updated = await store.update(orderMatch.id, (current) => ({
        fulfillment: {
          status,
          tracking,
          updatedAt: new Date().toISOString(),
        },
      }));
      if (!updated) throw new HttpError(404, 'No encontramos el pedido');
      sendJson(res, 200, { order: updated });
      return true;
    }

    /* ------------------------------- catálogo ----------------------------- */

    if (pathname === '/api/admin/products' && req.method === 'GET') {
      sendJson(res, 200, { products: catalog.listAll() });
      return true;
    }

    if (pathname === '/api/admin/products' && req.method === 'POST') {
      const body = await readJson(req, 64 * 1024);
      try {
        const product = await catalog.create(body, { imageDirs: { publicDir: config.publicDir } });
        sendJson(res, 201, { product });
      } catch (error) {
        throw toHttpError(error);
      }
      return true;
    }

    const productMatch = matchPath('/api/admin/products/:id', pathname);
    if (productMatch && req.method === 'PATCH') {
      const body = await readJson(req, 64 * 1024);
      try {
        const product = await catalog.update(productMatch.id, body, { imageDirs: { publicDir: config.publicDir } });
        sendJson(res, 200, { product });
      } catch (error) {
        throw toHttpError(error);
      }
      return true;
    }

    if (productMatch && req.method === 'DELETE') {
      try {
        const product = await catalog.remove(productMatch.id);
        sendJson(res, 200, { removed: product.id });
      } catch (error) {
        throw toHttpError(error);
      }
      return true;
    }

    if (pathname === '/api/admin/upload' && req.method === 'POST') {
      const declared = String(req.headers['content-type'] ?? '').split(';')[0].trim();
      if (!declared.startsWith('image/')) throw new HttpError(415, 'Se esperaba una imagen');
      const body = await readBody(req, MAX_UPLOAD_BYTES);
      if (body.length === 0) throw new HttpError(400, 'El archivo está vacío');
      try {
        const saved = saveUpload(body, {
          directory: config.mediaDir,
          slug: url.searchParams.get('slug') ?? 'producto',
        });
        sendJson(res, 201, saved);
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Imagen inválida');
      }
      return true;
    }

    if (pathname === '/api/admin/rates/refresh' && req.method === 'POST') {
      const rate = await rates.forceRefresh();
      sendJson(res, 200, { rate });
      return true;
    }

    sendJson(res, 404, { error: 'not_found' });
    return true;
  }

  return { handle };
}

/** @param {unknown} error */
function toHttpError(error) {
  if (error instanceof CatalogError) {
    return new HttpError(400, error.message, { fields: error.fields });
  }
  return error;
}
