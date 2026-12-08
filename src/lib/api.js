/** Thin client for the payments API. */

/** @type {{ config: any, promise: Promise<any>|null }} */
const state = { config: null, promise: null };

/**
 * @param {string} path
 * @param {{ method?: string, body?: unknown }} [options]
 */
async function request(path, { method = 'GET', body } = {}) {
  const response = await fetch(path, {
    method,
    headers: {
      accept: 'application/json',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.message || `Request failed (${response.status})`);
    // @ts-expect-error extra fields for callers that care
    error.status = response.status;
    // @ts-expect-error
    error.payload = payload;
    throw error;
  }
  return payload;
}

/** Load (and cache) the store's public payment configuration. */
export function loadConfig() {
  if (state.config) return Promise.resolve(state.config);
  if (!state.promise) {
    state.promise = request('/api/config')
      .then((config) => {
        state.config = config;
        return config;
      })
      .catch((error) => {
        state.promise = null;
        throw error;
      });
  }
  return state.promise;
}

/**
 * Create an order on the server. In Mercado Pago mode the response carries the
 * hosted checkout URL to redirect to.
 * @param {{ items: Array<{ slug: string, size: string, quantity: number }>, customer: Record<string, string> }} payload
 */
export function createCheckout(payload) {
  return request('/api/checkout', { method: 'POST', body: payload });
}

/** @param {string} orderId */
export function fetchOrder(orderId) {
  return request(`/api/orders/${encodeURIComponent(orderId)}`);
}

/* ------------------------------- catalogue ------------------------------- */

/** Public product list (active only). */
export function fetchProducts() {
  return request('/api/products');
}

/* --------------------------------- admin --------------------------------- */

export function adminSession() {
  return request('/api/admin/session');
}

/** @param {string} password */
export function adminLogin(password) {
  return request('/api/admin/login', { method: 'POST', body: { password } });
}

export function adminLogout() {
  return request('/api/admin/logout', { method: 'POST', body: {} });
}

export function adminProducts() {
  return request('/api/admin/products');
}

/** @param {number} [days] */
export function adminOverview(days = 30) {
  return request(`/api/admin/overview?days=${encodeURIComponent(String(days))}`);
}

/** @param {{ status?: string, q?: string }} [params] */
export function adminOrders({ status = 'all', q = '' } = {}) {
  const search = new URLSearchParams();
  if (status) search.set('status', status);
  if (q) search.set('q', q);
  return request(`/api/admin/orders?${search.toString()}`);
}

/** @param {string} id @param {{ fulfillment: { status: string, tracking?: string } }} payload */
export function adminUpdateOrder(id, payload) {
  return request(`/api/admin/orders/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
}

export function adminCustomers() {
  return request('/api/admin/customers');
}

/**
 * Anonymous funnel counter. Fire and forget: never blocks the UI.
 * @param {'view:home'|'view:product'|'checkout:start'} event
 */
export function trackEvent(event) {
  try {
    void fetch('/api/track', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* tracking is optional */
  }
}

/** @param {Record<string, unknown>} payload */
export function adminCreateProduct(payload) {
  return request('/api/admin/products', { method: 'POST', body: payload });
}

/** @param {string} id @param {Record<string, unknown>} payload */
export function adminUpdateProduct(id, payload) {
  return request(`/api/admin/products/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
}

/** @param {string} id */
export function adminDeleteProduct(id) {
  return request(`/api/admin/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** @param {number} rate */
export function adminRefreshRate() {
  return request('/api/admin/rates/refresh', { method: 'POST', body: {} });
}

/**
 * Upload an image as the raw request body (no multipart, no extra deps).
 * @param {File} file @param {string} slug
 */
export async function adminUploadImage(file, slug) {
  const response = await fetch(`/api/admin/upload?slug=${encodeURIComponent(slug || 'producto')}`, {
    method: 'POST',
    headers: { 'content-type': file.type || 'application/octet-stream' },
    body: file,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.message || 'No se pudo subir la imagen');
    // @ts-expect-error extra field for callers
    error.payload = payload;
    throw error;
  }
  return payload;
}
