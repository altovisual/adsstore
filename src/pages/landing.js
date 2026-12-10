import { h } from '../lib/dom.js';
import { shop } from '../data/shop.js';
import { createHeader, createToast } from '../ui/chrome.js';
import { createBag } from '../ui/bag.js';
import { createFeatured } from '../ui/featured.js';
import { createFaq } from '../ui/faq.js';
import { createSiteFooter } from '../ui/site-footer.js';
import { FAQ_WHATSAPP } from '../data/faq.js';
import { cart } from '../lib/store.js';
import { trackEvent } from '../lib/api.js';

const HERO_IMAGE = '/media/hero-hoodies.jpg';
const ACCENT = '#DB1E26';

/**
 * Portada: hero + destacados + preguntas + footer. No muestra el muro completo;
 * el catálogo vive en `/todos` y en cada sección.
 *
 * @param {HTMLElement} root
 * @param {{
 *   router: { navigate: (url: string) => void },
 *   products: any[],
 *   usdArsRate: number,
 * }} config
 */
export function renderLanding(root, { router, products, usdArsRate = 0 }) {
  const page = h('div', { class: 'sm-landing' });
  root.append(page);

  const toast = createToast(page);
  let bag = null;

  const header = createHeader({
    wordmark: shop.wordmark,
    sections: [],
    activeSection: null,
    onSection: (id) => router.navigate(id ? `/${id}` : '/'),
    onHome: () => {
      if (location.pathname !== '/') {
        router.navigate('/');
        return;
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    onBag: () => bag?.open(),
  });

  bag = createBag({
    root: page,
    usdArsRate,
    onCheckout: () => {
      bag.close();
      router.navigate('/checkout');
    },
  });

  header.setCount(cart.count());

  // ------------------------------------------------------------------ hero
  const explore = h('button', { class: 'sm-landing-cta', type: 'button' }, 'Ver todos los productos');
  explore.addEventListener('click', () => router.navigate('/todos'));

  const browse = h('button', { class: 'sm-landing-browse', type: 'button' }, 'Ver categorías');
  browse.addEventListener('click', () => {
    document.getElementById('destacados')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  const hero = h(
    'section',
    { class: 'sm-landing-hero' },
    h('div', {
      class: 'sm-landing-hero-media',
      'aria-hidden': 'true',
      style: { backgroundImage: `url("${HERO_IMAGE}")` },
    }),
    h('div', { class: 'sm-landing-hero-shade', 'aria-hidden': 'true' }),
    h(
      'div',
      { class: 'sm-landing-hero-copy' },
      h('span', { class: 'sm-section-kicker' }, 'Nueva colección'),
      h('h1', { class: 'sm-landing-title' }, 'TECH FLEECE'),
      h(
        'p',
        { class: 'sm-landing-lede' },
        'Cuatro siluetas de la misma familia. Abrigo liviano, corte técnico y el escudo en el pecho.',
      ),
      h('div', { class: 'sm-landing-actions' }, explore, browse),
    ),
  );

  // ------------------------------------------------------------- destacados
  const newest = [...products]
    .sort((a, b) => Date.parse(b.createdAt ?? 0) - Date.parse(a.createdAt ?? 0))
    .slice(0, 5);

  const featured = createFeatured({
    products: newest,
    usdArsRate,
    accent: ACCENT,
    onOpen: (slug) => router.navigate(`/p/${slug}`),
    onSeeAll: () => router.navigate('/todos'),
  });

  const faq = createFaq({
    onContact: () => window.open(`https://wa.me/${FAQ_WHATSAPP}`, '_blank', 'noopener'),
  });

  const siteFooter = createSiteFooter({
    onNavigate: (url) => {
      if (url === '#') return;
      router.navigate(url);
    },
  });

  page.append(header.el, hero, featured.el, faq, siteFooter);

  trackEvent('view:landing');
  document.title = `${shop.wordmark} — Zapatillas y streetwear`;

  return {
    syncFromUrl() {},
    /** Suelta listeners y overlays sin tocar el resto del root. */
    cleanup() {
      bag.destroy();
      featured.destroy();
      siteFooter.remove?.();
      toast.hide();
    },

    destroy() {
      this.cleanup();
      root.replaceChildren();
    },
  };
}
