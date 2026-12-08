import { h, replace } from '../lib/dom.js';
import { brandMark } from '../ui/brand.js';
import { formatDate, money } from '../lib/format.js';
import { cart } from '../lib/store.js';
import { shop } from '../data/shop.js';
import { fetchOrder } from '../lib/api.js';

/**
 * Payment result.
 *
 * Mercado Pago sends the buyer back here with `external_reference` (our order id)
 * and `collection_status`, but the redirect can arrive before the webhook does.
 * So the page reads the order from our API, and keeps polling while it is pending.
 *
 * @param {HTMLElement} root
 * @param {{ orderId: string|null, router: { navigate: (url: string) => void } }} config
 */
export function renderResult(root, { orderId, router }) {
  let timer = 0;
  let attempts = 0;
  let cleared = false;

  const card = h('div', { class: 'rs-card' }, h('p', { class: 'rs-note' }, 'Consultando tu pago…'));

  const page = h(
    'div',
    { class: 'co co--result' },
    topBar(router),
    h('main', { class: 'co-main' }, card),
  );
  root.append(page);

  if (!orderId) {
    renderMissing('No order reference was received.');
    return { destroy: () => stop() };
  }

  load();

  async function load() {
    try {
      const { order } = await fetchOrder(orderId);
      renderOrder(order);
      if (order.status === 'pending' && attempts < 8) {
        attempts += 1;
        timer = window.setTimeout(load, 3000);
      }
    } catch (error) {
      renderMissing(
        // @ts-expect-error status is attached by the api client
        error?.status === 404 ? 'No encontramos ese pedido.' : 'No pudimos cargar el pedido.',
      );
    }
  }

  /** @param {any} order */
  function renderOrder(order) {
    const paid = order.status === 'paid';
    const rejected = order.status === 'rejected' || order.status === 'failed';
    const pending = order.status === 'pending';

    if (paid && !cleared) {
      cleared = true;
      cart.clear();
    }

    const view = paid ? paidView(order) : pending ? pendingView(order) : rejected ? rejectedView(order) : paidView(order);
    replace(card, view);
  }

  /** @param {any} order */
  function statusBadge(state, label) {
    return h('span', { class: `rs-badge is-${state}` }, label);
  }

  function metaRow(label, value) {
    return h('div', { class: 'rs-meta' }, h('span', { class: 'rs-meta-label' }, label), h('span', { class: 'rs-meta-value' }, value));
  }

  /** @param {any} order */
  function summary(order) {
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
        h(
          'span',
          { class: 'co-line-price' },
          order.currency === 'ARS' ? `$ ${(item.unitPriceArs * item.quantity).toLocaleString('es-AR')}` : money(item.unitPriceUsd * item.quantity),
        ),
      ),
    );

    const ars = (value) => `$ ${Math.round(value).toLocaleString('es-AR')}`;

    return [
      h('div', { class: 'co-lines' }, items),
      h(
        'div',
        { class: 'co-totals' },
        h('div', { class: 'co-total-row is-muted' }, h('span', {}, 'Subtotal'), h('span', {}, ars(order.subtotalArs))),
        h(
          'div',
          { class: 'co-total-row is-muted' },
          h('span', {}, 'Shipping'),
          h('span', {}, order.shippingArs === 0 ? 'Gratis' : ars(order.shippingArs)),
        ),
        h('div', { class: 'co-total-row is-muted' }, h('span', {}, 'Tax'), h('span', {}, ars(order.taxArs))),
        h(
          'div',
          { class: 'co-total-row' },
          h('span', {}, 'Total'),
          h('span', { class: 'co-total-amount' }, ars(order.totalArs)),
        ),
      ),
    ];
  }

  /**
   * Orders API does not always expose the card number, so prefer last4 when
   * present and fall back to the payment method + installments.
   * @param {any} payment
   */
  function describePayment(payment) {
    if (!payment) return 'Mercado Pago';
    if (payment.last4) return `Tarjeta ····${payment.last4}`;
    const brand = payment.methodId
      ? String(payment.methodId).replace(/^./, (character) => character.toUpperCase())
      : null;
    const installments = payment.installments && payment.installments > 1 ? `${payment.installments}×` : null;
    if (brand && installments) return `${brand} · ${installments}`;
    if (brand) return brand;
    return 'Mercado Pago';
  }

  /** @param {any} order */
  function paidView(order) {
    const method = describePayment(order.payment);
    return [
      statusBadge('paid', 'Pago aprobado'),
      h('h1', { class: 'rs-title' }, '¡Gracias!'),
      h('p', { class: 'rs-lede' }, `El pedido ${order.id} quedó confirmado. Te enviamos el comprobante a ${order.customer.email}.`),
      h(
        'div',
        { class: 'rs-meta-grid' },
        metaRow('Pedido', order.id),
        metaRow('Fecha', formatDate(order.createdAt)),
        metaRow('Pago', method),
        metaRow('Entrega', '3 a 5 días hábiles'),
      ),
      ...summary(order),
      h(
        'div',
        { class: 'rs-actions' },
        h('a', { class: 'sm-btn', href: '/' }, 'Volver a la tienda'),
      ),
      h('p', { class: 'rs-fine' }, 'Te llega un email de confirmación. Los cambios se aceptan dentro de los 30 días, sin uso.'),
    ];
  }

  /** @param {any} order */
  function pendingView(order) {
    return [
      statusBadge('pending', 'Pago pendiente'),
      h('h1', { class: 'rs-title' }, 'Estamos esperando el pago.'),
      h(
        'p',
        { class: 'rs-lede' },
        'Si pagaste con Rapipago o Pago Fácil, se acredita dentro de un día hábil. ',
        'Esta página se actualiza sola y te avisamos por email apenas se apruebe.',
      ),
      h(
        'div',
        { class: 'rs-meta-grid' },
        metaRow('Pedido', order.id),
        metaRow('Fecha', formatDate(order.createdAt)),
        metaRow('Total', `$ ${Math.round(order.totalArs).toLocaleString('es-AR')}`),
        metaRow('Estado', order.payment?.statusDetail ?? 'pending'),
      ),
      ...summary(order),
      h(
        'div',
        { class: 'rs-actions' },
        h(
          'button',
          {
            class: 'sm-btn',
            type: 'button',
            onclick: () => {
              stop();
              load();
            },
          },
          'Actualizar',
        ),
        h('a', { class: 'co-edit', href: '/' }, 'Volver al muro'),
      ),
    ];
  }

  /** @param {any} order */
  function rejectedView(order) {
    return [
      statusBadge('rejected', 'Pago no completado'),
      h('h1', { class: 'rs-title' }, 'El pago no se completó.'),
      h(
        'p',
        { class: 'rs-lede' },
        order.payment?.statusDetail
          ? `Mercado Pago informó: ${order.payment.statusDetail}. Tu carrito sigue guardado, así que podés reintentar.`
          : 'Tu carrito sigue guardado, así que podés reintentar.',
      ),
      h(
        'div',
        { class: 'rs-meta-grid' },
        metaRow('Pedido', order.id),
        metaRow('Fecha', formatDate(order.createdAt)),
        metaRow('Total', `$ ${Math.round(order.totalArs).toLocaleString('es-AR')}`),
        metaRow('Estado', order.payment?.statusDetail ?? 'rejected'),
      ),
      h(
        'div',
        { class: 'rs-actions' },
        h('a', { class: 'sm-btn', href: '/checkout' }, 'Reintentar'),
        h('a', { class: 'co-edit', href: '/' }, 'Volver al muro'),
      ),
    ];
  }

  /** @param {string} message */
  function renderMissing(message) {
    stop();
    replace(
      card,
      statusBadge('unknown', 'Nothing to show'),
      h('h1', { class: 'rs-title' }, 'No encontramos ese pedido.'),
      h('p', { class: 'rs-lede' }, message),
      h('div', { class: 'rs-actions' }, h('a', { class: 'sm-btn', href: '/' }, 'Volver al muro')),
    );
  }

  function stop() {
    if (timer) window.clearTimeout(timer);
    timer = 0;
  }

  return {
    destroy() {
      stop();
      root.replaceChildren();
    },
  };
}

/** @param {{ navigate: (url: string) => void }} router */
function topBar(router) {
  const logo = h('button', { class: 'sm-logo', type: 'button', 'aria-label': `${shop.wordmark} home` }, brandMark({ height: 22 }));
  logo.addEventListener('click', () => router.navigate('/'));
  return h('header', { class: 'co-top' }, logo, h('a', { class: 'co-back', href: '/' }, '← Volver al muro'));
}
