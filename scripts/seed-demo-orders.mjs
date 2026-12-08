import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { existsSync, rmSync } from 'node:fs';
import { createOrderStore } from '../server/orders.js';
import { createCatalog } from '../server/catalog.js';
import { orderRevenueArs } from '../server/stats.js';

/**
 * Datos de demostración para el panel.
 *
 * Crea pedidos de ejemplo en `data/orders.json` para poder ver el dashboard con
 * contenido antes de tener ventas reales. Son pedidos **falsos**: borralos antes
 * de abrir la tienda al público.
 *
 *   node scripts/seed-demo-orders.mjs --reset
 *   node scripts/seed-demo-orders.mjs            # agrega sin borrar
 */

const ORDERS_FILE = join(process.cwd(), 'data', 'orders.json');
const CATALOG_FILE = join(process.cwd(), 'data', 'catalog.json');
const shouldReset = process.argv.includes('--reset');

if (shouldReset && existsSync(ORDERS_FILE)) {
  rmSync(ORDERS_FILE);
  console.log('órdenes anteriores borradas');
}

const catalog = createCatalog(CATALOG_FILE, { publicDir: join(process.cwd(), 'public'), logger: { log() {} } });
const products = catalog.list();
const store = createOrderStore(ORDERS_FILE);

if (products.length === 0) {
  console.error('El catálogo está vacío: no hay de dónde armar pedidos.');
  process.exit(1);
}

const RATE = 1750;

const BUYERS = [
  { email: 'sofia.ferreyra@gmail.com', firstName: 'Sofía', lastName: 'Ferreyra', address1: 'Av. Cabildo 2230', city: 'CABA', postalCode: '1428', country: 'Argentina' },
  { email: 'martin.dominguez@hotmail.com', firstName: 'Martín', lastName: 'Domínguez', address1: 'San Martín 745', city: 'Rosario', postalCode: '2000', country: 'Argentina' },
  { email: 'lucia.benitez@gmail.com', firstName: 'Lucía', lastName: 'Benítez', address1: '9 de Julio 1180', city: 'Mendoza', postalCode: '5500', country: 'Argentina' },
  { email: 'juanpablo.rios@gmail.com', firstName: 'Juan Pablo', lastName: 'Ríos', address1: 'Mitre 459', city: 'Mar del Plata', postalCode: '7600', country: 'Argentina' },
  { email: 'camila.sosa@outlook.com', firstName: 'Camila', lastName: 'Sosa', address1: 'Belgrano 210', city: 'Córdoba', postalCode: '5000', country: 'Argentina' },
  { email: 'nicolas.paz@gmail.com', firstName: 'Nicolás', lastName: 'Paz', address1: 'Rivadavia 3300', city: 'CABA', postalCode: '1204', country: 'Argentina' },
];

/** Plan: cuántos días atrás, estado, medio de pago, índices de producto. */
const PLAN = [
  { daysAgo: 0, status: 'paid', method: 'credit_card', installments: 3, items: [[4, '10', 1], [5, '9', 1]] },
  { daysAgo: 1, status: 'paid', method: 'credit_card', installments: 1, items: [[2, '9', 1]] },
  { daysAgo: 2, status: 'pending', method: 'ticket', installments: 1, items: [[0, '8', 1]] },
  { daysAgo: 3, status: 'paid', method: 'account_money', installments: 1, items: [[6, '10', 2]] },
  { daysAgo: 5, status: 'rejected', method: 'credit_card', installments: 1, items: [[3, '11', 1]] },
  { daysAgo: 6, status: 'paid', method: 'credit_card', installments: 6, items: [[1, '9', 1], [3, '10', 1]] },
  { daysAgo: 8, status: 'paid', method: 'ticket', installments: 1, items: [[5, '8', 2]] },
  { daysAgo: 11, status: 'paid', method: 'credit_card', installments: 1, items: [[4, '12', 1]] },
  { daysAgo: 14, status: 'paid', method: 'debit_card', installments: 1, items: [[0, '9', 1], [6, '9', 1]] },
  { daysAgo: 19, status: 'paid', method: 'credit_card', installments: 3, items: [[2, '10', 2]] },
];

let created = 0;

for (const [index, plan] of PLAN.entries()) {
  const buyer = BUYERS[index % BUYERS.length];
  const items = plan.items.map(([productIndex, size, quantity]) => {
    const product = products[productIndex % products.length];
    return {
      productId: product.id,
      slug: product.slug,
      name: product.name,
      colorway: product.colorway,
      image: product.image,
      size,
      quantity,
      unitPriceUsd: product.price,
      unitPriceArs: Math.round(product.price * RATE),
    };
  });

  const subtotalArs = items.reduce((sum, item) => sum + item.unitPriceArs * item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + item.unitPriceUsd * item.quantity, 0);
  const shipping = subtotal >= 150 ? 0 : 9;
  const tax = Math.round(subtotal * 0.08 * 100) / 100;
  const shippingArs = Math.round(shipping * RATE);
  const taxArs = Math.round(tax * RATE);
  const totalArs = subtotalArs + shippingArs + taxArs;

  const createdAt = new Date();
  createdAt.setDate(createdAt.getDate() - plan.daysAgo);
  createdAt.setHours(11 + ((index * 3) % 9), (index * 17) % 60, 0, 0);

  const order = await store.create({
    createdAt: createdAt.toISOString(),
    items,
    subtotal,
    shipping,
    tax,
    totalUsd: Math.round((subtotal + shipping + tax) * 100) / 100,
    subtotalArs,
    shippingArs,
    taxArs,
    totalArs,
    usdArsRate: RATE,
    rateSource: 'binance-p2p',
    currency: 'ARS',
    customer: buyer,
    payment: {
      provider: 'demo',
      methodType: plan.method,
      installments: plan.installments,
      statusDetail: plan.status === 'paid' ? 'accredited' : plan.status === 'rejected' ? 'cc_rejected_other_reason' : 'pending',
    },
  });

  if (plan.status === 'paid') {
    await store.applyPayment(order.id, {
      status: 'paid',
      payment: { provider: 'demo', methodType: plan.method, installments: plan.installments, statusDetail: 'accredited' },
    });
    if (plan.daysAgo >= 4) {
      await store.update(order.id, () => ({
        fulfillment: { status: 'shipped', tracking: `AR${String(100000 + index * 137).slice(0, 6)}`, updatedAt: new Date().toISOString() },
      }));
    }
  } else if (plan.status === 'rejected') {
    await store.applyPayment(order.id, {
      status: 'rejected',
      payment: { provider: 'demo', methodType: plan.method, statusDetail: 'cc_rejected_other_reason' },
    });
  }

  created += 1;
}

// Tráfico de demostración: sin visitas no hay conversión que mostrar.
if (shouldReset) {
  const days = {};
  for (let index = 0; index < 30; index += 1) {
    const date = new Date();
    date.setDate(date.getDate() - index);
    const key =
      date.getFullYear() +
      '-' +
      String(date.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(date.getDate()).padStart(2, '0');
    const visits = 28 + ((index * 13) % 46);
    const productViews = Math.round(visits * (0.35 + ((index % 5) * 0.03)));
    const checkoutStarts = Math.max(1, Math.round(visits * (0.09 + ((index % 4) * 0.015))));
    days[key] = { 'view:home': visits, 'view:product': productViews, 'checkout:start': checkoutStarts };
  }
  writeFileSync(join(process.cwd(), 'data', 'analytics.json'), JSON.stringify({ version: 1, days }));
  console.log('tráfico de demostración creado (30 días)');
}

const all = store.all();
const paid = all.filter((order) => order.status === 'paid');
const revenue = paid.reduce((sum, order) => sum + orderRevenueArs(order), 0);

console.log(`\n  ${created} pedidos de demostración creados`);
console.log(`  total en órdenes: ${all.length} · pagados: ${paid.length}`);
console.log(`  ingresos demo: $ ${revenue.toLocaleString('es-AR')}\n`);
console.log('  Son datos falsos. Borralos con: node scripts/seed-demo-orders.mjs --reset\n');
