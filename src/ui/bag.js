import { h, replace } from '../lib/dom.js';
import { formatArs, money, usdToArs } from '../lib/format.js';
import { brandMark } from './brand.js';
import { cart } from '../lib/store.js';

/**
 * Bag drawer. Same white slide-over as the reference store, wired to the real
 * cart: quantities, removal, subtotal, checkout.
 *
 * @param {{
 *   root: HTMLElement,
 *   onCheckout: () => void,
 *   onOpenProduct: (slug: string) => void,
 *   onOpenChange: (open: boolean) => void,
 * }} config
 */
export function createBag({ root, usdArsRate = 0, onCheckout, onOpenProduct, onOpenChange }) {
  let open = false;
  let lastFocus = /** @type {HTMLElement|null} */ (null);

  const scrim = h('div', { class: 'sm-scrim', 'data-ui': '1' });
  const title = h('span', { class: 'sm-bag-title' }, 'Carrito (0)');
  const closeButton = h('button', { class: 'sm-bag-close', type: 'button' }, 'Cerrar');
  const list = h('div', { class: 'sm-bag-list sm-scroll', 'data-scroll': '1' });
  const total = h('span', { class: 'sm-bag-amount' }, money(0));
  const checkout = h('button', { class: 'sm-btn sm-bag-checkout', type: 'button', disabled: true }, 'Ir a pagar');

  const el = h(
    'aside',
    { class: 'sm-bag', 'data-ui': '1', role: 'dialog', 'aria-label': 'Carrito', 'aria-hidden': 'true' },
    h(
      'div',
      { class: 'sm-bag-head' },
      h(
        'div',
        { class: 'sm-bag-head-main' },
        brandMark({ height: 18, variant: 'light', className: 'brand-mark sm-bag-brand' }),
        title,
      ),
      closeButton,
    ),
    list,
    h(
      'div',
      { class: 'sm-bag-foot' },
      h('div', { class: 'sm-bag-total' }, h('span', {}, 'Subtotal'), total),
      checkout,
      h('span', { class: 'sm-bag-note' }, 'El envío y los impuestos se calculan en el pago.'),
    ),
  );

  root.append(scrim, el);

  scrim.addEventListener('click', () => api.close());
  closeButton.addEventListener('click', () => api.close());
  checkout.addEventListener('click', () => {
    api.close();
    onCheckout();
  });

  /** @param {import('../lib/store.js').CartItem[]} items */
  function renderItems(items) {
    title.textContent = `Carrito (${items.reduce((sum, item) => sum + item.quantity, 0)})`;
    total.textContent = money(cart.subtotal());
    const isEmpty = items.length === 0;
    checkout.disabled = isEmpty;
    el.classList.toggle('is-empty', isEmpty);

    if (isEmpty) {
      replace(list, h('div', { class: 'sm-bag-empty' }, 'Tu carrito está vacío.'));
      return;
    }

    replace(list, items.map(buildLine));
  }

  /** @param {import('../lib/store.js').CartItem} item */
  function buildLine(item) {
    const thumb = h(
      'div',
      { class: 'sm-bag-thumb' },
      item.image ? h('img', { src: item.image, alt: '', loading: 'lazy' }) : null,
    );

    const name = h('span', { class: 'sm-bag-name' }, item.name);
    if (item.slug) {
      name.classList.add('is-link');
      name.addEventListener('click', () => {
        api.close();
        onOpenProduct(item.slug);
      });
    }

    const stepper = h(
      'div',
      { class: 'sm-bag-stepper' },
      h(
        'button',
        {
          class: 'sm-q',
          type: 'button',
          'aria-label': `Restar uno a ${item.name}`,
          onclick: () => cart.setQuantity(item.id, item.quantity - 1),
        },
        '−',
      ),
      h('span', { class: 'sm-bag-qty' }, item.quantity),
      h(
        'button',
        {
          class: 'sm-q',
          type: 'button',
          'aria-label': `Sumar uno a ${item.name}`,
          onclick: () => cart.setQuantity(item.id, item.quantity + 1),
          disabled: item.quantity >= 9,
        },
        '+',
      ),
      h(
        'button',
        { class: 'sm-bag-remove', type: 'button', onclick: () => cart.remove(item.id) },
        'Quitar',
      ),
    );

    return h(
      'div',
      { class: 'sm-bag-line' },
      thumb,
      h(
        'div',
        { class: 'sm-bag-detail' },
        name,
        h('span', { class: 'sm-bag-size' }, `Talle ${item.size}`),
        stepper,
      ),
      h(
        'span',
        { class: 'sm-bag-price' },
        money(item.price * item.quantity),
        usdArsRate > 0
          ? h('span', { class: 'sm-bag-price-ars' }, formatArs(usdToArs(item.price * item.quantity, usdArsRate)))
          : null,
      ),
    );
  }

  const unsubscribe = cart.subscribe(renderItems);

  const api = {
    el,
    open() {
      if (open) return;
      open = true;
      lastFocus = /** @type {HTMLElement|null} */ (document.activeElement);
      el.classList.add('is-open');
      scrim.classList.add('is-open');
      el.setAttribute('aria-hidden', 'false');
      open = true;
      onOpenChange(true);
      window.setTimeout(() => closeButton.focus({ preventScroll: true }), 60);
    },
    close() {
      if (!open) return;
      open = false;
      el.classList.remove('is-open');
      scrim.classList.remove('is-open');
      el.setAttribute('aria-hidden', 'true');
      onOpenChange(false);
      lastFocus?.focus?.({ preventScroll: true });
    },
    isOpen() {
      return open;
    },
    destroy() {
      unsubscribe();
      scrim.remove();
      el.remove();
    },
  };

  return api;
}
