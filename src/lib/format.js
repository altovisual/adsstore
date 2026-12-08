import { shop } from '../data/shop.js';

/**
 * Storefront money format: `$145`, `$1,290`, `$11.60`.
 * @param {number} amount @param {string} [currency]
 */
export function money(amount, currency = shop.currency) {
  const value = Math.round((Number(amount) || 0) * 100) / 100;
  const [whole, cents] = Math.abs(value).toFixed(2).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = value < 0 ? '-' : '';
  return `${sign}${currency}${grouped}${cents === '00' ? '' : `.${cents}`}`;
}

/**
 * Cart totals. Shipping is free from the threshold, tax is a flat rate on goods.
 * @param {number} subtotal
 */
export function totalsFor(subtotal) {
  const goods = Math.round((Number(subtotal) || 0) * 100) / 100;
  const shipping = goods <= 0 || goods >= shop.freeShippingOver ? 0 : shop.shippingFlat;
  const tax = Math.round(goods * shop.taxRate * 100) / 100;
  const total = Math.round((goods + shipping + tax) * 100) / 100;
  return { subtotal: goods, shipping, tax, total };
}

/** @param {string} iso */
export function formatDate(iso) {
  const date = new Date(iso);
  return new Intl.DateTimeFormat('es-AR', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

/**
 * Argentine peso format: `$ 254.000`.
 * @param {number} amount
 */
export function formatArs(amount) {
  return `$ ${Math.round(Number(amount) || 0).toLocaleString('es-AR')}`;
}

/**
 * Convert a catalog amount (USD) to ARS with the current rate.
 * @param {number} usd @param {number} rate
 */
export function usdToArs(usd, rate) {
  return Math.round((Number(usd) || 0) * (Number(rate) || 0));
}

/* ------------------------------- payment ------------------------------- */

/** Group card digits as 4-4-4-4 (+ last group for 19-digit cards). @param {string} raw */
export function formatCardNumber(raw) {
  const digits = raw.replace(/\D/g, '').slice(0, 19);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
}

/** Luhn checksum. @param {string} raw */
export function passesLuhn(raw) {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/** @param {string} raw */
export function formatExpiry(raw) {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

/**
 * Validate a MM/YY expiry against the current month.
 * @param {string} raw
 */
export function expiryIsFuture(raw) {
  const match = /^(\d{2})\s*\/\s*(\d{2})$/.exec(raw.trim());
  if (!match) return false;
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  if (month < 1 || month > 12) return false;
  const now = new Date();
  const end = new Date(year, month, 1);
  return end > new Date(now.getFullYear(), now.getMonth(), 1);
}

/** Last four digits for the receipt. @param {string} raw */
export function cardLast4(raw) {
  return raw.replace(/\D/g, '').slice(-4);
}
