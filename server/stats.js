/**
 * Métricas del panel.
 *
 * Todo se calcula a partir de las órdenes reales (`data/orders.json`) y de los
 * contadores diarios de tráfico. Nada de números inventados: si un dato no se
 * mide, se devuelve `null` y la UI lo muestra como "—".
 */

/** @param {Date} date */
export function dayKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** @param {string} iso */
function parseDate(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** @param {any} order */
export function orderRevenueArs(order) {
  if (Number.isFinite(order?.totalArs) && order.totalArs > 0) return Number(order.totalArs);
  const usd = Number(order?.totalUsd ?? order?.total ?? 0);
  const rate = Number(order?.usdArsRate ?? order?.exchangeRate ?? 0) || 1;
  return Math.round(usd * rate);
}

/** @param {any} order */
function fulfillmentStatus(order) {
  return order?.fulfillment?.status ?? 'pending';
}

const SHIPPED = new Set(['shipped', 'delivered', 'cancelled']);

/**
 * @param {any[]} orders
 * @param {{ days?: number, now?: Date, traffic?: Record<string, number> }} [options]
 */
export function buildOverview(orders, { days = 30, now = new Date(), traffic = {} } = {}) {
  const span = Math.min(Math.max(1, Math.floor(days)), 365);
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const from = new Date(to.getFullYear(), to.getMonth(), to.getDate() - (span - 1), 0, 0, 0, 0);

  const inRange = orders.filter((order) => {
    const created = parseDate(order?.createdAt);
    return created ? created >= from && created <= to : false;
  });

  const paid = inRange.filter((order) => order.status === 'paid');
  const revenueArs = paid.reduce((sum, order) => sum + orderRevenueArs(order), 0);
  const unitsSold = paid.reduce(
    (sum, order) => sum + (order.items ?? []).reduce((inner, item) => inner + (Number(item.quantity) || 0), 0),
    0,
  );

  const statusCounts = inRange.reduce((acc, order) => {
    const key = String(order.status ?? 'unknown');
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, /** @type {Record<string, number>} */ ({}));

  // Serie diaria (para el gráfico).
  /** @type {Map<string, { date: string, revenueArs: number, orders: number, paidOrders: number }>} */
  const byDay = new Map();
  for (let index = 0; index < span; index += 1) {
    const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + index);
    byDay.set(dayKey(date), { date: dayKey(date), revenueArs: 0, orders: 0, paidOrders: 0 });
  }
  for (const order of inRange) {
    const created = parseDate(order.createdAt);
    if (!created) continue;
    const bucket = byDay.get(dayKey(created));
    if (!bucket) continue;
    bucket.orders += 1;
    if (order.status === 'paid') {
      bucket.paidOrders += 1;
      bucket.revenueArs += orderRevenueArs(order);
    }
  }

  // Productos más vendidos (sólo pagados).
  /** @type {Map<string, { slug: string, name: string, units: number, revenueArs: number }>} */
  const productMap = new Map();
  for (const order of paid) {
    for (const item of order.items ?? []) {
      const key = String(item.slug ?? item.name ?? 'unknown');
      const entry = productMap.get(key) ?? {
        slug: String(item.slug ?? ''),
        name: String(item.name ?? 'Producto'),
        units: 0,
        revenueArs: 0,
      };
      entry.units += Number(item.quantity) || 0;
      entry.revenueArs += (Number(item.unitPriceArs) || 0) * (Number(item.quantity) || 0);
      productMap.set(key, entry);
    }
  }
  const topProducts = [...productMap.values()].sort((a, b) => b.revenueArs - a.revenueArs).slice(0, 6);

  // Mix de medios de pago.
  /** @type {Map<string, number>} */
  const methodMap = new Map();
  for (const order of paid) {
    const method = String(order.payment?.methodType ?? order.payment?.provider ?? 'otro');
    methodMap.set(method, (methodMap.get(method) ?? 0) + 1);
  }
  const paymentMix = [...methodMap.entries()]
    .map(([method, count]) => ({ method, orders: count, share: paid.length > 0 ? count / paid.length : 0 }))
    .sort((a, b) => b.orders - a.orders);

  const pendingShipments = paid.filter((order) => !SHIPPED.has(fulfillmentStatus(order))).length;

  const checkoutStarts = Number(traffic['checkout:start'] ?? 0);
  const visits = Number(traffic['view:home'] ?? 0);

  return {
    range: { days: span, from: from.toISOString(), to: to.toISOString() },
    kpis: {
      revenueArs,
      orders: inRange.length,
      paidOrders: paid.length,
      avgOrderArs: paid.length > 0 ? Math.round(revenueArs / paid.length) : null,
      unitsSold,
      pendingShipments,
      rejected: statusCounts.rejected ?? 0,
      pending: statusCounts.pending ?? 0,
      conversionFromCheckout: checkoutStarts > 0 ? inRange.length / checkoutStarts : null,
      conversionFromVisits: visits > 0 ? inRange.length / visits : null,
    },
    series: [...byDay.values()],
    topProducts,
    paymentMix,
    statusCounts,
    traffic: {
      visits,
      productViews: Number(traffic['view:product'] ?? 0),
      checkoutStarts,
    },
  };
}

/**
 * Clientes agregados a partir de las órdenes.
 * @param {any[]} orders
 */
export function buildCustomers(orders) {
  /** @type {Map<string, any>} */
  const byEmail = new Map();

  for (const order of orders) {
    const email = String(order?.customer?.email ?? '').toLowerCase().trim();
    if (!email) continue;

    const entry =
      byEmail.get(email) ??
      {
        email,
        name: [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' ').trim(),
        city: order.customer?.city ?? '',
        country: order.customer?.country ?? '',
        orders: 0,
        paidOrders: 0,
        revenueArs: 0,
        lastOrderAt: null,
        firstOrderAt: null,
      };

    entry.orders += 1;
    if (order.status === 'paid') {
      entry.paidOrders += 1;
      entry.revenueArs += orderRevenueArs(order);
    }

    const created = order.createdAt ?? null;
    if (created) {
      if (!entry.lastOrderAt || created > entry.lastOrderAt) entry.lastOrderAt = created;
      if (!entry.firstOrderAt || created < entry.firstOrderAt) entry.firstOrderAt = created;
    }
    if (!entry.name && order.customer?.firstName) {
      entry.name = [order.customer.firstName, order.customer.lastName].filter(Boolean).join(' ');
    }

    byEmail.set(email, entry);
  }

  return [...byEmail.values()].sort((a, b) => b.revenueArs - a.revenueArs || String(b.lastOrderAt).localeCompare(String(a.lastOrderAt)));
}
