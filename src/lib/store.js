import { shop } from '../data/shop.js';
import { totalsFor } from './format.js';

/** @typedef {{ id: string, productId: string, slug: string, name: string, size: string, price: number, image: string, quantity: number }} CartItem */

const listeners = new Set();

/** @param {unknown} item @returns {CartItem|null} */
function normalizeItem(item) {
  if (!item || typeof item !== 'object') return null;
  const raw = /** @type {Record<string, any>} */ (item);
  const name = typeof raw.name === 'string' ? raw.name : null;
  const price = Number(raw.price);
  const quantity = Math.floor(Number(raw.quantity));
  const size = typeof raw.size === 'string' ? raw.size : '';
  if (!name || !Number.isFinite(price) || !Number.isFinite(quantity) || quantity < 1) return null;

  // A bag saved by the reference storefront only has name/price/size/image; the
  // catalog knows the rest. `reconcile()` fills the gaps once the catalog loads.
  const productId = typeof raw.productId === 'string' ? raw.productId : '';
  const slug = typeof raw.slug === 'string' ? raw.slug : '';
  const image = typeof raw.image === 'string' && raw.image ? raw.image : '';
  const id = typeof raw.id === 'string' && raw.id ? raw.id : `${name}|${size}`;

  return {
    id,
    productId,
    slug,
    name,
    size,
    price,
    image,
    quantity: Math.min(shop.maxQuantityPerLine, quantity),
  };
}

/** @returns {CartItem[]} */
function readCart() {
  try {
    const raw = JSON.parse(localStorage.getItem(shop.bagStorageKey) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.map(normalizeItem).filter(Boolean).slice(0, 40);
  } catch {
    return [];
  }
}

/** @param {CartItem[]} items */
function writeCart(items) {
  try {
    localStorage.setItem(shop.bagStorageKey, JSON.stringify(items));
  } catch {
    /* storage can be unavailable (private mode, quota) — the UI still works in memory */
  }
  emit(items);
}

/** @param {CartItem[]} items */
function emit(items) {
  for (const listener of [...listeners]) listener(items);
}

let current = readCart();

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== shop.bagStorageKey) return;
    current = readCart();
    emit(current);
  });
}

export const cart = {
  /** @returns {CartItem[]} */
  items() {
    return current.slice();
  },

  /** @returns {number} */
  count() {
    return current.reduce((sum, item) => sum + item.quantity, 0);
  },

  /** @returns {number} */
  subtotal() {
    return Math.round(current.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100) / 100;
  },

  /** @returns {ReturnType<typeof totalsFor>} */
  totals() {
    return totalsFor(cart.subtotal());
  },

  /**
   * Add one pair. Same product + size increments the line (capped at the max
   * quantity per line, like the reference bag).
   * @param {{ id: string, slug: string, name: string, price: number, image: string, sizes?: string[] }} product
   * @param {string} size
   * @returns {CartItem}
   */
  add(product, size) {
    const id = `${product.name}|${size}`;
    const existing = current.find((item) => item.id === id);
    if (existing) {
      existing.quantity = Math.min(shop.maxQuantityPerLine, existing.quantity + 1);
    } else {
      current.push({
        id,
        productId: product.id,
        slug: product.slug,
        name: product.name,
        size,
        price: product.price,
        image: product.image,
        quantity: 1,
      });
    }
    const added = current.find((item) => item.id === id);
    writeCart(current);
    return added;
  },

  /**
   * @param {string} id
   * @param {number} quantity 0 removes the line
   */
  setQuantity(id, quantity) {
    const next = Math.max(0, Math.min(shop.maxQuantityPerLine, Math.floor(quantity)));
    current = current
      .map((item) => (item.id === id ? { ...item, quantity: next } : item))
      .filter((item) => item.quantity > 0);
    writeCart(current);
  },

  /** @param {string} id */
  remove(id) {
    current = current.filter((item) => item.id !== id);
    writeCart(current);
  },

  clear() {
    current = [];
    writeCart(current);
  },

  /**
   * Complete slugs/images for a bag saved before the catalog was editable.
   * @param {Array<{ name: string, id: string, slug: string, image: string }>} products
   */
  reconcile(products) {
    if (!Array.isArray(products) || products.length === 0) return;
    let changed = false;
    current = current.map((item) => {
      if (item.slug && item.image) return item;
      const match = products.find((product) => product.name === item.name);
      if (!match) return item;
      changed = true;
      return {
        ...item,
        productId: item.productId || match.id,
        slug: item.slug || match.slug,
        image: item.image || match.image,
      };
    });
    if (changed) writeCart(current);
  },

  /**
   * @param {(items: CartItem[]) => void} listener
   * @returns {() => void}
   */
  subscribe(listener) {
    listeners.add(listener);
    listener(current.slice());
    return () => listeners.delete(listener);
  },
};

/* -------------------------------- orders -------------------------------- */

/** @typedef {{ id: string, createdAt: string, items: CartItem[], subtotal: number, shipping: number, tax: number, total: number, customer: Record<string, string>, cardLast4: string }} Order */

/** @returns {Order[]} */
function readOrders() {
  try {
    const raw = JSON.parse(localStorage.getItem(shop.ordersStorageKey) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function orderId() {
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  const salt = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
  return `SM-${stamp}${salt}`;
}

export const orders = {
  /**
   * @param {{ items: CartItem[], customer: Record<string, string>, cardLast4: string, rate?: number }} payload
   * @returns {Order}
   */
  create(payload) {
    const totals = cart.totals();
    const rate = Number(payload.rate) || 0;
    const subtotalArs =
      rate > 0
        ? payload.items.reduce((sum, item) => sum + Math.round(item.price * rate) * item.quantity, 0)
        : 0;
    /** @type {Order} */
    const order = {
      id: orderId(),
      createdAt: new Date().toISOString(),
      items: payload.items,
      subtotal: totals.subtotal,
      shipping: totals.shipping,
      tax: totals.tax,
      total: totals.total,
      usdArsRate: rate,
      subtotalArs,
      shippingArs: rate > 0 ? Math.round(totals.shipping * rate) : 0,
      taxArs: rate > 0 ? Math.round(totals.tax * rate) : 0,
      totalArs: 0,
      customer: payload.customer,
      cardLast4: payload.cardLast4,
    };
    order.totalArs = order.subtotalArs + order.shippingArs + order.taxArs;
    const all = [order, ...readOrders()].slice(0, 50);
    try {
      localStorage.setItem(shop.ordersStorageKey, JSON.stringify(all));
    } catch {
      /* ignore */
    }
    return order;
  },

  /** @param {string} id @returns {Order|null} */
  find(id) {
    return readOrders().find((order) => order.id === id) ?? null;
  },

  /** @returns {Order[]} */
  all() {
    return readOrders();
  },
};

/* ------------------------------ preferences ----------------------------- */

export const prefs = {
  /** @returns {boolean} */
  readFx() {
    try {
      return localStorage.getItem(shop.fxStorageKey) !== 'off';
    } catch {
      return true;
    }
  },

  /** @param {boolean} enabled */
  writeFx(enabled) {
    try {
      localStorage.setItem(shop.fxStorageKey, enabled ? 'on' : 'off');
    } catch {
      /* ignore */
    }
  },
};
