/**
 * Configuración de la tienda (no cambia desde el panel).
 *
 * El catálogo de productos vive en el servidor (`data/catalog.json`) y se pide por
 * `GET /api/products`: ver `src/data/catalog.js`.
 */
export const shop = {
  wordmark: 'AndresStore',
  currency: '$',
  /** Envío gratis a partir de este subtotal, en USD (la moneda del catálogo). */
  freeShippingOver: 150,
  shippingFlat: 9,
  taxRate: 0.08,
  maxQuantityPerLine: 9,
  bagStorageKey: 'solemate-bag',
  fxStorageKey: 'solemate-bag-fx',
  ordersStorageKey: 'solemate-orders',
  /** Proporción por defecto si una imagen no informa dimensiones. */
  defaultAspect: 1.8,
  countries: [
    'Argentina',
    'Uruguay',
    'Chile',
    'Paraguay',
    'Brasil',
    'Bolivia',
    'Perú',
    'México',
    'Colombia',
    'Ecuador',
    'Venezuela',
    'Estados Unidos',
    'España',
    'Italia',
    'Francia',
    'Alemania',
    'Reino Unido',
    'Países Bajos',
    'Portugal',
    'Irlanda',
    'Suecia',
    'Canadá',
    'Australia',
    'Nueva Zelanda',
    'Japón',
  ],
};
