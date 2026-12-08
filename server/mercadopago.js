import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Mercado Pago client — Checkout Pro via the **Orders API**.
 *
 *   POST /v1/orders            → create the order, returns `checkout_url`
 *   GET  /v1/orders/{id}       → authoritative state after a webhook
 *   GET  /v1/payments/{id}     → kept for refunds/diagnostics
 *
 * The Preferences API (`/checkout/preferences`) is the older flavor and the panel
 * now flags it as "to be discontinued", so this integration targets Orders.
 *
 * Docs: https://www.mercadopago.com.ar/developers/es/docs/checkout-pro-orders
 */

export class MercadoPagoError extends Error {
  /** @param {number} status @param {string} message @param {unknown} [payload] */
  constructor(status, message, payload) {
    super(message);
    this.name = 'MercadoPagoError';
    this.status = status;
    this.payload = payload;
  }
}

/**
 * Mercado Pago answers validation failures as
 * `{"message": "…", "error": "…", "status": 400, "cause": [...]}` or
 * `{"errors": [{"code": "…", "message": "…"}]}`. Surface whichever is present so
 * a 400 is never a blank message in the logs.
 * @param {any} payload @param {Response} response
 */
function describeError(payload, response) {
  const first = Array.isArray(payload?.errors) ? payload.errors[0] : null;
  const cause = Array.isArray(payload?.cause) ? payload.cause[0] : null;

  const message =
    payload?.message ||
    payload?.error ||
    first?.message ||
    cause?.description ||
    cause?.message ||
    `Mercado Pago responded ${response.status} ${response.statusText}`;

  const code = first?.code || cause?.code || null;
  return code && !String(message).includes(code) ? `${message} (${code})` : String(message);
}

/**
 * Manifest for the `x-signature` header:
 *   id:{data.id};request-id:{x-request-id};ts:{ts};
 * Pairs whose value is absent are omitted and data.id is lowercased.
 * @param {{ dataId?: string, requestId?: string, ts?: string }} parts
 */
export function buildManifest({ dataId, requestId, ts }) {
  const segments = [];
  const id = String(dataId ?? '').trim().toLowerCase();
  const rid = String(requestId ?? '').trim();
  if (id) segments.push(`id:${id}`);
  if (rid) segments.push(`request-id:${rid}`);
  segments.push(`ts:${String(ts ?? '').trim()}`);
  return `${segments.join(';')};`;
}

/** @param {string} header e.g. "ts=1742505638683,v1=ced36ab6..." */
export function parseSignatureHeader(header) {
  /** @type {{ ts: string|null, v1: string|null }} */
  const out = { ts: null, v1: null };
  for (const part of String(header ?? '').split(',')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === 'ts') out.ts = value;
    if (key === 'v1') out.v1 = value;
  }
  return out;
}

/** @param {string} secret @param {string} manifest */
export function signManifest(secret, manifest) {
  return createHmac('sha256', secret).update(manifest).digest('hex');
}

/**
 * Constant-time verification of the `x-signature` header.
 * @param {{ xSignature?: string, xRequestId?: string, dataId?: string, secret?: string }} input
 */
export function verifyWebhookSignature({ xSignature, xRequestId, dataId, secret }) {
  if (!secret) return { ok: false, reason: 'missing_secret', manifest: null };
  const { ts, v1 } = parseSignatureHeader(xSignature);
  if (!ts || !v1) return { ok: false, reason: 'malformed_signature', manifest: null };

  const manifest = buildManifest({ dataId, requestId: xRequestId, ts });
  const expected = signManifest(secret, manifest);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(v1.toLowerCase(), 'utf8');
  if (a.length !== b.length) return { ok: false, reason: 'mismatch', manifest };
  return timingSafeEqual(a, b) ? { ok: true, reason: null, manifest } : { ok: false, reason: 'mismatch', manifest };
}

/**
 * Map an order from the Orders API onto our order status.
 *
 * `processed` alone is not enough: the outcome lives in `status_detail` (and in
 * the payment inside `transactions`). Approved amounts are a last-resort check.
 * @param {Record<string, any>} order
 */
export function orderStatusFromOrder(order) {
  const status = String(order?.status ?? '').toLowerCase();
  const detail = String(order?.status_detail ?? '').toLowerCase();
  const payment = order?.transactions?.payments?.[0];
  const paymentStatus = String(payment?.status ?? '').toLowerCase();
  const paymentDetail = String(payment?.status_detail ?? '').toLowerCase();
  const paid = Number(order?.total_paid_amount ?? 0);
  const total = Number(order?.total_amount ?? 0);

  if (
    detail.includes('refund') ||
    paymentDetail.includes('refund') ||
    status === 'refunded' ||
    paymentStatus === 'refunded'
  ) {
    return 'refunded';
  }

  if (
    detail.includes('reject') ||
    paymentDetail.includes('reject') ||
    paymentStatus === 'rejected' ||
    status === 'canceled' ||
    status === 'cancelled' ||
    status === 'expired'
  ) {
    return 'rejected';
  }

  if (status === 'processed') {
    if (detail.includes('accredit') || paymentDetail.includes('accredit')) return 'paid';
    if (total > 0 && paid >= total) return 'paid';
    return 'pending';
  }

  return 'pending';
}

/** Keep only the fields the store needs. @param {Record<string, any>} order */
export function normalizeOrder(order) {
  const payment = order?.transactions?.payments?.[0];
  const method = payment?.payment_method ?? {};
  const reference = payment?.reference?.id ?? payment?.id ?? null;

  return {
    provider: 'mercadopago',
    mpOrderId: String(order?.id ?? ''),
    status: String(order?.status ?? ''),
    statusDetail: order?.status_detail ? String(order.status_detail) : null,
    amount: Number(order?.total_amount ?? 0) || null,
    paidAmount: Number(order?.total_paid_amount ?? 0) || null,
    currency: order?.currency ?? null,
    externalReference: order?.external_reference ?? null,
    paymentId: reference == null ? null : String(reference),
    paymentStatus: payment?.status ?? null,
    methodId: method.id ?? null,
    methodType: method.type ?? null,
    installments: Number(method.installments ?? 0) || null,
    approvedAt: order?.last_updated_date ?? null,
    liveMode: order?.live_mode ?? null,
  };
}

/**
 * @param {{ accessToken: string, apiBase?: string, timeoutMs?: number }} options
 */
export function createMercadoPagoClient({ accessToken, apiBase = 'https://api.mercadopago.com', timeoutMs = 12_000 }) {
  /**
   * @param {string} method
   * @param {string} path
   * @param {{ body?: unknown, idempotencyKey?: string }} [options]
   */
  async function request(method, path, { body, idempotencyKey } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${apiBase}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: 'application/json',
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await response.text();
      let payload = null;
      try {
        payload = text ? JSON.parse(text) : null;
      } catch {
        payload = { raw: text.slice(0, 500) };
      }

      if (!response.ok) {
        throw new MercadoPagoError(response.status, describeError(payload, response), payload);
      }
      return payload;
    } catch (error) {
      if (error instanceof MercadoPagoError) throw error;
      if (error && typeof error === 'object' && error.name === 'AbortError') {
        throw new MercadoPagoError(504, 'Mercado Pago did not respond in time');
      }
      throw new MercadoPagoError(502, `Could not reach Mercado Pago: ${error?.message ?? error}`);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    /**
     * Create a Checkout Pro order. The response carries `checkout_url`.
     * @param {Record<string, unknown>} order
     * @param {{ idempotencyKey?: string }} [options]
     */
    createOrder(order, { idempotencyKey } = {}) {
      return request('POST', '/v1/orders', { body: order, idempotencyKey });
    },
    /** @param {string} orderId */
    getOrder(orderId) {
      return request('GET', `/v1/orders/${encodeURIComponent(orderId)}`);
    },
    /** @param {string} paymentId */
    getPayment(paymentId) {
      return request('GET', `/v1/payments/${encodeURIComponent(paymentId)}`);
    },
  };
}
