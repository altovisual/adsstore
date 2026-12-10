import { h } from '../lib/dom.js';
import { trackEvent } from '../lib/api.js';
import { shop } from '../data/shop.js';
import { SECTIONS, findSection, productsForSection } from '../data/sections.js';
import { app } from '../app-state.js';
import { cart } from '../lib/store.js';
import { Wall } from '../gallery/wall.js';
import { createOverlay } from '../gallery/overlay.js';
import { createFooter, createHeader, createToast, createCursor } from '../ui/chrome.js';
import { createBag } from '../ui/bag.js';
import { createHero } from '../ui/hero.js';
import { createFeatured } from '../ui/featured.js';
import { createFaq } from '../ui/faq.js';
import { FAQ_WHATSAPP } from '../data/faq.js';
import { createSiteFooter } from '../ui/site-footer.js';

const BG_IMAGE = '/media/hero-crew.jpg';
const HERO_IMAGE = '/media/hero-hoodies.jpg';
const BG_DIM = 0.3;
const ACCENT = '#DB1E26';

const DEFAULT_TITLE = `${shop.wordmark} — Zapatillas y streetwear`;
const DEFAULT_DESCRIPTION =
  'Zapatillas e indumentaria urbana originales, curadas por drops. Arrastrá el muro, elegí tu talle y sumalo al carrito.';

/** @param {number} offset */
function dimAlpha(offset) {
  return Math.max(0, Math.min(1, BG_DIM + offset));
}

/**
 * The wall: 3D gallery, header, footer, zoom overlay, bag, toast and cursor.
 *
 * @param {HTMLElement} root
 * @param {{
 *   slug?: string|null,
 *   section?: string|null,
 *   router: { navigate: (url: string) => void },
 *   products: any[],
 *   usdArsRate: number,
 * }} config
 */
export function renderHome(root, { slug = null, section = null, router, products, usdArsRate = 0 }) {
  const currentSection = section ? findSection(section) : null;
  const visible = productsForSection(products, section);
  const finePointer = window.matchMedia('(pointer: fine)').matches;

  const stage = h('div', { class: 'sm-stage' });
  const sm = h('div', { class: 'sm', dataset: { pointer: finePointer ? 'fine' : 'coarse' } });
  stage.append(sm);
  root.append(stage);

  const background = h('div', {
    class: 'sm-bgm',
    'aria-hidden': 'true',
    style: { backgroundImage: `url("${BG_IMAGE}")` },
  });
  const shade = h('div', {
    class: 'sm-shade',
    'aria-hidden': 'true',
    style: {
      background: `linear-gradient(180deg, rgba(0,0,0,${dimAlpha(0.25)}) 0%, rgba(0,0,0,${dimAlpha(0)}) 35%, rgba(0,0,0,${dimAlpha(0)}) 70%, rgba(0,0,0,${dimAlpha(0.2)}) 100%)`,
    },
  });
  const gallery = h('div', { class: 'sm-gallery', role: 'group', 'aria-label': 'Sneaker gallery' });
  sm.append(background, shade, gallery);

  const cursor = finePointer ? createCursor(sm) : null;
  let overlay = null;
  let bag = null;
  let playing = true;

  // Sección vacía: no hay nada que orbitar, así que se muestra el mismo
  // encabezado y la navegación, con un mensaje y acceso al catálogo completo.
  if (visible.length === 0) {
    const emptyHeader = createHeader({
      wordmark: shop.wordmark,
      sections: SECTIONS,
      activeSection: section,
      onSection: (id) => router.navigate(id ? `/${id}` : '/'),
      onHome: () => {
        if (location.pathname !== '/') {
          router.navigate('/');
          return;
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      onBag: () => emptyBag?.open(),
    });
    const emptyBag = createBag({
      root: sm,
      usdArsRate,
      onCheckout: () => router.navigate('/checkout'),
      onOpenProduct: (productSlug) => router.navigate(`/p/${productSlug}`),
      onOpenChange: (open) => sm.classList.toggle('is-bag-open', open),
    });
    const unsubscribe = cart.subscribe((items) => {
      emptyHeader.setCount(items.reduce((sum, item) => sum + item.quantity, 0));
    });
    emptyHeader.setCount(cart.count());

    const message = h(
      'div',
      { class: 'sm-empty' },
      h('span', { class: 'sm-kicker' }, currentSection ? currentSection.label : 'Sección'),
      h('h1', { class: 'sm-empty-title' }, 'Todavía no hay nada acá.'),
      h('p', { class: 'sm-empty-body' }, currentSection?.blurb ?? 'Estamos preparando el próximo drop.'),
      h(
        'div',
        { class: 'sm-empty-actions' },
        h(
          'button',
          { class: 'sm-btn', type: 'button', onclick: () => router.navigate('/') },
          'Ver todo el catálogo',
        ),
      ),
    );
    sm.append(emptyHeader.el, message);

    // El muro es quien mueve el cursor personalizado (lo hace desde su rAF).
    // Sin muro, este listener cumple esa función: si no, el navegador oculta el
    // cursor nativo y no queda ninguno visible.
    if (cursor) {
      const place = (event) => {
        const rect = sm.getBoundingClientRect();
        cursor.el.style.transform = `translate3d(${(event.clientX - rect.left).toFixed(1)}px, ${(event.clientY - rect.top).toFixed(1)}px, 0)`;
        cursor.el.style.opacity = '1';
      };
      const hide = () => {
        cursor.el.style.opacity = '0';
      };
      sm.addEventListener('pointermove', place, { passive: true });
      sm.addEventListener('pointerleave', hide);
    }

    return {
      syncFromUrl() {},
      destroy() {
        unsubscribe();
        emptyBag.destroy();
        root.replaceChildren();
      },
    };
  }


  const header = createHeader({
    wordmark: shop.wordmark,
    // Las chips de categorías son la navegación del muro: se ocultan en el
    // inicio y aparecen en las secciones.
    sections: SECTIONS,
    activeSection: section,
    onSection: (id) => router.navigate(id ? `/${id}` : '/'),
    onHome: () => {
      if (overlay?.isOpen()) {
        overlay.close();
        return;
      }
      if (location.pathname !== '/') {
        router.navigate('/');
        return;
      }
      if (hero?.isOpen()) {
        hero.explore();
        return;
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      wall.snap(0);
    },
    onBag: () => {
      app.play('click');
      bag?.open();
    },
  });
  // El header va al DOM antes de medir: un elemento suelto mide 0 de alto.
  sm.append(header.el);

  // La barra de secciones ocupa una franja fija arriba: el muro reserva ese alto
  // para que las tarjetas no se le metan debajo.
  const navHeight = header.el.querySelector('.sm-sections')?.offsetHeight ?? 0;
  const chromeTop = navHeight > 0 ? navHeight + 20 : 0;
  sm.style.setProperty('--sections-h', `${chromeTop}px`);

  const wall = new Wall({
    root: sm,
    gallery,
    cursor: cursor?.el ?? null,
    products: visible,
    options: {
      visible: 4,
      rowCount: 2,
      autoplay: true,
      autoSpeed: 40,
      accent: ACCENT,
      chromeTop,
      usdArsRate,
    },
    onOpen: (cell) => overlay?.open(cell, true),
    onHover: () => app.play('hover'),
    onPointerMove: (event) => overlay?.lensMove(event),
    onProgress: (placed) => footer.setProgress(placed),
    onLayout: (layout) => {
      footer.setNarrow(layout.narrow);
      overlay?.relayout();
    },
  });

  const footer = createFooter({
    autoplay: true,
    pieces: `${String(visible.length).padStart(2, '0')} ${visible.length === 1 ? 'pieza' : 'piezas'}`,
    onTogglePlay: () => {
      playing = !playing;
      wall.setPlaying(playing);
      footer.setPlaying(playing);
      app.play('click');
    },
  });

  sm.append(footer.el);

  wall.start();

  const sectionTitle = currentSection
    ? `${currentSection.label} — ${shop.wordmark}`
    : DEFAULT_TITLE;
  if (currentSection) document.title = sectionTitle;

  const updateTitle = (product) => {
    document.title = product ? `${product.name} — ${shop.wordmark}` : sectionTitle;
    const description = document.querySelector('meta[name="description"]');
    if (description) {
      description.setAttribute(
        'content',
        product ? `${product.name} — ${product.colorway}. ${product.blurb}` : DEFAULT_DESCRIPTION,
      );
    }
  };

  overlay = createOverlay({
    root: sm,
    gallery,
    wall,
    products: visible,
    usdArsRate,
    sfx: (kind) => app.play(kind),
    onOpenChange: (open) => {
      sm.classList.toggle('is-detail', open);
      wall.setSuspended(open || !!bag?.isOpen());
      if (open) trackEvent('view:product');
    },
    onAdd: (product, size) => {
      cart.add(product, size);
      app.play('add');
      toast.show(`${product.name} · Talle ${size}`);
    },
    onRouteChange: (product, mode) => {
      if (product) {
        const url = `/p/${product.slug}`;
        if (location.pathname !== url) {
          if (mode === 'push') history.pushState({ overlay: true }, '', url);
          else history.replaceState({ overlay: true }, '', url);
        }
      } else if (location.pathname.startsWith('/p/')) {
        history.replaceState({}, '', '/todos');
      }
      updateTitle(product);
    },
  });

  bag = createBag({
    root: sm,
    usdArsRate,
    onCheckout: () => router.navigate('/checkout'),
    onOpenProduct: (productSlug) => {
      const index = visible.findIndex((product) => product.slug === productSlug);
      if (index >= 0) overlay.openProduct(index, true);
      else router.navigate(`/p/${productSlug}`);
    },
    onOpenChange: (open) => {
      sm.classList.toggle('is-bag-open', open);
      wall.setSuspended(open || overlay.isOpen());
    },
  });

  const toast = createToast(sm);
  toast.onViewBag = () => bag.open();

  const unsubscribe = cart.subscribe((items) => {
    header.setCount(items.reduce((sum, item) => sum + item.quantity, 0));
  });
  header.setCount(cart.count());

  const onKeyDown = (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) return;

    if (event.key === 'Escape') {
      if (bag?.isOpen()) bag.close();
      else if (overlay?.isOpen()) overlay.close();
      return;
    }
    if (event.key === 'ArrowRight') {
      if (overlay?.isOpen()) overlay.step(1);
      else wall.nudge(1);
      return;
    }
    if (event.key === 'ArrowLeft') {
      if (overlay?.isOpen()) overlay.step(-1);
      else wall.nudge(-1);
    }
  };
  window.addEventListener('keydown', onKeyDown);

  footer.setNarrow(wall.layout?.narrow ?? false);
  footer.setPlaying(playing);

  // Hero de portada: en el inicio, cada vez que se entra. El muro ya está
  // detrás, así que al tocar "Explorar productos" el hero se retira y el muro
  // queda a la vista sin cambiar de página.
  let hero = null;
  if (false) {
    hero = createHero({
      image: HERO_IMAGE,
      onExplore: () => {
        app.play('click');
      },
    });
    sm.append(hero.el);
    sm.classList.add('is-hero');
  }

  // Destacados y preguntas viven en la portada; el footer va en todas las
  // páginas, así que en el muro también aparece (debajo del stage).
  const siteFooter = createSiteFooter({
    onNavigate: (url) => {
      if (url === '#') return;
      router.navigate(url);
    },
  });
  // En la ficha el footer no va: la página queda del alto de la pantalla y no
  // aparece nada al hacer scroll. Al cerrar se vuelve a /todos, que sí lo tiene.
  if (!slug) root.append(siteFooter);

  // El muro no repite destacados ni preguntas: viven en la portada.
  let featured = null;
  if (false) {
    const newest = [...products]
      .sort((a, b) => Date.parse(b.createdAt ?? 0) - Date.parse(a.createdAt ?? 0))
      .slice(0, 5);

    featured = createFeatured({
      products: newest,
      usdArsRate,
      accent: ACCENT,
      onOpen: (productSlug) => router.navigate(`/p/${productSlug}`),
      onSeeAll: () => {
        if (location.pathname !== '/') {
          router.navigate('/');
          return;
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    });

    root.append(
      featured.el,
      createFaq({ onContact: () => window.open(`https://wa.me/${FAQ_WHATSAPP}`, '_blank', 'noopener') }),
    );
  }

  if (slug) {
    hero?.explore();
    const index = visible.findIndex((product) => product.slug === slug);
    if (index >= 0) {
      requestAnimationFrame(() => overlay.openProduct(index, false));
    }
  }

  return {
    /** @param {string|null} nextSlug */
    syncFromUrl(nextSlug) {
      if (nextSlug) {
        // El hero vive por encima del overlay: si sigue abierto, la ficha se
        // abre detrás y parece que "no pasa nada".
        hero?.explore();
        // El overlay está dentro del stage: si la página quedó scrolleada (por
        // ejemplo en destacados) hay que volver arriba o la ficha abre fuera de
        // la pantalla.
        window.scrollTo(0, 0);
        const index = visible.findIndex((product) => product.slug === nextSlug);
        if (index >= 0) overlay.openProduct(index, false);
        return;
      }
      if (overlay.isOpen()) overlay.close();
      updateTitle(null);
    },

    /** Aparca la pagina sin destruirla (para volver sin reconstruir el muro). */
    park() {
      if (overlay.isOpen()) overlay.close();
      wall.setPlaying(false);
      stage.hidden = true;
    },

    /** Reactiva una pagina aparcada. */
    resume() {
      stage.hidden = false;
      wall.setPlaying(true);
      wall.measure();
      window.scrollTo(0, 0);
    },

    /** Elemento raiz de la pagina, para poder ocultarlo. */
    el: stage,

    destroy() {
      window.removeEventListener('keydown', onKeyDown);
      unsubscribe();
      overlay.destroy();
      bag.destroy();
      toast.hide();
      wall.destroy();
      featured?.destroy();
      siteFooter?.remove?.();
      root.replaceChildren();
    },
  };
}
