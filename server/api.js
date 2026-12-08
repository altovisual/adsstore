import { priceLines } from '../src/data/pricing.js';
import { HttpError, clientIp, createRateLimiter, isSecureUrl, matchPath, readBody, readJson, resolvePublicUrl, sendJson } from './http.js';
import {
  MercadoPagoError,
  createMercadoPagoClient,
  normalizeOrder,
  orderStatusFromOrder,
  verifyWebhookSignature,
} from './mercadopago.js';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_WEBHOOK_BYTES = 32 * 1024;
const MAX_LINES = 20;

/** Mercado Pago wants decimal strings: 272160 -> "272160.00". @param {number} value */
function amount(value) {
  return (Math.round((Number(value) || 0) * 100) / 100).toFixed(2);
}

/**
 * Re-price the bag on the server through the shared pricing module. The client
 * only sends what it wants to buy; prices, sizes and totals come from the
 * catalog so a tampered payload cannot change what Mercado Pago charges.
 *
 * @param {unknown} rawItems
 * @param {{ products: any[], usdArsRate: number, currency?: string }} options
 */
export function priceOrder(rawItems, { products, usdArsRate, currency }) {
  try {
    const priced = priceLines(/** @type {any[]} */ (rawItems), {
      products,
      usdArsRate,
      maxLines: MAX_LINES,
    });
    return { ...priced, currency };
  } catch (error) {
    throw new HttpError(400, error instanceof Error ? error.message : 'El carrito no es válido');
  }
}

/** @param {unknown} raw */
function validateCustomer(raw) {
  const source = /** @type {Record<string, any>} */ (raw ?? {});
  const email = String(source.email ?? '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw new HttpError(400, 'Necesitamos un email válido');
  }
  /** @type {Record<string, string>} */
  const customer = { email };
  for (const key of ['firstName', 'lastName', 'address1', 'city', 'postalCode', 'country']) {
    const value = String(source[key] ?? '').trim();
    if (value.length < 1) throw new HttpError(400, `Falta el dato: ${key}`);
    customer[key] = value.slice(0, 200);
  }
  customer.address2 = String(source.address2 ?? '').trim().slice(0, 200);
  return customer;
}

/**
 * Build the Checkout Pro order (Orders API).
 *
 * The webhook is configured once in the Mercado Pago panel ("Order (Mercado Pago)"
 * event), not per order; `config.online` only carries the return URLs.
 *
 * @param {any} order
 * @param {{ currency: string }} config
 * @param {string} publicUrl
 */
export function buildOrder(order, config, publicUrl) {
  // The Orders API rejects unknown item fields (`id` is not allowed) and requires
  // `external_reference`, even though the reference table marks it optional.
  /** @type {any[]} */
  const items = order.items.map((item) => ({
    title: `${item.name} — Talle ${item.size}`,
    description: item.colorway,
    quantity: item.quantity,
    unit_price: amount(item.unitPriceArs),
  }));

  if (order.shippingArs > 0) {
    items.push({ title: 'Envío', quantity: 1, unit_price: amount(order.shippingArs) });
  }
  if (order.taxArs > 0) {
    items.push({ title: 'Impuestos', quantity: 1, unit_price: amount(order.taxArs) });
  }

  // total_amount must equal the sum of unit_price * quantity.
  const total = items.reduce((sum, item) => sum + Number(item.unit_price) * item.quantity, 0);
  const resultUrl = `${publicUrl}/checkout/resultado?order=${encodeURIComponent(order.id)}`;
  const pairs = order.items.reduce((sum, item) => sum + item.quantity, 0);

  return {
    type: 'online',
    processing_mode: 'manual',
    total_amount: amount(total),
    external_reference: order.id,
    description: `AndresStore — ${pairs} ${pairs === 1 ? 'par' : 'pares'}`,
    payer: { email: order.customer.email },
    items,
    config: {
      online: {
        success_url: resultUrl,
        pending_url: resultUrl,
        failure_url: resultUrl,
        // Only a public HTTPS URL can auto-return; Mercado Pago rejects it otherwise.
        ...(isSecureUrl(publicUrl) ? { auto_return: 'approved' } : {}),
      },
    },
  };
}

/** Public projection — never leaks tokens or internal flags. @param {any} order */
export function projectOrder(order) {
  if (!order) return null;
  return {
    id: order.id,
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    items: order.items,
    subtotal: order.subtotal,
    shipping: order.shipping,
    tax: order.tax,
    totalUsd: order.totalUsd,
    subtotalArs: order.subtotalArs,
    shippingArs: order.shippingArs,
    taxArs: order.taxArs,
    totalArs: order.totalArs,
    usdArsRate: order.usdArsRate ?? null,
    currency: order.currency,
    customer: order.customer,
    payment: order.payment
      ? {
          provider: order.payment.provider,
          status: order.payment.status ?? null,
          statusDetail: order.payment.statusDetail ?? null,
          methodType: order.payment.methodType ?? null,
          methodId: order.payment.methodId ?? null,
          installments: order.payment.installments ?? null,
          last4: order.payment.last4 ?? null,
          paymentId: order.payment.paymentId ?? null,
          mpOrderId: order.payment.mpOrderId ?? null,
          approvedAt: order.payment.approvedAt ?? null,
        }
      : null,
  };
}

/**
 * @param {{
 *   config: any,
 *   store: any,
 *   catalog: any,
 *   rates: any,
 *   analytics: any,
 *   admin: { handle: (req: any, res: any) => Promise<boolean> },
 *   logger?: Console,
 * }} options
 */
export function createApi({ config, store, catalog, rates, analytics, admin, logger = console }) {
  const mercadopago =
    config.mode === 'mercadopago'
      ? createMercadoPagoClient({
          accessToken: config.mercadopago.accessToken,
          apiBase: config.mercadopago.apiBase,
        })
      : null;

  const checkoutLimiter = createRateLimiter({ windowMs: 60_000, max: 15 });
  const webhookLimiter = createRateLimiter({ windowMs: 60_000, max: 600 });
  const trackLimiter = createRateLimiter({ windowMs: 60_000, max: 240 });

  function publicConfig() {
    const rate = rates.get();
    return {
      mode: config.mode,
      currency: config.currency,
      usdArsRate: rate.rate,
      rate: rate,
      publicKey: config.mode === 'mercadopago' ? config.mercadopago.publicKey || null : null,
      webhookSignature: Boolean(config.mercadopago.webhookSecret),
      adminEnabled: (config.admin?.password?.length ?? 0) >= 6,
    };
  }

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res */
  async function handleCheckout(req, res) {
    if (!checkoutLimiter.hit(`checkout:${clientIp(req)}`)) {
      throw new HttpError(429, 'Demasiados intentos. Esperá un minuto y probá de nuevo.');
    }

    const body = await readJson(req, MAX_BODY_BYTES);
    const customer = validateCustomer(body.customer);

    // Charge at the rate of this moment, never a stale one.
    const rate = await rates.resolve();
    const priced = priceOrder(body.items, {
      products: catalog.list(),
      usdArsRate: rate.rate,
      currency: config.currency,
    });

    const order = await store.create({
      ...priced,
      customer,
      rateSource: rate.source,
      rateFetchedAt: rate.fetchedAt,
      payment: { provider: config.mode === 'mercadopago' ? 'mercadopago' : 'demo' },
    });

    if (config.mode !== 'mercadopago' || !mercadopago) {
      sendJson(res, 201, { mode: 'demo', order: projectOrder(order) });
      return;
    }

    const publicUrl = resolvePublicUrl(config, req);
    const payload = buildOrder(order, config, publicUrl);

    try {
      const created = await mercadopago.createOrder(payload, { idempotencyKey: order.id });
      const checkoutUrl = created.checkout_url ?? created.init_point ?? null;
      if (!checkoutUrl) {
        throw new MercadoPagoError(502, 'Mercado Pago did not return a checkout_url', created);
      }
      const updated = await store.update(order.id, (current) => ({
        payment: {
          ...current.payment,
          mpOrderId: created.id ?? null,
          checkoutUrl,
          mpStatus: created.status ?? null,
        },
      }));
      sendJson(res, 201, {
        mode: 'mercadopago',
        order: projectOrder(updated),
        mpOrderId: created.id ?? null,
        initPoint: checkoutUrl,
      });
    } catch (error) {
      await store.update(order.id, (current) => ({
        status: 'failed',
        payment: { ...current.payment, error: error instanceof Error ? error.message : 'unknown' },
      }));
      if (error instanceof MercadoPagoError) {
        logger.error(`[checkout] Mercado Pago error ${error.status}: ${error.message}`);
        throw new HttpError(502, 'Mercado Pago rechazó el pago', {
          orderId: order.id,
          mpStatus: error.status,
          mpMessage: error.message,
        });
      }
      throw error;
    }
  }

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res @param {URL} url */
  async function handleWebhook(req, res, url) {
    if (!mercadopago) {
      sendJson(res, 404, { error: 'payments_disabled' });
      return;
    }
    if (!webhookLimiter.hit(`webhook:${clientIp(req)}`)) {
      sendJson(res, 429, { error: 'rate_limited' });
      return;
    }

    const raw = await readBody(req, MAX_WEBHOOK_BYTES);
    let payload = {};
    try {
      payload = raw.length ? JSON.parse(raw.toString('utf8')) : {};
    } catch {
      throw new HttpError(400, 'El cuerpo del pedido no es JSON válido');
    }

    const queryDataId = url.searchParams.get('data.id') ?? url.searchParams.get('data_id') ?? '';
    const bodyDataId = payload?.data?.id != null ? String(payload.data.id) : '';
    const type = String(payload?.type ?? url.searchParams.get('type') ?? url.searchParams.get('topic') ?? '');

    const verification = verifyWebhookSignature({
      xSignature: /** @type {string|undefined} */ (req.headers['x-signature']),
      xRequestId: /** @type {string|undefined} */ (req.headers['x-request-id']),
      dataId: queryDataId,
      secret: config.mercadopago.webhookSecret,
    });

    if (!verification.ok) {
      logger.warn(`[webhook] rejected notification (${verification.reason})`);
      sendJson(res, 401, { error: 'invalid_signature', reason: verification.reason });
      return;
    }

    if (type && type !== 'order') {
      sendJson(res, 200, { ignored: type });
      return;
    }

    const mpOrderId = bodyDataId || queryDataId;
    if (!mpOrderId) {
      sendJson(res, 200, { ignored: 'missing data.id' });
      return;
    }

    let mpOrder;
    try {
      // Always read the order from the API: the notification body is not authoritative.
      mpOrder = await mercadopago.getOrder(mpOrderId);
    } catch (error) {
      logger.error(`[webhook] could not fetch order ${mpOrderId}: ${error instanceof Error ? error.message : error}`);
      // 503 makes Mercado Pago retry later.
      sendJson(res, 503, { error: 'upstream_unavailable' });
      return;
    }

    const normalized = normalizeOrder(mpOrder);
    const localOrder =
      (normalized.externalReference ? store.get(String(normalized.externalReference)) : null) ??
      store.findByMpOrder(normalized.mpOrderId);

    if (!localOrder) {
      logger.warn(`[webhook] no local order for ${mpOrderId} (external_reference=${normalized.externalReference ?? 'none'})`);
      sendJson(res, 200, { unmatched: true, mpOrderId });
      return;
    }

    const status = orderStatusFromOrder(mpOrder);
    const updated = await store.applyPayment(localOrder.id, { status, payment: normalized });
    logger.log(`[webhook] order ${localOrder.id} -> ${updated?.status} (mp ${normalized.mpOrderId} ${normalized.status}/${normalized.statusDetail})`);

    sendJson(res, 200, { received: true, order: localOrder.id, status: updated?.status ?? status });
  }

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @returns {Promise<boolean>} true when the request was handled
   */
  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;
    if (!pathname.startsWith('/api/')) return false;

    try {
      if (await admin.handle(req, res)) return true;

      // Chequeo de salud para el hosting (Railway, uptime monitors). No toca
      // servicios externos: sólo confirma que el proceso responde.
      if (req.method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, { ok: true, products: catalog.list().length, mode: config.mode });
        return true;
      }

      if (req.method === 'GET' && pathname === '/api/config') {
        sendJson(res, 200, publicConfig());
        return true;
      }

      if (req.method === 'GET' && pathname === '/api/rates') {
        sendJson(res, 200, { rate: rates.get() });
        return true;
      }

      if (req.method === 'GET' && pathname === '/api/products') {
        sendJson(res, 200, { products: catalog.list() });
        return true;
      }

      if (req.method === 'POST' && pathname === '/api/track') {
        // Contadores anónimos del embudo: sin cookies, sin datos personales.
        if (trackLimiter.hit(`track:${clientIp(req)}`)) {
          const body = await readJson(req, 2048).catch(() => null);
          if (body?.event) analytics.record(String(body.event));
        }
        res.writeHead(204, { 'cache-control': 'no-store' }).end();
        return true;
      }

      if (req.method === 'POST' && pathname === '/api/checkout') {
        await handleCheckout(req, res);
        return true;
      }

      if (req.method === 'POST' && pathname === '/api/webhooks/mercadopago') {
        await handleWebhook(req, res, url);
        return true;
      }

      const orderMatch = matchPath('/api/orders/:id', pathname);
      if (req.method === 'GET' && orderMatch) {
        const order = store.get(orderMatch.id);
        if (!order) throw new HttpError(404, 'No encontramos el pedido');
        sendJson(res, 200, { order: projectOrder(order) });
        return true;
      }

      sendJson(res, 404, { error: 'not_found' });
      return true;
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: 'request_failed', message: error.message, ...(error.details ?? {}) });
        return true;
      }
      logger.error('[api] unexpected error', error);
      sendJson(res, 500, { error: 'internal_error' });
      return true;
    }
  }

  return { handle, publicConfig, buildOrder, priceOrder };
}
