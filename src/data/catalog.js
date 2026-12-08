/**
 * Catálogo en el navegador.
 *
 * Los productos viven en el servidor y se editan desde el panel, así que el
 * frontend los pide una vez y los cachea; `refreshCatalog()` se usa después de
 * guardar en el panel para que el muro se actualice sin recargar.
 */

/** @type {any[]|null} */
let cache = null;
/** @type {Promise<any[]>|null} */
let inflight = null;

/** @returns {Promise<any[]>} */
function request() {
  return fetch('/api/products', { headers: { accept: 'application/json' } })
    .then((response) => {
      if (!response.ok) throw new Error(`Catalog request failed (${response.status})`);
      return response.json();
    })
    .then((payload) => (Array.isArray(payload?.products) ? payload.products : []));
}

/**
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<any[]>}
 */
export function loadCatalog({ force = false } = {}) {
  if (cache && !force) return Promise.resolve(cache);
  if (!inflight) {
    inflight = request().then(
      (products) => {
        cache = products;
        inflight = null;
        return products;
      },
      (error) => {
        inflight = null;
        throw error;
      },
    );
  }
  return inflight;
}

/** Descarta la caché y vuelve a pedir el catálogo. */
export function refreshCatalog() {
  return loadCatalog({ force: true });
}

/** Catálogo ya cargado (para usos sincrónicos). */
export function cachedCatalog() {
  return cache ?? [];
}

/** @param {string} slug */
export function findProduct(slug) {
  return cachedCatalog().find((product) => product.slug === slug) ?? null;
}

/**
 * Proporción de la imagen de un producto, con respaldo.
 * @param {{ width?: number, height?: number }|null|undefined} product
 */
export function productAspect(product) {
  const width = Number(product?.width) || 0;
  const height = Number(product?.height) || 0;
  if (width > 0 && height > 0) return width / height;
  return 1.8;
}
/**
 * Galería de un producto: la portada más las imágenes extra (máximo 4).
 * @param {{ image?: string, images?: string[] }} product
 * @returns {string[]}
 */
export function productImages(product) {
  const list = Array.isArray(product?.images) ? product.images.filter(Boolean) : [];
  if (list.length > 0) return list.slice(0, 4);
  return product?.image ? [product.image] : [];
}