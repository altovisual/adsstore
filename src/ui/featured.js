import { h } from '../lib/dom.js';
import { Wall } from '../gallery/wall.js';

/**
 * Segunda sección del home: los últimos productos cargados, en el mismo muro
 * orbital del hero (misma animación) pero en una sola fila.
 *
 * Al tocar una pieza se navega a su ficha (`/p/<slug>`), que el home abre con el
 * overlay de siempre.
 *
 * @param {{
 *   products: any[],
 *   usdArsRate?: number,
 *   accent?: string,
 *   onOpen: (slug: string) => void,
 *   onSeeAll: () => void,
 * }} config
 */
export function createFeatured({ products, usdArsRate = 0, accent = '#DB1E26', onOpen, onSeeAll }) {
  const gallery = h('div', { class: 'sm-gallery sm-featured-gallery', role: 'group', 'aria-label': 'Productos destacados' });
  const wallHost = h('div', { class: 'sm-featured-wall' }, gallery);

  const seeAll = h('button', { class: 'sm-section-link is-plain', type: 'button' }, 'Ver todo');
  seeAll.addEventListener('click', () => onSeeAll());

  const section = h(
    'section',
    { class: 'sm-section sm-featured', id: 'destacados', 'aria-labelledby': 'featured-title' },
    h(
      'div',
      { class: 'sm-section-head sm-section-head--row' },
      h(
        'div',
        {},
        h('span', { class: 'sm-section-kicker' }, 'Recién llegados'),
        h('h2', { class: 'sm-section-title', id: 'featured-title' }, 'Destacados de la semana'),
      ),
      seeAll,
    ),
    wallHost,
  );

  let wall = null;

  if (products.length > 0) {
    // El anillo necesita varias columnas para girar sin tope: se repite la
    // selección hasta tener al menos 10 celdas (las repeticiones quedan lejos
    // entre sí, nunca en la misma pantalla).
    const ring = [];
    while (ring.length < 10 && ring.length < products.length * 3) {
      ring.push(...products);
    }

    wall = new Wall({
      root: wallHost,
      gallery,
      cursor: null,
      products: ring,
      options: {
        visible: 4,
        rowCount: 1,
        autoplay: true,
        autoSpeed: 22,
        accent,
        chromeTop: 10,
        usdArsRate,
        compact: true,
        cellRatio: 1.15,
      },
      onOpen: (cell) => {
        const record = wall?.cellRecord(cell);
        const product = record ? ring[record.productIndex] : null;
        if (product) onOpen(product.slug);
      },
      onHover: () => {},
      onProgress: () => {},
    });
    wall.start();
  } else {
    wallHost.append(
      h('p', { class: 'sm-section-empty' }, 'Todavía no hay productos destacados.'),
    );
  }

  return {
    el: section,
    destroy() {
      wall?.destroy();
    },
  };
}
