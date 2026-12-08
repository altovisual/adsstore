import { createServer } from 'node:http';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createCatalog } from '../server/catalog.js';
import { createRateProvider, median, parseP2PPrices } from '../server/rates.js';
import { createAdminAuth } from '../server/auth.js';
import { createAdminApi } from '../server/admin.js';
import { createOrderStore } from '../server/orders.js';
import { createApi } from '../server/api.js';
import { createAnalytics } from '../server/analytics.js';
import { buildCustomers, buildOverview } from '../server/stats.js';
import { SECTION_IDS, findSection, productsForSection } from '../src/data/sections.js';

/**
 * Catálogo editable, cotización P2P y panel de administración.
 *
 *   node scripts/test-catalog.mjs
 */

let passed = 0;
let failed = 0;

/** @param {boolean} condition @param {string} label @param {unknown} [detail] */
function check(condition, label, detail) {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${label}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${label}${detail === undefined ? '' : ` → ${JSON.stringify(detail).slice(0, 300)}`}`);
  }
}

const CATALOG_FILE = join(process.cwd(), 'data', 'test-catalog-admin.json');
const ORDERS_FILE = join(process.cwd(), 'data', 'test-orders-admin.json');
const PUBLIC_DIR = join(process.cwd(), 'public');
const MEDIA_DIR = join(PUBLIC_DIR, 'media');

/** 1×1 PNG */
const PNG_1x1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

for (const file of [CATALOG_FILE, ORDERS_FILE]) if (existsSync(file)) rmSync(file);

/* -------------------------------- helpers --------------------------------- */

/** @param {number} port */
async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return /** @type {any} */ (server.address()).port;
}

/** @param {string} base @param {string} path @param {{ method?: string, body?: any, headers?: any }} [options] */
async function call(base, path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body && !(body instanceof Buffer) ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body instanceof Buffer ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text };
  }
  return { status: response.status, body: parsed, cookies: response.headers.getSetCookie?.() ?? [] };
}

/* ------------------------------- cotización -------------------------------- */

console.log('\n— cotización P2P —');
check(median([3, 1, 2]) === 2, 'median of odd list');
check(median([10, 2, 4, 8]) === 6, 'median of even list');
check(median([]) === null, 'median of empty list');
check(
  parseP2PPrices({ data: [{ adv: { price: '1750.50' } }, { adv: { price: '1743' } }, { adv: { price: 'x' } }] }).length === 2,
  'parseP2PPrices keeps only numeric prices',
);
check(parseP2PPrices({ data: [{ adv: { price: '12' } }] }).length === 0, 'implausible prices are dropped');

const fakeBinance = (prices) => async (_url, options) => {
  const body = JSON.parse(String(options.body));
  const list = body.tradeType === 'BUY' ? prices.buy : prices.sell;
  return {
    ok: true,
    json: async () => ({ success: true, data: list.map((price) => ({ adv: { price: String(price) } })) }),
  };
};

const buyRates = createRateProvider({
  fallback: 1000,
  source: 'buy',
  fetchImpl: /** @type {any} */ (fakeBinance({ buy: [1760, 1750, 1740], sell: [1700, 1701, 1702] })),
  logger: { log() {}, warn() {} },
});
const buyRate = await buyRates.resolve();
check(buyRate.rate === 1750, 'buy side takes the median of the BUY ads', buyRate);
check(buyRate.source === 'binance-p2p' && !buyRate.stale, 'fresh rate is not stale');

const midRates = createRateProvider({
  fallback: 1000,
  source: 'mid',
  fetchImpl: /** @type {any} */ (fakeBinance({ buy: [1800, 1800, 1800], sell: [1600, 1600, 1600] })),
  logger: { log() {}, warn() {} },
});
const midRate = await midRates.resolve();
check(midRate.rate === 1700, 'mid side averages buy and sell', midRate);

const failingRates = createRateProvider({
  fallback: 1234,
  fetchImpl: /** @type {any} */ (async () => ({ ok: false, status: 500 })),
  logger: { log() {}, warn() {} },
});
const failedRate = await failingRates.resolve();
check(failedRate.rate === 1234 && failedRate.stale, 'falls back to the configured rate when Binance fails', failedRate);

let calls = 0;
const countingRates = createRateProvider({
  fallback: 1000,
  fetchImpl: /** @type {any} */ (async (_url, options) => {
    calls += 1;
    const body = JSON.parse(String(options.body));
    return {
      ok: true,
      json: async () => ({ data: [{ adv: { price: body.tradeType === 'BUY' ? '1777' : '1700' } }] }),
    };
  }),
  logger: { log() {}, warn() {} },
});
await countingRates.resolve();
await countingRates.resolve();
await countingRates.resolve();
check(calls === 1, 'the rate is cached between calls', { calls });

/* --------------------------------- catálogo -------------------------------- */

console.log('\n— catálogo —');
const catalog = createCatalog(CATALOG_FILE, { publicDir: PUBLIC_DIR, logger: { log() {} } });
const seeded = catalog.list();
check(seeded.length === 7, 'seeds the seven original products', seeded.length);
check(seeded[0].width > 0 && seeded[0].height > 0, 'seeded products carry image dimensions', {
  width: seeded[0].width,
  height: seeded[0].height,
});

const created = await catalog.create(
  {
    name: 'Runner Azul',
    category: 'Sneakers',
    colorway: 'Azul / Blanco',
    price: 99,
    sizes: '7, 8, 9',
    blurb: 'Un runner liviano para todos los días.',
    image: '/media/volume-runner.png',
  },
  { imageDirs: { publicDir: PUBLIC_DIR } },
);
check(created.slug === 'runner-azul', 'slug is derived from the name', created.slug);
check(created.width === 1668 && created.height === 797, 'dimensions are measured from the file', {
  width: created.width,
  height: created.height,
});
check(created.active === true, 'new products are visible by default');

const duplicate = await catalog.create(
  { name: 'Runner Azul', price: 120, sizes: '9', image: '/media/canvas-low.png' },
  { imageDirs: { publicDir: PUBLIC_DIR } },
);
check(duplicate.slug === 'runner-azul-2', 'duplicate names get a suffixed slug', duplicate.slug);

let validationError = null;
try {
  await catalog.create({ name: 'X', price: 0, sizes: '', image: 'nope' }, { imageDirs: { publicDir: PUBLIC_DIR } });
} catch (error) {
  validationError = error;
}
check(Boolean(validationError?.fields?.price), 'price must be positive', validationError?.fields);
check(Boolean(validationError?.fields?.image), 'image must be a path or https URL', validationError?.fields);
check(Boolean(validationError?.fields?.sizes), 'at least one size is required', validationError?.fields);

const updated = await catalog.update(
  created.id,
  { name: 'Runner Azul Pro', price: 129, active: false },
  { imageDirs: { publicDir: PUBLIC_DIR } },
);
check(updated.name === 'Runner Azul Pro' && updated.price === 129, 'update changes the fields', updated);
check(
  updated.slug === 'runner-azul',
  'slug stays stable when the name changes (shared links keep working)',
  updated.slug,
);
const reslugged = await catalog.update(
  created.id,
  { slug: 'runner-azul-pro' },
  { imageDirs: { publicDir: PUBLIC_DIR } },
);
check(reslugged.slug === 'runner-azul-pro', 'a slug can be changed explicitly', reslugged.slug);
check(catalog.list().every((product) => product.id !== created.id), 'inactive products leave the public list');
check(catalog.listAll().some((product) => product.id === created.id), 'inactive products stay in the admin list');

const reloaded = createCatalog(CATALOG_FILE, { publicDir: PUBLIC_DIR, logger: { log() {} } });
check(
  reloaded.listAll().some((product) => product.name === 'Runner Azul Pro'),
  'changes survive a reload (persisted to disk)',
);

await catalog.remove(created.id);
check(!catalog.listAll().some((product) => product.id === created.id), 'remove deletes the product');

let missingDelete = null;
try {
  await catalog.remove('p_nope');
} catch (error) {
  missingDelete = error;
}
check(Boolean(missingDelete), 'deleting an unknown product throws');

/* ---------------------------------- admin ---------------------------------- */

console.log('\n— admin —');
const PASSWORD = 'super-secret-admin';
const auth = createAdminAuth({ password: PASSWORD, secret: '' });
check(auth.enabled, 'admin is enabled with a password');
check(!auth.checkPassword('wrong'), 'wrong password is rejected');
check(auth.checkPassword(PASSWORD), 'right password is accepted');

const rates = {
  get: () => ({ rate: 1750.65, source: 'binance-p2p', fetchedAt: new Date().toISOString(), stale: false }),
  resolve: async () => ({ rate: 1750.65, source: 'binance-p2p', fetchedAt: new Date().toISOString(), stale: false }),
  forceRefresh: async () => ({ rate: 1760, source: 'binance-p2p', fetchedAt: new Date().toISOString(), stale: false }),
};

const appConfig = {
  mode: 'demo',
  publicUrl: '',
  usdArsRate: 1200,
  currency: 'ARS',
  ordersFile: ORDERS_FILE,
  catalogFile: CATALOG_FILE,
  publicDir: PUBLIC_DIR,
  mediaDir: MEDIA_DIR,
  admin: { password: PASSWORD, secret: '' },
  p2p: { enabled: false, source: 'buy', ttlMs: 300000 },
  mercadopago: { accessToken: '', publicKey: '', webhookSecret: '', apiBase: 'https://api.mercadopago.com' },
  warnings: [],
};

const store = createOrderStore(ORDERS_FILE);
const analytics = createAnalytics(join(process.cwd(), 'data', 'test-analytics.json'));
const adminApi = createAdminApi({
  config: appConfig,
  catalog,
  rates,
  auth,
  store,
  analytics,
  logger: { log() {}, warn() {}, error() {} },
});
const api = createApi({
  config: appConfig,
  store,
  catalog,
  rates,
  analytics,
  admin: adminApi,
  logger: { log() {}, warn() {}, error() {} },
});

const server = createServer(async (req, res) => {
  if (await api.handle(req, res)) return;
  res.writeHead(404).end();
});
const port = await listen(server);
const base = `http://127.0.0.1:${port}`;

const anon = await call(base, '/api/admin/products');
check(anon.status === 401, 'admin endpoints require a session', anon.status);

const wrongLogin = await call(base, '/api/admin/login', { method: 'POST', body: { password: 'nope' } });
check(wrongLogin.status === 401, 'wrong password → 401');

const login = await call(base, '/api/admin/login', { method: 'POST', body: { password: PASSWORD } });
check(login.status === 200, 'right password → 200');
const cookie = (login.cookies[0] ?? '').split(';')[0];
check(cookie.startsWith('solemate_admin='), 'sets the session cookie', login.cookies[0]?.slice(0, 40));

const session = await call(base, '/api/admin/session', { headers: { cookie } });
check(session.body.authenticated === true, 'session endpoint reports the login');

const list = await call(base, '/api/admin/products', { headers: { cookie } });
check(list.status === 200 && Array.isArray(list.body.products), 'admin can list products');

const createAdmin = await call(base, '/api/admin/products', {
  method: 'POST',
  headers: { cookie },
  body: { name: 'Bota Nueva', price: 200, sizes: '9, 10', image: '/media/work-boot.png', blurb: 'Cuero.' },
});
check(createAdmin.status === 201, 'admin can create a product', createAdmin.body);

const newId = createAdmin.body.product?.id;
const patchAdmin = await call(base, `/api/admin/products/${newId}`, {
  method: 'PATCH',
  headers: { cookie },
  body: { price: 220 },
});
check(patchAdmin.status === 200 && patchAdmin.body.product.price === 220, 'admin can edit a product');

const csrf = await call(base, `/api/admin/products/${newId}`, {
  method: 'PATCH',
  headers: { cookie, 'sec-fetch-site': 'cross-site' },
  body: { price: 1 },
});
check(csrf.status === 403, 'cross-site mutation is blocked (CSRF)', csrf.status);

const upload = await call(base, '/api/admin/upload?slug=bota-nueva', {
  method: 'POST',
  headers: { cookie, 'content-type': 'image/png' },
  body: PNG_1x1,
});
check(upload.status === 201, 'image upload works', upload.body);
check(upload.body.width === 1 && upload.body.height === 1, 'upload reports the measured size', upload.body);
check(String(upload.body.path).startsWith('/media/'), 'upload returns a public media path', upload.body.path);

const badUpload = await call(base, '/api/admin/upload', {
  method: 'POST',
  headers: { cookie, 'content-type': 'image/png' },
  body: Buffer.from('<html>not an image</html>'),
});
check(badUpload.status === 400, 'non-image bytes are rejected', badUpload.body);

const rateRefresh = await call(base, '/api/admin/rates/refresh', { method: 'POST', headers: { cookie } });
check(rateRefresh.status === 200 && rateRefresh.body.rate.rate === 1760, 'admin can refresh the rate');

const removeAdmin = await call(base, `/api/admin/products/${newId}`, { method: 'DELETE', headers: { cookie } });
check(removeAdmin.status === 200, 'admin can delete a product');

const logout = await call(base, '/api/admin/logout', { method: 'POST', headers: { cookie } });
check(logout.status === 200, 'logout responds 200');

/* --------------------------------- métricas -------------------------------- */

console.log('\n— métricas —');

const now = new Date();
/** @param {number} daysAgo */
const daysAgoIso = (daysAgo) => {
  const date = new Date(now);
  date.setDate(date.getDate() - daysAgo);
  return date.toISOString();
};

const fixture = [
  {
    id: 'A',
    status: 'paid',
    createdAt: daysAgoIso(0),
    totalArs: 100000,
    items: [{ slug: 'a', name: 'A', quantity: 2, unitPriceArs: 50000 }],
    customer: { email: 'x@y.com', firstName: 'X', lastName: 'Y', city: 'CABA', country: 'AR' },
    payment: { methodType: 'credit_card' },
  },
  {
    id: 'B',
    status: 'paid',
    createdAt: daysAgoIso(1),
    totalArs: 60000,
    items: [{ slug: 'b', name: 'B', quantity: 1, unitPriceArs: 60000 }],
    customer: { email: 'x@y.com' },
    payment: { methodType: 'credit_card' },
  },
  { id: 'C', status: 'pending', createdAt: daysAgoIso(2), totalArs: 40000, items: [], customer: { email: 'z@w.com' }, payment: {} },
  { id: 'D', status: 'rejected', createdAt: daysAgoIso(2), totalArs: 20000, items: [], customer: { email: 'z@w.com' }, payment: {} },
  // fuera de la ventana de 30 días
  { id: 'E', status: 'paid', createdAt: daysAgoIso(40), totalArs: 999999, items: [], customer: { email: 'old@y.com' }, payment: {} },
];

const overview = buildOverview(fixture, {
  days: 30,
  now,
  traffic: { 'checkout:start': 10, 'view:home': 100 },
});
check(overview.kpis.revenueArs === 160000, 'revenue counts only paid orders inside the range', overview.kpis.revenueArs);
check(overview.kpis.orders === 4, 'orders inside the range', overview.kpis.orders);
check(overview.kpis.paidOrders === 2, 'paid orders inside the range');
check(overview.kpis.avgOrderArs === 80000, 'average ticket');
check(overview.kpis.unitsSold === 3, 'units sold');
check(overview.series.length === 30, 'the series has one point per day', overview.series.length);
check(overview.topProducts[0].slug === 'a', 'top product by revenue', overview.topProducts[0]);
check(
  overview.paymentMix[0].method === 'credit_card' && Math.round(overview.paymentMix[0].share * 100) === 100,
  'payment mix',
  overview.paymentMix,
);
check(Math.abs(overview.kpis.conversionFromCheckout - 0.4) < 1e-9, 'conversion from checkout starts', overview.kpis.conversionFromCheckout);
check(overview.kpis.pendingShipments === 2, 'paid orders pending shipment', overview.kpis.pendingShipments);

const customersAgg = buildCustomers(fixture);
const repeatCustomer = customersAgg.find((customer) => customer.email === 'x@y.com');
check(
  repeatCustomer?.orders === 2 && repeatCustomer?.paidOrders === 2,
  'customers aggregate by email (all history, not just the range)',
  repeatCustomer,
);
check(repeatCustomer?.revenueArs === 160000, 'customer revenue counts paid orders only');
check(customersAgg[0].revenueArs >= repeatCustomer.revenueArs, 'customers are ranked by revenue');

console.log('\n— secciones —');

check(SECTION_IDS.length === 4, 'there are four sections', SECTION_IDS);
check(findSection('hoodies')?.label === 'Hoodies', 'sections resolve by id');
check(findSection('nope') === null, 'unknown section is null');

const seededProducts = catalog.list();
const sneakers = productsForSection(seededProducts, 'zapatillas');
check(
  sneakers.length > 0 && sneakers.every((product) => product.sections.includes('zapatillas')),
  'footwear filters into zapatillas',
  sneakers.length,
);
check(productsForSection(seededProducts, 'tech').length === 0, 'other sections start empty');
check(
  productsForSection(seededProducts, null).length === seededProducts.length,
  'no section means the whole catalogue',
);

const duo = await catalog.create(
  {
    name: 'Buzo Test',
    price: 90,
    sizes: 'M, L',
    image: '/media/penny-loafer.png',
    sections: ['tech', 'hoodies'],
  },
  { imageDirs: { publicDir: PUBLIC_DIR } },
);
check(
  productsForSection(catalog.list(), 'tech').length === 1 &&
    productsForSection(catalog.list(), 'hoodies').length === 1,
  'one product can live in two sections',
);
await catalog.remove(duo.id);

const sectioned = await catalog.create(
  {
    name: 'Remera Test',
    price: 40,
    sizes: 'S, M',
    image: '/media/penny-loafer.png',
    sections: ['remeras', 'inventada'],
  },
  { imageDirs: { publicDir: PUBLIC_DIR } },
);
check(
  JSON.stringify(sectioned.sections) === JSON.stringify(['remeras']),
  'unknown sections are dropped on save',
  sectioned.sections,
);
await catalog.remove(sectioned.id);

console.log('\n— panel: pedidos y tráfico —');

const adminLoginAgain = await call(base, '/api/admin/login', { method: 'POST', body: { password: PASSWORD } });
const sessionCookie = (adminLoginAgain.cookies[0] ?? '').split(';')[0];

const panelOrder = await store.create({
  items: [{ slug: 'cap-toe-oxford', name: 'Cap-Toe Oxford', quantity: 1, unitPriceUsd: 210, unitPriceArs: 367500 }],
  subtotal: 210,
  shipping: 0,
  tax: 16.8,
  totalUsd: 226.8,
  subtotalArs: 367500,
  shippingArs: 0,
  taxArs: 29400,
  totalArs: 396900,
  usdArsRate: 1750,
  currency: 'ARS',
  customer: { email: 'cliente@ejemplo.com', firstName: 'Ana', lastName: 'Paz', city: 'CABA', country: 'Argentina' },
  payment: { provider: 'demo', methodType: 'credit_card' },
});
await store.applyPayment(panelOrder.id, { status: 'paid', payment: { provider: 'demo', methodType: 'credit_card', statusDetail: 'accredited' } });

const overviewHttp = await call(base, '/api/admin/overview?days=30', { headers: { cookie: sessionCookie } });
check(overviewHttp.status === 200, 'GET /api/admin/overview responds 200');
check(overviewHttp.body.kpis.paidOrders === 1, 'overview counts the paid order', overviewHttp.body.kpis);
check(overviewHttp.body.kpis.revenueArs === 396900, 'overview revenue in ARS', overviewHttp.body.kpis.revenueArs);
check(overviewHttp.body.kpis.pendingShipments === 1, 'overview flags the pending shipment');

const ordersHttp = await call(base, '/api/admin/orders?status=paid', { headers: { cookie: sessionCookie } });
check(ordersHttp.status === 200 && ordersHttp.body.orders.length === 1, 'admin can list paid orders', ordersHttp.body.orders?.length);
check(ordersHttp.body.orders[0].customer.email === 'cliente@ejemplo.com', 'order carries the customer');

const shipUpdate = await call(base, `/api/admin/orders/${panelOrder.id}`, {
  method: 'PATCH',
  headers: { cookie: sessionCookie },
  body: { fulfillment: { status: 'shipped', tracking: 'AR123456789' } },
});
check(shipUpdate.status === 200, 'admin can set the shipment status', shipUpdate.body);
check(shipUpdate.body.order.fulfillment.tracking === 'AR123456789', 'tracking is stored');

const badShip = await call(base, `/api/admin/orders/${panelOrder.id}`, {
  method: 'PATCH',
  headers: { cookie: sessionCookie },
  body: { fulfillment: { status: 'volando' } },
});
check(badShip.status === 400, 'invalid shipment status is rejected', badShip.status);

const afterShip = await call(base, '/api/admin/overview?days=30', { headers: { cookie: sessionCookie } });
check(afterShip.body.kpis.pendingShipments === 0, 'a shipped order leaves the pending list');

const customersHttp = await call(base, '/api/admin/customers', { headers: { cookie: sessionCookie } });
check(
  customersHttp.status === 200 && customersHttp.body.customers[0].email === 'cliente@ejemplo.com',
  'admin can list customers',
  customersHttp.body.customers?.[0]?.email,
);

const track = await call(base, '/api/track', { method: 'POST', body: { event: 'checkout:start' } });
check(track.status === 204, 'tracking endpoint answers 204');
const trackedOverview = await call(base, '/api/admin/overview?days=30', { headers: { cookie: sessionCookie } });
check(trackedOverview.body.traffic.checkoutStarts === 1, 'the tracked event reaches the funnel', trackedOverview.body.traffic);

const unknownTrack = await call(base, '/api/track', { method: 'POST', body: { event: 'hack:everything' } });
check(unknownTrack.status === 204, 'unknown events are ignored quietly');

/* --------------------------------- limpieza -------------------------------- */

server.close();
if (existsSync(CATALOG_FILE)) rmSync(CATALOG_FILE);
if (existsSync(ORDERS_FILE)) rmSync(ORDERS_FILE);
const ANALYTICS_FILE = join(process.cwd(), 'data', 'test-analytics.json');
if (existsSync(ANALYTICS_FILE)) rmSync(ANALYTICS_FILE);
if (upload.body?.path) {
  const file = join(PUBLIC_DIR, upload.body.path);
  if (existsSync(file)) rmSync(file);
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'} — ${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
