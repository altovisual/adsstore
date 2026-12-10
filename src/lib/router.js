/**
 * Minimal history router:
 *   /              the whole wall
 *   /zapatillas    the same wall filtered by section (tech, hoodies, remeras too)
 *   /p/:slug       the wall with one product zoomed (deep-linkable product)
 *   /checkout      checkout
 *   /order/:id     order confirmation
 *
 * The gallery drives its own URL updates for the zoom overlay, so `render` is
 * only called on real navigations (link clicks / back-forward / programmatic).
 */

import { SECTION_IDS } from '../data/sections.js';

/** @param {string} path */
export function parseRoute(path) {
  const clean = path.replace(/\/+$/, '') || '/';
  if (clean === '/') return { name: 'landing', slug: null, section: null };
  if (clean === '/todos') return { name: 'home', slug: null, section: null };
  const product = /^\/p\/([A-Za-z0-9_-]+)$/.exec(clean);
  if (product) return { name: 'home', slug: product[1], section: null };
  const section = /^\/([a-z]+)$/.exec(clean);
  if (section && SECTION_IDS.includes(section[1])) {
    return { name: 'home', slug: null, section: section[1] };
  }
  if (clean === '/checkout') return { name: 'checkout' };
  if (clean === '/checkout/resultado') return { name: 'result' };
  if (clean === '/admin') return { name: 'admin' };
  const order = /^\/order\/([A-Za-z0-9_-]+)$/.exec(clean);
  if (order) return { name: 'order', id: order[1] };
  return { name: 'notfound' };
}

/**
 * @param {{ render: () => void }} options
 */
export function createRouter({ render }) {
  /** @param {string} url @param {{ replace?: boolean, silent?: boolean }} [opts] */
  function navigate(url, { replace = false, silent = false } = {}) {
    if (url === location.pathname + location.search + location.hash) return;
    if (replace) history.replaceState({}, '', url);
    else history.pushState({}, '', url);
    if (!silent) render();
  }

  function onClick(event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const anchor = /** @type {HTMLElement|null} */ (event.target)?.closest?.('a[href]');
    if (!anchor) return;
    const href = anchor.getAttribute('href');
    if (!href || !href.startsWith('/') || anchor.getAttribute('target') === '_blank') return;
    if (/** @type {HTMLAnchorElement} */ (anchor).hasAttribute('download')) return;
    event.preventDefault();
    navigate(href);
  }

  function onPopState() {
    render();
  }

  document.addEventListener('click', onClick);
  window.addEventListener('popstate', onPopState);

  return {
    navigate,
    destroy() {
      document.removeEventListener('click', onClick);
      window.removeEventListener('popstate', onPopState);
    },
  };
}
