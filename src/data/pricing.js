import { shop } from './shop.js';
import { totalsFor } from '../lib/format.js';

/**
 * Single source of truth for order pricing, shared by the browser and the server.
 *
 * The bag is re-priced from the catalog on every request: the client only says
 * *what* it wants, never *how much it costs*. The catalog is passed in (the
 * server reads its JSON store, the browser uses the one fetched from the API).
 *
 * Amounts exist in two currencies at once:
 *   - USD is the catalog currency (the store's design and its price list).
 *   - ARS is what Mercado Pago charges in Argentina, converted per line at the
 *     Binance P2P rate. ARS has no decimals in Mercado Pago, so each line is
 *     rounded before summing.
 */

/**
 * @param {Array<{ slug: string, size: string, quantity?: number }>} rawItems
 * @param {{ products: any[], usdArsRate?: number, maxLines?: number }} options
 */
export function priceLines(rawItems, { products, usdArsRate = 1200, maxLines = 20 }) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) throw new Error('El carrito está vacío');
  if (rawItems.length > maxLines) throw new Error('Hay demasiados productos en el carrito');
  if (!Array.isArray(products)) throw new Error('El catálogo no está disponible');

  /** @type {Map<string, { product: any, size: string, quantity: number }>} */
  const lines = new Map();

  for (const raw of rawItems) {
    const slug = typeof raw?.slug === 'string' ? raw.slug : '';
    const size = typeof raw?.size === 'string' ? String(raw.size).trim() : '';
    const product = products.find((candidate) => candidate.slug === slug);
    if (!product) throw new Error(`Producto desconocido: ${slug || '(sin slug)'}`);
    if (!Array.isArray(product.sizes) || !product.sizes.includes(size)) {
      throw new Error(`El talle "${size}" no existe para ${product.name}`);
    }

    const quantity = Math.trunc(Number(raw?.quantity ?? 1));
    if (!Number.isFinite(quantity) || quantity < 1) throw new Error('Cantidad inválida');

    const key = `${slug}|${size}`;
    const existing = lines.get(key);
    lines.set(key, {
      product,
      size,
      quantity: Math.min(shop.maxQuantityPerLine, (existing?.quantity ?? 0) + quantity),
    });
  }

  const items = [...lines.values()].map(({ product, size, quantity }) => ({
    productId: product.id,
    slug: product.slug,
    name: product.name,
    colorway: product.colorway,
    image: product.image,
    size,
    quantity,
    unitPriceUsd: product.price,
    unitPriceArs: Math.round(product.price * usdArsRate),
  }));

  const subtotal = Math.round(items.reduce((sum, item) => sum + item.unitPriceUsd * item.quantity, 0) * 100) / 100;
  const totals = totalsFor(subtotal);
  const subtotalArs = items.reduce((sum, item) => sum + item.unitPriceArs * item.quantity, 0);
  const shippingArs = Math.round(totals.shipping * usdArsRate);
  const taxArs = Math.round(totals.tax * usdArsRate);

  return {
    items,
    subtotal,
    shipping: totals.shipping,
    tax: totals.tax,
    totalUsd: totals.total,
    subtotalArs,
    shippingArs,
    taxArs,
    totalArs: subtotalArs + shippingArs + taxArs,
    usdArsRate,
  };
}
