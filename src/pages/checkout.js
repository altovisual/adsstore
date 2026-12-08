import { h, replace } from '../lib/dom.js';
import { brandMark } from '../ui/brand.js';
import {
  cardLast4,
  expiryIsFuture,
  formatArs,
  formatCardNumber,
  formatExpiry,
  money,
  passesLuhn,
  usdToArs,
} from '../lib/format.js';
import { cart, orders } from '../lib/store.js';
import { shop } from '../data/shop.js';
import { priceLines } from '../data/pricing.js';
import { createCheckout } from '../lib/api.js';

/**
 * Checkout.
 *
 * One page, three blocks (contact, shipping, payment) and an order summary.
 * Validation is client-side; where the card is handled depends on the payment
 * mode the server reports (demo validates locally, Mercado Pago hosts the card).
 *
 * @param {HTMLElement} root
 * @param {{ router: { navigate: (url: string) => void }, products: any[], usdArsRate: number }} config
 */
export function renderCheckout(root, { router, products, usdArsRate = 0, paymentConfig = { mode: 'demo' } }) {
  const items = cart.items();

  if (items.length === 0) {
    root.append(
      h(
        'div',
        { class: 'co co--empty' },
        topBar(router),
        h(
          'div',
          { class: 'co-empty' },
          h('span', { class: 'co-empty-title' }, 'Your bag is empty.'),
          h('p', { class: 'co-empty-body' }, 'Add a pair from the wall and come back to check out.'),
          h('a', { class: 'sm-btn', href: '/' }, 'Back to the wall'),
        ),
      ),
    );
    return { destroy: () => root.replaceChildren() };
  }

  /* ------------------------------ field spec ------------------------------ */

  /** @typedef {{ name: string, label: string, type?: string, autocomplete?: string, inputmode?: string, maxlength?: number, placeholder?: string, span?: 'full', options?: string[], validate: (value: string) => string|null, format?: (value: string) => string }} FieldSpec */

  /** @type {FieldSpec[]} */
  const specs = [
    {
      name: 'email',
      label: 'Correo electrónico',
      type: 'email',
      autocomplete: 'email',
      inputmode: 'email',
      placeholder: 'tu@email.com',
      span: 'full',
      validate: (value) =>
        /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim()) ? null : 'Ingresá un email válido',
    },
    {
      name: 'firstName',
      label: 'Nombre',
      autocomplete: 'given-name',
      validate: (value) => (value.trim().length >= 2 ? null : 'Ingresá tu nombre'),
    },
    {
      name: 'lastName',
      label: 'Apellido',
      autocomplete: 'family-name',
      validate: (value) => (value.trim().length >= 2 ? null : 'Ingresá tu apellido'),
    },
    {
      name: 'address1',
      label: 'Dirección',
      autocomplete: 'address-line1',
      placeholder: 'Calle y número',
      span: 'full',
      validate: (value) => (value.trim().length >= 4 ? null : 'Ingresá tu dirección'),
    },
    {
      name: 'address2',
      label: 'Piso / depto (opcional)',
      autocomplete: 'address-line2',
      span: 'full',
      validate: () => null,
    },
    {
      name: 'city',
      label: 'Ciudad',
      autocomplete: 'address-level2',
      validate: (value) => (value.trim().length >= 2 ? null : 'Ingresá tu ciudad'),
    },
    {
      name: 'postalCode',
      label: 'Código postal',
      autocomplete: 'postal-code',
      inputmode: 'numeric',
      maxlength: 12,
      validate: (value) => (/^[A-Za-z0-9][A-Za-z0-9 -]{2,11}$/.test(value.trim()) ? null : 'Ingresá un código postal válido'),
    },
    {
      name: 'country',
      label: 'País',
      autocomplete: 'country-name',
      options: shop.countries,
      span: 'full',
      validate: (value) => (shop.countries.includes(value) ? null : 'Elegí un país'),
    },
    {
      name: 'cardName',
      label: 'Nombre en la tarjeta',
      autocomplete: 'cc-name',
      span: 'full',
      validate: (value) => (value.trim().length >= 2 ? null : 'Ingresá el nombre impreso en la tarjeta'),
    },
    {
      name: 'cardNumber',
      label: 'Número de tarjeta',
      autocomplete: 'cc-number',
      inputmode: 'numeric',
      maxlength: 23,
      placeholder: '4242 4242 4242 4242',
      span: 'full',
      format: formatCardNumber,
      validate: (value) => (passesLuhn(value) ? null : 'Ingresá un número de tarjeta válido'),
    },
    {
      name: 'expiry',
      label: 'Vencimiento',
      autocomplete: 'cc-exp',
      inputmode: 'numeric',
      maxlength: 5,
      placeholder: 'MM/YY',
      format: formatExpiry,
      validate: (value) => (expiryIsFuture(value) ? null : 'Ingresá una fecha MM/AA futura'),
    },
    {
      name: 'cvc',
      label: 'Código de seguridad',
      autocomplete: 'cc-csc',
      inputmode: 'numeric',
      maxlength: 4,
      placeholder: '123',
      validate: (value) => (/^\d{3,4}$/.test(value.trim()) ? null : 'Ingresá los 3 o 4 dígitos'),
    },
  ];

  /** @type {Map<string, { input: HTMLInputElement|HTMLSelectElement, field: HTMLElement, error: HTMLElement, spec: FieldSpec }>} */
  const controls = new Map();

  /** @param {FieldSpec} spec */
  function buildField(spec) {
    const id = `co-${spec.name}`;
    let control;
    if (spec.options) {
      control = h(
        'select',
        { id, name: spec.name, autocomplete: spec.autocomplete ?? 'off' },
        h('option', { value: '' }, 'Elegí…'),
        spec.options.map((option) => h('option', { value: option }, option)),
      );
    } else {
      control = h('input', {
        id,
        name: spec.name,
        type: spec.type ?? 'text',
        autocomplete: spec.autocomplete ?? 'off',
        inputmode: spec.inputmode ?? null,
        maxlength: spec.maxlength ?? null,
        placeholder: spec.placeholder ?? null,
        spellcheck: 'false',
      });
    }

    const error = h('span', { class: 'co-error', role: 'alert' });
    const field = h(
      'div',
      { class: `co-field${spec.span === 'full' ? ' co-field--full' : ''}` },
      h('label', { for: id }, spec.label),
      control,
      error,
    );

    const entry = { input: /** @type {any} */ (control), field, error, spec };
    controls.set(spec.name, entry);

    control.addEventListener('input', () => {
      if (spec.format) {
        const formatted = spec.format(control.value);
        if (formatted !== control.value) {
          control.value = formatted;
          control.setSelectionRange(formatted.length, formatted.length);
        }
      }
      if (field.classList.contains('is-invalid')) validateField(spec.name, { silent: true });
    });
    control.addEventListener('blur', () => validateField(spec.name, { silent: true }));
    control.addEventListener('change', () => {
      if (field.classList.contains('is-invalid')) validateField(spec.name, { silent: true });
    });

    return field;
  }

  /**
   * @param {string} name
   * @param {{ silent?: boolean }} [options]
   */
  function validateField(name, { silent = false } = {}) {
    const entry = controls.get(name);
    if (!entry) return true;
    const message = entry.spec.validate(entry.input.value);
    entry.field.classList.toggle('is-invalid', !!message);
    entry.field.classList.toggle('is-valid', !message && entry.input.value.trim().length > 0);
    entry.error.textContent = message ?? '';
    entry.input.setAttribute('aria-invalid', message ? 'true' : 'false');
    if (message && !silent) {
      entry.field.classList.remove('is-shaking');
      void entry.field.offsetWidth;
      entry.field.classList.add('is-shaking');
      window.setTimeout(() => entry.field.classList.remove('is-shaking'), 500);
    } else {
      entry.field.classList.remove('is-shaking');
    }
    return !message;
  }

  function validateAll() {
    let firstInvalid = null;
    for (const spec of specs) {
      // Los datos de tarjeta ya no se piden: en Mercado Pago los toma su
      // checkout y en modo demo no se reciben datos de pago.
      if (cardFieldNames.has(spec.name)) continue;
      const ok = validateField(spec.name);
      if (!ok && !firstInvalid) firstInvalid = controls.get(spec.name);
    }
    firstInvalid?.input.focus({ preventScroll: false });
    firstInvalid?.field.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return !firstInvalid;
  }

  /* -------------------------------- layout -------------------------------- */

  const form = h('form', { class: 'co-form', novalidate: 'true' });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    placeOrder();
  });

  const contact = group('Contacto', '1', [buildField(specs[0])]);
  const shipping = group('Envío', '2', specs.slice(1, 8).map(buildField));

  const cardFields = specs.slice(8);
  const cardFieldNames = new Set(cardFields.map((spec) => spec.name));

  const paymentGrid = h('div', { class: 'co-grid' });
  const paymentNote = h('p', { class: 'co-note' });
  const payment = h(
    'section',
    { class: 'co-group' },
    h(
      'div',
      { class: 'co-group-head' },
      h('span', { class: 'co-step' }, '3'),
      h('h2', { class: 'co-group-title' }, 'Pago'),
    ),
    paymentGrid,
    paymentNote,
  );

  /** @type {'demo'|'mercadopago'} */
  const paymentMode = paymentConfig.mode === 'mercadopago' ? 'mercadopago' : 'demo';
  const rate = Number(usdArsRate) > 0 ? Number(usdArsRate) : Number(paymentConfig.usdArsRate) || 0;

  /**
   * In demo mode the page collects a card and validates it locally.
   * In Mercado Pago mode the card is entered on Mercado Pago's hosted checkout,
   * so the form only carries contact + shipping.
   */
  function renderPayment() {
    const remote = paymentMode === 'mercadopago';
    replace(paymentGrid, remote ? [mercadoPagoBlock()] : [demoBlock()]);
    paymentNote.textContent = remote
      ? 'El cobro se hace en pesos argentinos. Podés volver para revisar tu carrito: el pedido se crea cuando confirmás el pago.'
      : 'Pago de prueba: no se pide ni se procesa ningún dato de tarjeta. No se cobra nada.';
  }

  /**
   * Modo demo: no se piden datos de tarjeta. Pedirlos confunde y hace pensar
   * que la tienda los guarda.
   */
  function demoBlock() {
    return h(
      'div',
      { class: 'co-field co-field--full' },
      h(
        'div',
        { class: 'co-demo' },
        h('span', { class: 'co-demo-badge' }, 'Modo demostración'),
        h(
          'p',
          { class: 'co-demo-text' },
          'Esta tienda está en modo prueba. Al confirmar, el pedido se registra igual y lo podés ver en el panel, pero no se cobra nada ni se piden datos de tarjeta.',
        ),
      ),
    );
  }

  function mercadoPagoBlock() {
    return h(
      'div',
      { class: 'co-field co-field--full' },
      h(
        'div',
        { class: 'co-mp' },
        h(
          'span',
          { class: 'co-mp-badge' },
          h('span', { class: 'co-mp-logo', 'aria-hidden': 'true' }),
          'Mercado Pago',
        ),
        h(
          'p',
          { class: 'co-mp-text' },
          'Te llevamos a Mercado Pago para pagar con tarjeta de crédito o débito, Rapipago, Pago Fácil o dinero en cuenta.',
        ),
        h(
          'p',
          { class: 'co-mp-fine' },
          'Los datos de la tarjeta se cargan en Mercado Pago: esta tienda nunca los ve ni los guarda.',
        ),
      ),
    );
  }

  const summary = h('aside', { class: 'co-summary', 'aria-label': 'Resumen del pedido' });
  const summaryAlert = h('p', { class: 'co-alert', role: 'alert', hidden: true });
  // Logo de Mercado Pago: sólo cuando el pago pasa por su checkout.
  const payLogo = h('img', {
    class: 'pay-logo',
    src: '/brand/mercadopago.svg',
    alt: '',
    width: '20',
    height: '20',
    hidden: true,
  });
  const placeLabel = h('span', { class: 'co-place-label' }, `Confirmar pedido · ${money(cart.totals().total)}`);
  // Capa decorativa de la ola: no participa del layout ni de la accesibilidad.
  const placeWave = h('span', { class: 'co-place-wave', 'aria-hidden': 'true' });
  const placeButton = h(
    'button',
    { class: 'co-place', type: 'submit', form: 'co-form' },
    placeWave,
    payLogo,
    placeLabel,
  );

  renderPayment();
  form.append(contact, shipping, payment);
  renderSummary();

  const page = h(
    'div',
    { class: 'co' },
    topBar(router),
    h(
      'main',
      { class: 'co-main' },
      h(
        'div',
        { class: 'co-cols' },
        h(
          'section',
          { class: 'co-left' },
          h('h1', { class: 'co-title' }, 'Finalizar compra'),
          h('p', { class: 'co-lede' }, 'Enviamos en 24 a 48 h. Cambios y devoluciones dentro de los 30 días.'),
          form,
        ),
        summary,
      ),
    ),
  );

  form.id = 'co-form';
  root.append(page);

  /** @param {string} title @param {string} step @param {HTMLElement[]} children */
  function group(title, step, children) {
    return h(
      'section',
      { class: 'co-group' },
      h(
        'div',
        { class: 'co-group-head' },
        h('span', { class: 'co-step' }, step),
        h('h2', { class: 'co-group-title' }, title),
      ),
      h('div', { class: 'co-grid' }, children),
    );
  }

  function renderSummary() {
    // The bag is always priced in ARS (the currency actually charged) with the
    // catalog USD amount underneath, at the rate the server reported.
    const priced = priceLines(cart.items(), { products, usdArsRate: rate });
    const totals = cart.totals();

    const lines = cart.items().map((item) =>
      h(
        'div',
        { class: 'co-line' },
        h('div', { class: 'co-line-thumb' }, h('img', { src: item.image, alt: '', loading: 'lazy' })),
        h(
          'div',
          { class: 'co-line-body' },
          h('span', { class: 'co-line-name' }, item.name),
          h('span', { class: 'co-line-meta' }, `Talle ${item.size} · ${item.quantity} u.`),
        ),
        h(
          'span',
          { class: 'co-line-price' },
          formatArs(usdToArs(item.price * item.quantity, rate)),
          h('span', { class: 'co-line-price-usd' }, money(item.price * item.quantity)),
        ),
      ),
    );

    const subtotalText = formatArs(priced.subtotalArs);
    const shippingText = priced.shippingArs === 0 ? 'Gratis' : formatArs(priced.shippingArs);
    const taxText = formatArs(priced.taxArs);
    const totalText = formatArs(priced.totalArs);

    const remote = paymentMode === 'mercadopago';
    payLogo.hidden = !remote;
    placeLabel.textContent = remote
      ? `Pagar con Mercado Pago · ${totalText}`
      : `Confirmar pedido · ${totalText}`;

    replace(
      summary,
      h(
        'div',
        { class: 'co-summary-head' },
        h('span', { class: 'co-summary-title' }, 'Resumen del pedido'),
        h('span', { class: 'co-summary-count' }, `${cart.count()} ${cart.count() === 1 ? 'producto' : 'productos'}`),
      ),
      h('div', { class: 'co-lines' }, lines),
      h(
        'div',
        { class: 'co-totals' },
        row('Subtotal', subtotalText),
        row('Envío', shippingText),
        row('Impuestos', taxText),
        h(
          'div',
          { class: 'co-total-row' },
          h('span', {}, 'Total'),
          h('span', { class: 'co-total-amount' }, totalText),
        ),
      ),
      placeButton,
      summaryAlert,
      h(
        'p',
        { class: 'co-fineprint' },
        rate > 0
          ? `Se cobra en pesos · 1 USD = ${rate.toLocaleString('es-AR')} ARS · ≈ US$ ${priced.totalUsd.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : 'El envío y los impuestos se calculan al finalizar la compra.',
      ),
      h('a', { class: 'co-edit', href: '/' }, 'Editar carrito'),
    );
  }

  /** @param {string} message */
  function showError(message) {
    summaryAlert.textContent = message;
    summaryAlert.hidden = false;
  }

  function clearError() {
    summaryAlert.textContent = '';
    summaryAlert.hidden = true;
  }

  /** @param {string} label @param {string} value */
  function row(label, value) {
    return h('div', { class: 'co-total-row is-muted' }, h('span', {}, label), h('span', {}, value));
  }

  let busy = false;
  /**
   * Ola de distorsión al confirmar el pago (inspirada en Runeglow «distortion
   * waves»): una franja de color barre el botón y el contenido se inclina un
   * instante. Devuelve una promesa que resuelve cuando termina.
   * @returns {Promise<void>}
   */
  function playPayWave() {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
    placeButton.classList.remove('is-waving');
    // Fuerza un reflow para poder re-disparar la animación.
    void placeButton.offsetWidth;
    placeButton.classList.add('is-waving');
    return new Promise((resolve) => {
      window.setTimeout(() => {
        placeButton.classList.remove('is-waving');
        resolve();
      }, 780);
    });
  }

  function placeOrder() {
    if (busy) return;
    if (!validateAll()) return;
    busy = true;
    placeButton.disabled = true;
    clearError();
    const waveDone = playPayWave();

    const value = (/** @type {string} */ name) => controls.get(name)?.input.value.trim() ?? '';
    const customer = {
      email: value('email'),
      firstName: value('firstName'),
      lastName: value('lastName'),
      address1: value('address1'),
      address2: value('address2'),
      city: value('city'),
      postalCode: value('postalCode'),
      country: value('country'),
    };

    /* Mercado Pago: the server creates the preference and we redirect. */
    if (paymentMode === 'mercadopago') {
      placeLabel.textContent = 'Iniciando el pago…';
      createCheckout({
        items: cart.items().map((item) => ({ slug: item.slug, size: item.size, quantity: item.quantity })),
        customer,
      })
        .then(async (result) => {
          if (result?.initPoint) {
            // Dejamos que la ola termine antes de salir del sitio.
            await waveDone;
            window.location.assign(result.initPoint);
            return;
          }
          throw new Error('Mercado Pago did not return a payment URL.');
        })
        .catch((error) => {
          busy = false;
          placeButton.disabled = false;
          renderSummary();
          showError(error?.message ?? 'No pudimos iniciar el pago. Probá de nuevo.');
        });
      return;
    }

    /* Demo: create the order locally, no payment provider. */
    const snapshot = cart.items();
    window.setTimeout(() => {
      const order = orders.create({
        items: snapshot,
        customer: {
          ...customer,
          name: [customer.firstName, customer.lastName].filter(Boolean).join(' ').trim(),
        },
        cardLast4: '0000',
        rate,
      });
      cart.clear();
      router.navigate(`/order/${order.id}`);
    }, 900);
  }

  return {
    destroy() {
      root.replaceChildren();
    },
  };
}

/** @param {{ navigate: (url: string) => void }} router */
function topBar(router) {
  const logo = h('button', { class: 'sm-logo', type: 'button', 'aria-label': `${shop.wordmark} home` }, brandMark({ height: 22 }));
  logo.addEventListener('click', () => router.navigate('/'));
  return h(
    'header',
    { class: 'co-top' },
    logo,
    h('a', { class: 'co-back', href: '/' }, '← Volver al muro'),
  );
}
