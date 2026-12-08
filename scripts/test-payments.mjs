import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildManifest,
  orderStatusFromOrder,
  signManifest,
  verifyWebhookSignature,
} from '../server/mercadopago.js';
import { createOrderStore } from '../server/orders.js';
import { createCatalog } from '../server/catalog.js';
import { buildOrder, createApi, priceOrder } from '../server/api.js';

/**
 * End-to-end test of the payment backend against a fake Mercado Pago (Orders API).
 * No network, no credentials, no real money.
 *
 *   node scripts/test-payments.mjs
 */

const SECRET = 'test-webhook-secret';
const ORDERS_FILE = join(process.cwd(), 'data', 'test-orders.json');
const CATALOG_FILE = join(process.cwd(), 'data', 'test-catalog.json');

let passed = 0;
let failed = 0;

/** @param {boolean} condition @param {string} label @param {unknown} [detail] */
function check(condition, label, detail) {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${label}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${label}${detail === undefined ? '' : ` → ${JSON.stringify(detail).slice(0, 400)}`}`);
  }
}

/* ----------------------------- fake MercadoPago ---------------------------- */

/** @type {{ payload: any, calls: any[], order: any, orderId: string }} */
const mpState = { payload: null, calls: [], order: null, orderId: '' };

const fakeMp = createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    const body = raw ? JSON.parse(raw) : null;
    mpState.calls.push({ method: req.method, url: req.url, headers: req.headers, body });

    const send = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(payload));
    };

    if (req.method === 'POST' && req.url === '/v1/orders') {
      if (req.headers.authorization !== 'Bearer TEST-access-token') {
        send(401, { message: 'invalid access token' });
        return;
      }
      mpState.payload = body;
      mpState.orderId = `ORDTEST${Date.now()}`;
      mpState.order = {
        ...body,
        id: mpState.orderId,
        status: 'created',
        status_detail: 'created',
        currency: 'ARS',
        total_paid_amount: '0.00',
        transactions: { payments: [] },
      };
      send(201, {
        id: mpState.orderId,
        type: 'online',
        status: 'created',
        status_detail: 'created',
        external_reference: body.external_reference,
        total_amount: body.total_amount,
        total_paid_amount: '0.00',
        currency: 'ARS',
        checkout_url: `https://www.mercadopago.com.ar/checkout/v1/redirect?order_id=${mpState.orderId}`,
        items: body.items,
      });
      return;
    }

    const orderMatch = /^\/v1\/orders\/([\w-]+)$/.exec(req.url ?? '');
    if (req.method === 'GET' && orderMatch) {
      if (req.headers.authorization !== 'Bearer TEST-access-token') {
        send(401, { message: 'invalid access token' });
        return;
      }
      if (!mpState.order) {
        send(404, { message: 'order not found' });
        return;
      }
      send(200, { ...mpState.order, id: orderMatch[1] });
      return;
    }

    send(404, { message: 'unknown endpoint' });
  });
});

/* --------------------------------- helpers -------------------------------- */

/** @param {number} port */
async function listen(server, port = 0) {
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return /** @type {any} */ (server.address()).port;
}

/**
 * @param {string} baseUrl
 * @param {string} path
 * @param {{ method?: string, body?: unknown, headers?: Record<string, string> }} [options]
 */
async function call(baseUrl, path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text };
  }
  return { status: response.status, body: parsed };
}

/**
 * Sign a notification the way Mercado Pago does.
 * @param {string} dataId @param {string} requestId
 */
function signer(dataId, requestId) {
  const ts = String(Date.now());
  const manifest = buildManifest({ dataId, requestId, ts });
  return `ts=${ts},v1=${createHmac('sha256', SECRET).update(manifest).digest('hex')}`;
}

/* ---------------------------------- run ----------------------------------- */

if (existsSync(ORDERS_FILE)) rmSync(ORDERS_FILE);

const mpPort = await listen(fakeMp);

/** @param {Partial<any>} overrides */
function makeConfig(overrides = {}) {
  return {
    mode: 'mercadopago',
    port: 0,
    publicUrl: 'https://shop.example.com',
    usdArsRate: 1000,
    currency: 'ARS',
    ordersFile: ORDERS_FILE,
    catalogFile: CATALOG_FILE,
    publicDir: join(process.cwd(), 'public'),
    mediaDir: join(process.cwd(), 'public', 'media'),
    admin: { password: '', secret: '' },
    p2p: { enabled: false, source: 'buy', ttlMs: 300000 },
    mercadopago: {
      accessToken: 'TEST-access-token',
      publicKey: 'TEST-public-key',
      webhookSecret: SECRET,
      apiBase: `http://127.0.0.1:${mpPort}`,
    },
    warnings: [],
    ...overrides,
  };
}

const config = makeConfig();
const store = createOrderStore(ORDERS_FILE);
const catalog = createCatalog(CATALOG_FILE, { logger: { log() {} } });

/** Cotización fija para que los tests sean deterministas. */
const RATE = { rate: 1000, source: 'test', fetchedAt: new Date().toISOString(), stale: false };
const rates = { get: () => RATE, resolve: async () => RATE, forceRefresh: async () => RATE };
const admin = { handle: async () => false };
const analytics = { record: () => true, totals: () => ({}) };
const logger = { log() {}, warn() {}, error() {} };
const products = catalog.list();

const api = createApi({ config, store, catalog, rates, analytics, admin, logger });

const app = createServer(async (req, res) => {
  if (await api.handle(req, res)) return;
  res.writeHead(404).end();
});
const appPort = await listen(app);
const base = `http://127.0.0.1:${appPort}`;

console.log('\n— signature manifest —');
check(
  buildManifest({ dataId: 'ORD01JQ4S4KY8HWQ6NA5PXB65B3D3', requestId: 'req-1', ts: '1700000000' }) ===
    'id:ord01jq4s4ky8hwq6na5pxb65b3d3;request-id:req-1;ts:1700000000;',
  'manifest matches the documented template (order id lowercased)',
  buildManifest({ dataId: 'ORD01JQ4S4KY8HWQ6NA5PXB65B3D3', requestId: 'req-1', ts: '1700000000' }),
);
check(
  buildManifest({ dataId: '', requestId: 'r', ts: '1' }) === 'request-id:r;ts:1;',
  'missing data.id is omitted from the manifest',
);
check(
  buildManifest({ dataId: '1', requestId: '', ts: '1' }) === 'id:1;ts:1;',
  'missing request-id is omitted from the manifest',
);

const ts = '1700000000';
const manifest = buildManifest({ dataId: '991', requestId: 'req-abc', ts });
const goodSignature = `ts=${ts},v1=${signManifest(SECRET, manifest)}`;

check(
  verifyWebhookSignature({ xSignature: goodSignature, xRequestId: 'req-abc', dataId: '991', secret: SECRET }).ok,
  'valid signature is accepted',
);
check(
  !verifyWebhookSignature({ xSignature: goodSignature, xRequestId: 'req-abc', dataId: '992', secret: SECRET }).ok,
  'a different data.id is rejected',
);
check(
  !verifyWebhookSignature({ xSignature: goodSignature, xRequestId: 'req-abc', dataId: '991', secret: 'other' }).ok,
  'a different secret is rejected',
);
check(
  !verifyWebhookSignature({ xSignature: 'ts=1', xRequestId: 'r', dataId: '1', secret: SECRET }).ok,
  'a header without v1 is rejected',
);
check(
  verifyWebhookSignature({ xSignature: goodSignature, xRequestId: 'req-abc', dataId: '991', secret: '' }).reason ===
    'missing_secret',
  'an unset secret fails closed',
);

console.log('\n— order status mapping —');
check(
  orderStatusFromOrder({ status: 'processed', status_detail: 'accredited' }) === 'paid',
  'processed + accredited → paid',
);
check(
  orderStatusFromOrder({ status: 'processed', status_detail: 'cc_rejected_other_reason' }) === 'rejected',
  'processed + rejected detail → rejected',
);
check(orderStatusFromOrder({ status: 'created' }) === 'pending', 'created → pending');
check(orderStatusFromOrder({ status: 'action_required' }) === 'pending', 'action_required → pending');
check(
  orderStatusFromOrder({ status: 'processed', status_detail: 'refunded' }) === 'refunded',
  'refunded → refunded',
);
check(
  orderStatusFromOrder({ status: 'processed', status_detail: 'pending_contingency' }) === 'pending',
  'processed without an approved amount stays pending',
);

console.log('\n— configuration endpoint —');
const configResponse = await call(base, '/api/config');
check(configResponse.status === 200, 'GET /api/config responds 200');
check(configResponse.body.mode === 'mercadopago', 'mode is mercadopago');
check(configResponse.body.publicKey === 'TEST-public-key', 'public key is exposed');
check(!JSON.stringify(configResponse.body).includes('TEST-access-token'), 'access token is NOT exposed');

console.log('\n— pricing on the server —');
const priced = priceOrder([{ slug: 'cap-toe-oxford', size: '9', quantity: 1 }], { products, usdArsRate: 1000, currency: 'ARS' });
check(priced.items[0].unitPriceUsd === 210, 'catalog price is used (USD 210)');
check(priced.items[0].unitPriceArs === 210000, 'ARS conversion uses the configured rate');
check(priced.totalArs === priced.subtotalArs + priced.shippingArs + priced.taxArs, 'ARS total adds up');
check(priceOrder([{ slug: 'cap-toe-oxford', size: '9', quantity: 30 }], { products, usdArsRate: 1000 }).items[0].quantity === 9, 'quantity is capped at 9');
let rejected = false;
try {
  priceOrder([{ slug: 'cap-toe-oxford', size: '99', quantity: 1 }], { products, usdArsRate: 1000 });
} catch {
  rejected = true;
}
check(rejected, 'an invalid size is rejected');

console.log('\n— checkout: create order —');
const checkoutResponse = await call(base, '/api/checkout', {
  method: 'POST',
  body: {
    items: [{ slug: 'cap-toe-oxford', size: '9', quantity: 1, price: 1 }],
    customer: {
      email: 'buyer@example.com',
      firstName: 'Sam',
      lastName: 'Rivera',
      address1: 'Av. Corrientes 1234',
      address2: '',
      city: 'CABA',
      postalCode: '1043',
      country: 'Argentina',
    },
  },
});
check(checkoutResponse.status === 201, 'POST /api/checkout responds 201', checkoutResponse.body);
check(
  typeof checkoutResponse.body.initPoint === 'string' && checkoutResponse.body.initPoint.includes('mercadopago'),
  'returns the Mercado Pago checkout_url',
  checkoutResponse.body.initPoint,
);
check(checkoutResponse.body.mode === 'mercadopago', 'reports mercadopago mode');

const orderId = checkoutResponse.body.order?.id;
check(typeof orderId === 'string' && orderId.startsWith('SM-'), 'order id was generated');

const payload = mpState.payload;
check(!!payload, 'an order reached Mercado Pago');
check(payload.type === 'online', 'order type is online');
check(payload.processing_mode === 'manual', 'processing_mode is manual (Checkout Pro)');
check(typeof payload.total_amount === 'string', 'total_amount is a decimal string', payload.total_amount);
check(payload.items[0].unit_price === '210000.00', 'tampered client price is ignored (unit_price 210000.00)', payload.items[0]);
check(
  payload.items.every((item) => !('id' in item)),
  'items omit the `id` field the Orders API rejects',
  payload.items[0],
);
check(payload.external_reference === orderId, 'external_reference is the order id');
check(
  payload.config?.online?.success_url?.includes(`order=${orderId}`),
  'return URLs carry the order id',
  payload.config,
);
check(payload.config?.online?.auto_return === 'approved', 'auto_return is set for the HTTPS public URL');
check(payload.payer.email === 'buyer@example.com', 'payer email is forwarded');

const itemsSum = payload.items.reduce((sum, item) => sum + Number(item.unit_price) * item.quantity, 0);
check(
  itemsSum.toFixed(2) === payload.total_amount,
  'order items sum to total_amount',
  { itemsSum, total: payload.total_amount },
);

const idempotencyHeader = mpState.calls.find((entry) => entry.method === 'POST')?.headers['x-idempotency-key'];
check(idempotencyHeader === orderId, 'idempotency key is the order id');

console.log('\n— checkout: validation —');
const emptyBag = await call(base, '/api/checkout', { method: 'POST', body: { items: [], customer: {} } });
check(emptyBag.status === 400, 'empty bag is rejected', emptyBag.body);
const badEmail = await call(base, '/api/checkout', {
  method: 'POST',
  body: { items: [{ slug: 'court-high', size: '10', quantity: 1 }], customer: { email: 'nope' } },
});
check(badEmail.status === 400, 'invalid email is rejected');

console.log('\n— order lookup —');
const orderResponse = await call(base, `/api/orders/${orderId}`);
check(orderResponse.status === 200, 'GET /api/orders/:id responds 200');
check(orderResponse.body.order.status === 'pending', 'new order is pending');
check(orderResponse.body.order.payment.mpOrderId === mpState.orderId, 'order keeps the Mercado Pago id');
const missing = await call(base, '/api/orders/SM-DOESNOTEXIST');
check(missing.status === 404, 'unknown order responds 404');

console.log('\n— webhook: approved order —');
mpState.order = {
  ...mpState.order,
  status: 'processed',
  status_detail: 'accredited',
  total_paid_amount: mpState.order.total_amount,
  last_updated_date: '2026-12-07T18:00:00.000Z',
  transactions: {
    payments: [
      {
        id: 'PAY01',
        status: 'processed',
        status_detail: 'accredited',
        amount: mpState.order.total_amount,
        reference: { id: '183961436800' },
        payment_method: { id: 'visa', type: 'credit_card', installments: 3 },
      },
    ],
  },
};

const webhook = await call(base, `/api/webhooks/mercadopago?data.id=${mpState.orderId}&type=order`, {
  method: 'POST',
  headers: { 'x-signature': signer(mpState.orderId, 'req-webhook'), 'x-request-id': 'req-webhook' },
  body: { action: 'order.processed', type: 'order', data: { id: mpState.orderId } },
});
check(webhook.status === 200, 'valid webhook responds 200', webhook.body);

const afterPayment = await call(base, `/api/orders/${orderId}`);
check(afterPayment.body.order.status === 'paid', 'order becomes paid');
check(afterPayment.body.order.payment.methodId === 'visa', 'payment method is stored');
check(afterPayment.body.order.payment.installments === 3, 'installments are stored');
check(afterPayment.body.order.payment.paymentId === '183961436800', 'payment reference is stored');
check(afterPayment.body.order.payment.statusDetail === 'accredited', 'status detail is stored');

const replay = await call(base, `/api/webhooks/mercadopago?data.id=${mpState.orderId}&type=order`, {
  method: 'POST',
  headers: { 'x-signature': signer(mpState.orderId, 'req-webhook'), 'x-request-id': 'req-webhook' },
  body: { action: 'order.processed', type: 'order', data: { id: mpState.orderId } },
});
check(replay.status === 200, 'replayed webhook responds 200 (idempotent)');
check((await call(base, `/api/orders/${orderId}`)).body.order.status === 'paid', 'order stays paid');

console.log('\n— webhook: security and ordering —');
const forged = await call(base, `/api/webhooks/mercadopago?data.id=${mpState.orderId}&type=order`, {
  method: 'POST',
  headers: { 'x-signature': `ts=${Date.now()},v1=${'0'.repeat(64)}`, 'x-request-id': 'req-webhook' },
  body: { type: 'order', data: { id: mpState.orderId } },
});
check(forged.status === 401, 'forged signature responds 401');

const unsigned = await call(base, `/api/webhooks/mercadopago?data.id=${mpState.orderId}&type=order`, {
  method: 'POST',
  body: { type: 'order', data: { id: mpState.orderId } },
});
check(unsigned.status === 401, 'unsigned notification responds 401');

mpState.order = { ...mpState.order, status: 'created', status_detail: 'created' };
const latePending = await call(base, `/api/webhooks/mercadopago?data.id=${mpState.orderId}&type=order`, {
  method: 'POST',
  headers: { 'x-signature': signer(mpState.orderId, 'req-webhook'), 'x-request-id': 'req-webhook' },
  body: { type: 'order', data: { id: mpState.orderId } },
});
check(latePending.status === 200, 'late pending webhook is acknowledged');
check((await call(base, `/api/orders/${orderId}`)).body.order.status === 'paid', 'a late pending does not downgrade a paid order');

mpState.order = { ...mpState.order, id: 'ORDUNKNOWN', external_reference: 'SM-UNKNOWN', status: 'processed', status_detail: 'accredited' };
const unmatched = await call(base, '/api/webhooks/mercadopago?data.id=ORDUNKNOWN&type=order', {
  method: 'POST',
  headers: { 'x-signature': signer('ORDUNKNOWN', 'req-unknown'), 'x-request-id': 'req-unknown' },
  body: { type: 'order', data: { id: 'ORDUNKNOWN' } },
});
check(unmatched.status === 200 && unmatched.body.unmatched === true, 'unknown orders are acknowledged without a match', unmatched.body);

const ignoredTopic = await call(base, '/api/webhooks/mercadopago?data.id=1&type=payment', {
  method: 'POST',
  headers: { 'x-signature': signer('1', 'req-topic'), 'x-request-id': 'req-topic' },
  body: { type: 'payment', data: { id: '1' } },
});
check(ignoredTopic.status === 200 && ignoredTopic.body.ignored === 'payment', 'other topics are ignored');

console.log('\n— demo mode —');
const demoConfig = makeConfig({ mode: 'demo', mercadopago: { ...config.mercadopago, accessToken: '' } });
const demoApi = createApi({ config: demoConfig, store, catalog, rates, analytics, admin, logger });
const demoServer = createServer(async (req, res) => {
  if (await demoApi.handle(req, res)) return;
  res.writeHead(404).end();
});
const demoPort = await listen(demoServer);
const demoBase = `http://127.0.0.1:${demoPort}`;
const demoConfigResponse = await call(demoBase, '/api/config');
check(demoConfigResponse.body.mode === 'demo', 'demo mode is reported');
check(demoConfigResponse.body.publicKey === null, 'no public key in demo mode');
const demoCheckout = await call(demoBase, '/api/checkout', {
  method: 'POST',
  body: { items: [{ slug: 'canvas-low', size: '8', quantity: 2 }], customer: { email: 'a@b.co', firstName: 'A', lastName: 'B', address1: 'Calle 1', city: 'CABA', postalCode: '1000', country: 'Argentina' } },
});
check(demoCheckout.status === 201 && demoCheckout.body.mode === 'demo', 'demo checkout creates an order without a provider');
check(
  demoCheckout.body.order.subtotal === 150 && demoCheckout.body.order.totalUsd === 162,
  'demo order totals are computed from the catalog (150 + 8% tax)',
  { subtotal: demoCheckout.body.order.subtotal, total: demoCheckout.body.order.totalUsd },
);
const demoWebhook = await call(demoBase, '/api/webhooks/mercadopago?data.id=1', {
  method: 'POST',
  body: { type: 'order' },
});
check(demoWebhook.status === 404, 'webhooks are disabled in demo mode');

console.log('\n— buildOrder contract —');
const sample = buildOrder(
  {
    id: 'SM-TEST123',
    items: [
      { slug: 'cap-toe-oxford', size: '9', name: 'Cap-Toe Oxford', colorway: 'Chestnut', quantity: 1, unitPriceArs: 252000 },
    ],
    shippingArs: 0,
    taxArs: 20160,
    customer: { email: 'buyer@example.com' },
  },
  config,
  'https://shop.example.com',
);
check(sample.total_amount === '272160.00', 'total_amount includes tax and shipping', sample.total_amount);
check(
  sample.items.reduce((sum, item) => sum + Number(item.unit_price) * item.quantity, 0).toFixed(2) === sample.total_amount,
  'buildOrder items always sum to total_amount',
);

console.log('\n— rate limiting —');
let sawTooMany = false;
for (let i = 0; i < 20; i += 1) {
  const response = await call(base, '/api/checkout', {
    method: 'POST',
    body: { items: [{ slug: 'canvas-low', size: '8', quantity: 1 }], customer: { email: 'a@b.co', firstName: 'A', lastName: 'B', address1: 'Calle 1', city: 'CABA', postalCode: '1000', country: 'Argentina' } },
  });
  if (response.status === 429) sawTooMany = true;
}
check(sawTooMany, 'repeated checkouts are rate limited (429)');

/* --------------------------------- cleanup -------------------------------- */

app.close();
demoServer.close();
fakeMp.close();
if (existsSync(ORDERS_FILE)) rmSync(ORDERS_FILE);

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'} — ${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
