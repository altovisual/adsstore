import { createRouter, parseRoute } from './lib/router.js';
import { renderHome } from './pages/home.js';
import { renderLanding } from './pages/landing.js';
import { renderCheckout } from './pages/checkout.js';
import { renderOrder } from './pages/order.js';
import { renderResult } from './pages/result.js';
import { renderAdmin } from './pages/admin.js';
import { shop } from './data/shop.js';
import { loadCatalog } from './data/catalog.js';
import { loadConfig, trackEvent } from './lib/api.js';
import { cart } from './lib/store.js';
import { h } from './lib/dom.js';
import { brandMark } from './ui/brand.js';

const root = /** @type {HTMLElement} */ (document.getElementById('root'));

/** @type {{ kind: string, api: { destroy: () => void }, sync?: (slug: string|null) => void }|null} */
let mounted = null;
let renderToken = 0;

/** Desmonta la página actual antes de montar la siguiente. */
function unmount() {
  if (!mounted) return;
  mounted.api?.destroy?.();
  mounted = null;
}

async function render() {
  const token = ++renderToken;
  const route = parseRoute(location.pathname);

  if (route.name === 'landing') {
    unmount();
    let products = [];
    let config = { mode: 'demo', usdArsRate: 0 };
    try {
      [products, config] = await Promise.all([loadCatalog(), loadConfig()]);
    } catch (error) {
      if (token === renderToken) {
        renderCatalogError(
          error instanceof Error ? error.message : 'No se pudo cargar el catálogo. ¿Está corriendo el servidor?',
        );
      }
      return;
    }
    if (token !== renderToken) return;
    cart.reconcile(products);
    const api = renderLanding(root, { router, products, usdArsRate: config.usdArsRate });
    mounted = { kind: 'landing', api };
    // El muro aparcado cambia el alto de la pagina: se vuelve arriba en el
    // siguiente frame, cuando el layout de la portada ya esta calculado.
    window.scrollTo(0, 0);
    requestAnimationFrame(() => window.scrollTo(0, 0));
    return;
  }

  if (route.name === 'home') {
    // Switching between a product and the wall must not remount the gallery.
    if (mounted?.kind === 'home' && mounted.sync && mounted.section === (route.section ?? null)) {
      mounted.sync(route.slug ?? null);
      return;
    }

    unmount();
    let products = [];
    let config = { mode: 'demo', usdArsRate: 0 };
    try {
      [products, config] = await Promise.all([loadCatalog(), loadConfig()]);
    } catch (error) {
      if (token === renderToken) {
        renderCatalogError(
          error instanceof Error ? error.message : 'No se pudo cargar el catálogo. ¿Está corriendo el servidor?',
        );
      }
      return;
    }
    if (token !== renderToken) return;

    cart.reconcile(products);
    const api = renderHome(root, {
      slug: route.slug ?? null,
      section: route.section ?? null,
      router,
      products,
      usdArsRate: config.usdArsRate,
    });
    mounted = { kind: 'home', api, section: route.section ?? null, sync: api.syncFromUrl };
    // El muro y la ficha viven en el stage: cualquier entrada a esta página
    // arranca arriba (si no, la ficha abre fuera de la pantalla).
    window.scrollTo(0, 0);
    if (!route.section) document.title = `${shop.wordmark} — Zapatillas y streetwear`;
    trackEvent('view:home');
    return;
  }

  if (route.name === 'checkout') {
    unmount();
    let products = [];
    let config = { mode: 'demo', usdArsRate: 0 };
    try {
      [products, config] = await Promise.all([loadCatalog(), loadConfig()]);
    } catch (error) {
      if (token === renderToken) {
        renderCatalogError(error instanceof Error ? error.message : 'No se pudo cargar el catálogo.');
      }
      return;
    }
    if (token !== renderToken) return;

    cart.reconcile(products);
    const api = renderCheckout(root, {
      router,
      products,
      usdArsRate: config.usdArsRate,
      paymentConfig: config,
    });
    mounted = { kind: 'checkout', api };
    document.title = `Pago — ${shop.wordmark}`;
    window.scrollTo(0, 0);
    trackEvent('checkout:start');
    return;
  }

  if (route.name === 'result') {
    unmount();
    const params = new URLSearchParams(location.search);
    const orderId = params.get('order') ?? params.get('external_reference') ?? null;
    const api = renderResult(root, { orderId, router });
    mounted = { kind: 'result', api };
    document.title = `Pago — ${shop.wordmark}`;
    window.scrollTo(0, 0);
    return;
  }

  if (route.name === 'admin') {
    unmount();
    const api = renderAdmin(root, { router });
    mounted = { kind: 'admin', api };
    document.title = `Panel — ${shop.wordmark}`;
    window.scrollTo(0, 0);
    return;
  }

  if (route.name === 'order') {
    unmount();
    const api = renderOrder(root, { id: route.id, router });
    mounted = { kind: 'order', api };
    document.title = `Pedido ${route.id} — ${shop.wordmark}`;
    window.scrollTo(0, 0);
    return;
  }

  renderNotFound();
  document.title = `No encontrado — ${shop.wordmark}`;
}

const router = createRouter({ render });
void render();
