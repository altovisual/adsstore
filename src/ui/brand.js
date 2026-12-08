import { h } from '../lib/dom.js';

/**
 * Identidad de AndresStore.
 *
 * El logotipo vive en `public/brand/*.svg` (exportado del brandbook) para que el
 * navegador lo cachee y no viaje dentro del JS. Colores base: negro, blanco y
 * rojo racing #DB1E26.
 */

export const BRAND = {
  name: 'AndresStore',
  handle: '@andresstoree',
  tagline: 'Sneakers & streetwear originales',
  /** Rojo racing del brandbook. */
  red: '#DB1E26',
  redHover: '#B8141B',
};

/**
 * Logotipo horizontal completo (ADS blanco + STORE rojo).
 * ariant: 'light' = versión oscura para fondos blancos (carrito).
 * @param {{ height?: number, mono?: boolean, variant?: 'dark'|'light', className?: string }} [options]
 */
export function brandMark({ height = 22, mono = false, variant = 'dark', className = 'brand-mark' } = {}) {
  return h('img', {
    class: className,
    src: mono ? '/brand/logo-mono.svg' : variant === 'light' ? '/brand/logo-light.svg' : '/brand/logo.svg',
    alt: BRAND.name,
    height: String(height),
    decoding: 'async',
  });
}

/**
 * Isotipo cuadrado (app icon) para contextos donde no entra el logotipo.
 * @param {{ size?: number, className?: string }} [options]
 */
export function brandIcon({ size = 40, className = 'brand-icon' } = {}) {
  return h('img', {
    class: className,
    src: '/brand/app-icon.svg',
    alt: BRAND.name,
    width: String(size),
    height: String(size),
    decoding: 'async',
  });
}
