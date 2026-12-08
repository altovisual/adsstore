import { h } from '../lib/dom.js';
import { brandMark } from '../ui/brand.js';
import { formatArs, formatDate, money } from '../lib/format.js';
import { orders } from '../lib/store.js';
import { shop } from '../data/shop.js';

/**
 * Receipt. Reads the order back from local storage so a refresh keeps working.
 * @param {HTMLElement} root
 * @param {{ id: string, router: { navigate: (url: string) => void } }} config
 */
export function renderOrder(root, { id, router }) {
  const order = orders.find(id);

  if (!order) {
    root.append(
      h(
        'div',
        { class: 'co co--empty' },
        topBar(router),
        h(
          'div',
          { class: 'co-empty' },
          h('span', { class: 'co-empty-title' }, 'Order not found.'),
          h('p', { class: 'co-empty-body' }, `No encontramos ningún pedido con la referencia ${id} en este navegador.`),
          h('a', { class: 'sm-btn', href: '/' }, 'Volver al muro'),
        ),
      ),
    );
    return { destroy: () => root.replaceChildren() };
  }

  const items = order.items.map((item) =>
    h(
      'div',
      { class: 'co-line' },
      h('div', { class: 'co-line-thumb' }, h('img', { src: item.image, alt: '', loading: 'lazy' })),
      h(
        'div',
        { class: 'co-line-body' },
        h('span', { class: 'co-line-name' }, item.name),
        h('span', { class: 'co-line-meta' }, `Size ${item.size} · Qty ${item.quantity}`),
      ),
      h('span', { class: 'co-line-price' }, money(item.price * item.quantity)),
    ),
  );

  const address = [
    `${order.customer.firstName} ${order.customer.lastName}`,
    order.customer.address1,
    order.customer.address2,
    `${order.customer.city}, ${order.customer.postalCode}`,
    order.customer.country,
  ].filter(Boolean);

  const page = h(
    'div',
    { class: 'co co--receipt' },
    topBar(router),
    h(
      'main',
      { class: 'co-main' },
      h(
        'div',
        { class: 'co-cols co-cols--receipt' },
        h(
          'section',
          { class: 'co-left' },
          h('span', { class: 'co-eyebrow' }, 'Pedido confirmado'),
          h('h1', { class: 'co-title co-title--big' }, '¡Gracias!'),
          h(
            'p',
            { class: 'co-lede' },
            `El pedido ${order.id} quedó confirmado. Te enviamos el comprobante a ${order.customer.email}.`,
          ),
          h(
            'div',
            { class: 'co-meta-grid' },
            metaBlock('Pedido', order.id),
            metaBlock('Fecha', formatDate(order.createdAt)),
            metaBlock('Pago', `Tarjeta terminada en ${order.cardLast4}`),
            metaBlock('Entrega', '3 a 5 días hábiles'),
          ),
          h(
            'div',
            { class: 'co-receipt-block' },
            h('span', { class: 'co-receipt-label' }, 'Envío a'),
            h('p', { class: 'co-receipt-value' }, address.map((line) => h('span', {}, line))),
          ),
          h(
            'div',
            { class: 'co-receipt-block' },
            h('span', { class: 'co-receipt-label' }, 'Qué pasa ahora'),
            h(
              'p',
              { class: 'co-receipt-body' },
              'Preparamos y despachamos en un día hábil. El seguimiento llega por email cuando el ',
              'paquete sale del depósito. Los cambios se aceptan dentro de los 30 días, sin uso.',
            ),
          ),
          h('a', { class: 'sm-btn co-continue', href: '/' }, 'Volver a la tienda'),
        ),
        h(
          'aside',
          { class: 'co-summary', 'aria-label': 'Order summary' },
          h(
            'div',
            { class: 'co-summary-head' },
            h('span', { class: 'co-summary-title' }, 'Tu pedido'),
            h(
              'span',
              { class: 'co-summary-count' },
              (() => {
                const pairs = order.items.reduce((sum, item) => sum + item.quantity, 0);
                return `${pairs} ${pairs === 1 ? 'pair' : 'pairs'}`;
              })(),
            ),
          ),
          h('div', { class: 'co-lines' }, items),
          h(
            'div',
            { class: 'co-totals' },
            totalRow('Subtotal', order.totalArs ? formatArs(order.subtotalArs) : money(order.subtotal)),
            totalRow(
              'Envío',
              order.shipping === 0 ? 'Gratis' : order.totalArs ? formatArs(order.shippingArs) : money(order.shipping),
            ),
            totalRow('Impuestos', order.totalArs ? formatArs(order.taxArs) : money(order.tax)),
            h(
              'div',
              { class: 'co-total-row' },
              h('span', {}, 'Total'),
              h('span', { class: 'co-total-amount' }, order.totalArs ? formatArs(order.totalArs) : money(order.total)),
            ),
          ),
          h('p', { class: 'co-fineprint' }, 'Paid · no further balance due.'),
        ),
      ),
    ),
  );

  root.append(page);
  return { destroy: () => root.replaceChildren() };
}

/** @param {string} label @param {string} value */
function metaBlock(label, value) {
  return h('div', { class: 'co-meta' }, h('span', { class: 'co-meta-label' }, label), h('span', { class: 'co-meta-value' }, value));
}

/** @param {string} label @param {string} value */
function totalRow(label, value) {
  return h('div', { class: 'co-total-row is-muted' }, h('span', {}, label), h('span', {}, value));
}

/** @param {{ navigate: (url: string) => void }} router */
function topBar(router) {
  const logo = h('button', { class: 'sm-logo', type: 'button', 'aria-label': `${shop.wordmark} home` }, brandMark({ height: 22 }));
  logo.addEventListener('click', () => router.navigate('/'));
  return h('header', { class: 'co-top' }, logo, h('a', { class: 'co-back', href: '/' }, '← Volver al muro'));
}
