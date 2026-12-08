import { h, replace } from '../lib/dom.js';
import { formatArs, money, usdToArs } from '../lib/format.js';
import { shop } from '../data/shop.js';
import {
  adminCreateProduct,
  adminCustomers,
  adminDeleteProduct,
  adminLogin,
  adminLogout,
  adminOrders,
  adminOverview,
  adminProducts,
  adminRefreshRate,
  adminSession,
  adminUpdateOrder,
  adminUpdateProduct,
  adminUploadImage,
} from '../lib/api.js';
import { refreshCatalog } from '../data/catalog.js';
import { SECTIONS } from '../data/sections.js';
import { brandMark } from '../ui/brand.js';

/**
 * Panel de administración.
 *
 * Cuatro vistas sobre los mismos datos: resumen (KPIs y embudo), pedidos (con
 * estado de envío), clientes y catálogo. Todo sale de `data/orders.json`,
 * `data/catalog.json` y los contadores de tráfico; no hay métricas de relleno.
 *
 * @param {HTMLElement} root
 * @param {{ router: { navigate: (url: string) => void } }} config
 */
export function renderAdmin(root, { router }) {
  const page = h('div', { class: 'ad' });
  root.append(page);

  const state = {
    enabled: false,
    authenticated: false,
    rate: null,
    tab: /** @type {'overview'|'orders'|'customers'|'products'} */ ('overview'),
    days: 30,
    overview: null,
    orders: [],
    customers: [],
    products: [],
    orderFilter: 'all',
    query: '',
    loading: false,
    error: /** @type {string|null} */ (null),
  };

  boot();

  /* -------------------------------- carga --------------------------------- */

  async function boot() {
    try {
      const session = await adminSession();
      state.enabled = Boolean(session.enabled);
      state.authenticated = Boolean(session.authenticated);
      state.rate = session.rate ?? null;
    } catch {
      state.enabled = false;
    }

    if (!state.enabled) {
      renderDisabled();
      return;
    }
    if (!state.authenticated) {
      renderLogin();
      return;
    }
    await loadAll();
    renderDashboard();
  }

  async function loadAll() {
    state.loading = true;
    try {
      const [overview, orders, customers, products] = await Promise.all([
        adminOverview(state.days),
        adminOrders({ status: 'all' }),
        adminCustomers(),
        adminProducts(),
      ]);
      state.overview = overview;
      state.orders = Array.isArray(orders?.orders) ? orders.orders : [];
      state.customers = Array.isArray(customers?.customers) ? customers.customers : [];
      state.products = Array.isArray(products?.products) ? products.products : [];
      state.error = null;
    } catch (error) {
      state.error = error?.message ?? 'No se pudieron cargar los datos';
    } finally {
      state.loading = false;
    }
  }

  function rateValue() {
    return Number(state.rate?.rate) || 0;
  }

  /* ------------------------------- pantallas ------------------------------- */

  function renderDisabled() {
    replace(
      page,
      h(
        'div',
        { class: 'ad-center' },
        h('span', { class: 'ad-brand' }, brandMark({ height: 24 })),
        h('h1', { class: 'ad-title' }, 'Panel deshabilitado'),
        h(
          'p',
          { class: 'ad-lede' },
          'Falta definir ADMIN_PASSWORD en el archivo .env del servidor. Reiniciá el servidor después de agregarla.',
        ),
        h('a', { class: 'sm-btn', href: '/' }, 'Volver a la tienda'),
      ),
    );
  }

  function renderLogin() {
    const input = h('input', {
      type: 'password',
      id: 'ad-password',
      autocomplete: 'current-password',
      placeholder: '••••••••',
    });
    const error = h('p', { class: 'co-error', role: 'alert' });
    const submit = h('button', { class: 'sm-btn', type: 'submit' }, 'Entrar');

    const form = h(
      'form',
      { class: 'ad-login' },
      h('label', { for: 'ad-password' }, 'Contraseña'),
      input,
      error,
      submit,
    );

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      submit.disabled = true;
      error.textContent = '';
      try {
        await adminLogin(input.value);
        await boot();
      } catch (failure) {
        error.textContent = failure?.message ?? 'No se pudo iniciar sesión';
        submit.disabled = false;
        input.select();
      }
    });

    replace(
      page,
      h(
        'div',
        { class: 'ad-center' },
        h('span', { class: 'ad-brand' }, brandMark({ height: 24 })),
        h('h1', { class: 'ad-title' }, 'Panel'),
        h('p', { class: 'ad-lede' }, 'Ingresá la contraseña de administración para ver ventas y editar el catálogo.'),
        form,
        h('a', { class: 'co-edit', href: '/' }, '← Volver a la tienda'),
      ),
    );

    input.focus();
  }

  /* -------------------------------- shell --------------------------------- */

  function renderDashboard() {
    const tabs = [
      ['overview', 'Resumen'],
      ['orders', 'Pedidos'],
      ['customers', 'Clientes'],
      ['products', 'Productos'],
    ];

    const header = h(
      'header',
      { class: 'ad-top' },
      h(
        'div',
        { class: 'ad-top-left' },
        h('button', { class: 'sm-logo', type: 'button', onclick: () => router.navigate('/') }, brandMark({ height: 20 })),
        h(
          'nav',
          { class: 'ad-tabs', role: 'tablist' },
          tabs.map(([id, label]) =>
            h(
              'button',
              {
                class: `ad-tab${state.tab === id ? ' is-active' : ''}`,
                type: 'button',
                role: 'tab',
                'aria-selected': state.tab === id ? 'true' : 'false',
                onclick: () => {
                  state.tab = /** @type {any} */ (id);
                  renderDashboard();
                },
              },
              label,
            ),
          ),
        ),
      ),
      h(
        'div',
        { class: 'ad-top-actions' },
        h(
          'span',
          { class: 'ad-rate' },
          rateValue() > 0
            ? h('span', {}, 'USD 1 = ', h('strong', {}, formatArs(rateValue())), h('small', { class: 'ad-rate-src' }, state.rate?.source === 'binance-p2p' ? 'Binance P2P' : 'respaldo'))
            : h('span', {}, 'Cotización no disponible'),
        ),
        h(
          'button',
          {
            class: 'ad-ghost',
            type: 'button',
            title: 'Actualizar cotización y datos',
            onclick: async (event) => {
              const button = /** @type {HTMLButtonElement} */ (event.currentTarget);
              button.disabled = true;
              try {
                const payload = await adminRefreshRate();
                state.rate = payload?.rate ?? state.rate;
                await loadAll();
                renderDashboard();
              } finally {
                button.disabled = false;
              }
            },
          },
          '↻',
        ),
        h('a', { class: 'ad-ghost', href: '/', target: '_blank', rel: 'noreferrer' }, 'Ver tienda'),
        h(
          'button',
          {
            class: 'ad-ghost',
            type: 'button',
            onclick: async () => {
              await adminLogout();
              state.authenticated = false;
              renderLogin();
            },
          },
          'Salir',
        ),
      ),
    );

    const content = h('main', { class: 'ad-main' });
    if (state.error) {
      content.append(h('p', { class: 'co-alert' }, state.error));
    }
    replace(content, state.tab === 'orders' ? renderOrders() : state.tab === 'customers' ? renderCustomers() : state.tab === 'products' ? renderProducts() : renderOverview());

    replace(page, header, content);
  }

  /* -------------------------------- resumen ------------------------------- */

  function renderOverview() {
    const overview = state.overview;
    if (!overview) return h('p', { class: 'ad-empty' }, 'Cargando…');
    const { kpis, series, topProducts, paymentMix } = overview;

    const card = (label, value, hint, tone = '') =>
      h(
        'div',
        { class: `ad-kpi${tone ? ` is-${tone}` : ''}` },
        h('span', { class: 'ad-kpi-label' }, label),
        h('span', { class: 'ad-kpi-value' }, value),
        hint ? h('span', { class: 'ad-kpi-hint' }, hint) : null,
      );

    const kpisRow = h(
      'div',
      { class: 'ad-kpis' },
      card('Ventas', formatArs(kpis.revenueArs), `${kpis.paidOrders} pedido${kpis.paidOrders === 1 ? '' : 's'} pagado${kpis.paidOrders === 1 ? '' : 's'}`),
      card('Pedidos', String(kpis.orders), `${kpis.pending} pendientes · ${kpis.rejected} rechazados`),
      card('Ticket promedio', kpis.avgOrderArs == null ? '—' : formatArs(kpis.avgOrderArs), `${kpis.unitsSold} unidades vendidas`),
      card(
        'Conversión',
        kpis.conversionFromCheckout == null ? '—' : `${(kpis.conversionFromCheckout * 100).toFixed(1)}%`,
        kpis.conversionFromCheckout == null ? 'sin datos de checkout' : `${overview.traffic.checkoutStarts} checkouts iniciados`,
      ),
      card(
        'A despachar',
        String(kpis.pendingShipments),
        kpis.pendingShipments === 1 ? 'pedido pagado sin enviar' : 'pedidos pagados sin enviar',
        kpis.pendingShipments > 0 ? 'warn' : '',
      ),
    );

    const maxRevenue = Math.max(1, ...series.map((day) => day.revenueArs));
    const chart = h(
      'div',
      { class: 'ad-chart' },
      series.map((day) =>
        h(
          'div',
          { class: 'ad-bar', title: `${day.date}: ${formatArs(day.revenueArs)} · ${day.orders} pedidos` },
          h('i', { style: { height: `${Math.max(day.revenueArs > 0 ? 6 : 1, (day.revenueArs / maxRevenue) * 100)}%` } }),
        ),
      ),
    );

    const labels = h(
      'div',
      { class: 'ad-chart-labels' },
      series.map((day, index) =>
        h(
          'span',
          { class: 'ad-chart-label' },
          index % Math.ceil(series.length / 6) === 0 || index === series.length - 1
            ? day.date.slice(5).replace('-', '/')
            : '',
        ),
      ),
    );

    const top = h(
      'div',
      { class: 'ad-list-block' },
      h('h3', { class: 'ad-block-title' }, 'Más vendidos'),
      topProducts.length === 0
        ? h('p', { class: 'ad-empty' }, 'Todavía no hay ventas pagadas en este período.')
        : h(
            'div',
            { class: 'ad-rank' },
            topProducts.map((product) => {
              const share = topProducts[0].revenueArs > 0 ? product.revenueArs / topProducts[0].revenueArs : 0;
              return h(
                'div',
                { class: 'ad-rank-row' },
                h('span', { class: 'ad-rank-name' }, product.name),
                h(
                  'span',
                  { class: 'ad-rank-bar' },
                  h('i', { style: { width: `${Math.max(3, share * 100)}%` } }),
                ),
                h('span', { class: 'ad-rank-value' }, formatArs(product.revenueArs)),
                h('span', { class: 'ad-rank-units' }, `${product.units} u.`),
              );
            }),
          ),
    );

    const payMix = h(
      'div',
      { class: 'ad-list-block' },
      h('h3', { class: 'ad-block-title' }, 'Medios de pago'),
      paymentMix.length === 0
        ? h('p', { class: 'ad-empty' }, 'Sin pagos acreditados.')
        : h(
            'div',
            { class: 'ad-rank' },
            paymentMix.map((entry) =>
              h(
                'div',
                { class: 'ad-rank-row' },
                h('span', { class: 'ad-rank-name' }, methodLabel(entry.method)),
                h('span', { class: 'ad-rank-bar' }, h('i', { style: { width: `${Math.max(3, entry.share * 100)}%` } })),
                h('span', { class: 'ad-rank-value' }, `${Math.round(entry.share * 100)}%`),
                h('span', { class: 'ad-rank-units' }, `${entry.orders} p.`),
              ),
            ),
          ),
    );

    const recent = state.orders.slice(0, 6);

    return h(
      'div',
      { class: 'ad-view' },
      h(
        'div',
        { class: 'ad-head' },
        h('h1', { class: 'ad-title ad-title--sm' }, 'Resumen'),
        h('span', { class: 'ad-count' }, `últimos ${state.overview.range.days} días`),
        h(
          'div',
          { class: 'ad-segmented' },
          [7, 30, 90].map((days) =>
            h(
              'button',
              {
                class: `ad-seg${state.days === days ? ' is-active' : ''}`,
                type: 'button',
                onclick: async () => {
                  state.days = days;
                  await loadAll();
                  renderDashboard();
                },
              },
              `${days} d`,
            ),
          ),
        ),
      ),
      kpisRow,
      h(
        'section',
        { class: 'ad-panel' },
        h(
          'div',
          { class: 'ad-panel-head' },
          h('h3', { class: 'ad-block-title' }, 'Ventas por día'),
          h('span', { class: 'ad-meta' }, 'solo pedidos pagados, en pesos'),
        ),
        chart,
        labels,
      ),
      h('div', { class: 'ad-columns' }, top, payMix),
      h(
        'section',
        { class: 'ad-panel' },
        h('div', { class: 'ad-panel-head' }, h('h3', { class: 'ad-block-title' }, 'Últimos pedidos')),
        recent.length === 0
          ? h('p', { class: 'ad-empty' }, 'Sin pedidos todavía.')
          : h(
              'div',
              { class: 'ad-table' },
              recent.map((order) =>
                h(
                  'button',
                  {
                    class: 'ad-table-row is-clickable',
                    type: 'button',
                    onclick: () => openOrder(order),
                  },
                  h('span', { class: 'ad-cell' }, h('span', { class: 'ad-name' }, order.id), h('span', { class: 'ad-meta' }, shortDate(order.createdAt))),
                  h('span', { class: 'ad-cell' }, h('span', { class: 'ad-name' }, order.customer?.email ?? '—')),
                  h('span', { class: 'ad-cell ad-cell--right' }, h('span', { class: 'ad-price' }, formatArs(orderRevenue(order)))),
                  statusPill(order.status),
                ),
              ),
            ),
      ),
    );
  }

  /* -------------------------------- pedidos ------------------------------- */

  function renderOrders() {
    const filters = [
      ['all', 'Todos'],
      ['paid', 'Pagados'],
      ['to-ship', 'A despachar'],
      ['pending', 'Pendientes'],
      ['rejected', 'Rechazados'],
    ];

    const visible = state.orders.filter((order) => {
      if (state.orderFilter !== 'all' && state.orderFilter !== 'to-ship' && order.status !== state.orderFilter) return false;
      if (state.orderFilter === 'to-ship') {
        if (order.status !== 'paid') return false;
        if (['shipped', 'delivered', 'cancelled'].includes(order.fulfillment?.status ?? 'pending')) return false;
      }
      if (state.query) {
        const haystack = [order.id, order.customer?.email, order.customer?.firstName, order.customer?.lastName]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(state.query.toLowerCase())) return false;
      }
      return true;
    });

    const search = h('input', {
      class: 'ad-search',
      type: 'search',
      placeholder: 'Buscar por orden o email…',
      value: state.query,
    });
    search.addEventListener('input', () => {
      state.query = search.value;
      renderDashboard();
    });

    return h(
      'div',
      { class: 'ad-view' },
      h(
        'div',
        { class: 'ad-head' },
        h('h1', { class: 'ad-title ad-title--sm' }, 'Pedidos'),
        h('span', { class: 'ad-count' }, `${visible.length} de ${state.orders.length}`),
        search,
      ),
      h(
        'div',
        { class: 'ad-chips' },
        filters.map(([id, label]) =>
          h(
            'button',
            {
              class: `ad-chip${state.orderFilter === id ? ' is-active' : ''}`,
              type: 'button',
              onclick: () => {
                state.orderFilter = String(id);
                renderDashboard();
              },
            },
            label,
          ),
        ),
      ),
      visible.length === 0
        ? h('p', { class: 'ad-empty' }, 'No hay pedidos con ese filtro.')
        : h(
            'div',
            { class: 'ad-order-table' },
            h(
              'div',
              { class: 'ad-order-head' },
              h('span', {}, 'Fecha'),
              h('span', {}, 'Orden / cliente'),
              h('span', {}, 'Pago'),
              h('span', {}, 'Envío'),
              h('span', { class: 'ad-cell--right' }, 'Total'),
              h('span', {}, 'Estado'),
              h('span', {}, ''),
            ),
            visible.map((order) =>
              h(
                'button',
                { class: 'ad-order-row', type: 'button', onclick: () => openOrder(order) },
                h('span', { class: 'ad-meta' }, shortDate(order.createdAt)),
                h(
                  'span',
                  { class: 'ad-cell' },
                  h('span', { class: 'ad-name' }, order.id),
                  h('span', { class: 'ad-meta' }, order.customer?.email ?? '—'),
                ),
                h('span', { class: 'ad-meta' }, methodLabel(order.payment?.methodType ?? order.payment?.provider)),
                h('span', { class: 'ad-meta' }, fulfillmentLabel(order)),
                h('span', { class: 'ad-cell ad-cell--right' }, h('span', { class: 'ad-price' }, formatArs(orderRevenue(order)))),
                statusPill(order.status),
                h('span', { class: 'ad-ghost' }, 'Ver'),
              ),
            ),
          ),
    );
  }

  /* -------------------------------- clientes ------------------------------ */

  function renderCustomers() {
    const customers = state.customers;

    return h(
      'div',
      { class: 'ad-view' },
      h(
        'div',
        { class: 'ad-head' },
        h('h1', { class: 'ad-title ad-title--sm' }, 'Clientes'),
        h('span', { class: 'ad-count' }, `${customers.length} con compras`),
      ),
      customers.length === 0
        ? h('p', { class: 'ad-empty' }, 'Todavía no hay clientes: aparecen cuando se crea el primer pedido.')
        : h(
            'div',
            { class: 'ad-order-table ad-order-table--customers' },
            h(
              'div',
              { class: 'ad-order-head' },
              h('span', {}, 'Cliente'),
              h('span', {}, 'Ubicación'),
              h('span', { class: 'ad-cell--right' }, 'Pedidos'),
              h('span', { class: 'ad-cell--right' }, 'Gastado'),
              h('span', {}, 'Última compra'),
            ),
            customers.map((customer) =>
              h(
                'div',
                { class: 'ad-order-row is-static' },
                h(
                  'span',
                  { class: 'ad-cell' },
                  h('span', { class: 'ad-name' }, customer.name || customer.email),
                  h('span', { class: 'ad-meta' }, customer.email),
                ),
                h('span', { class: 'ad-meta' }, [customer.city, customer.country].filter(Boolean).join(', ') || '—'),
                h('span', { class: 'ad-cell ad-cell--right ad-meta' }, `${customer.paidOrders}/${customer.orders}`),
                h('span', { class: 'ad-cell ad-cell--right ad-price' }, formatArs(customer.revenueArs)),
                h('span', { class: 'ad-meta' }, customer.lastOrderAt ? shortDate(customer.lastOrderAt) : '—'),
              ),
            ),
          ),
    );
  }

  /* -------------------------------- catálogo ------------------------------ */

  function renderProducts() {
    return h(
      'div',
      { class: 'ad-view' },
      h(
        'div',
        { class: 'ad-head' },
        h('h1', { class: 'ad-title ad-title--sm' }, 'Productos'),
        h('span', { class: 'ad-count' }, `${state.products.length} en el catálogo`),
        h('button', { class: 'sm-btn ad-new', type: 'button', onclick: () => openEditor(null) }, 'Nuevo producto'),
      ),
      state.products.length === 0
        ? h('p', { class: 'ad-empty' }, 'Todavía no hay productos. Creá el primero.')
        : h('div', { class: 'ad-list' }, state.products.map(renderProductRow)),
    );
  }

  /** @param {any} product */
  function renderProductRow(product) {
    const isActive = product.active !== false;
    const ars = rateValue() > 0 ? formatArs(usdToArs(product.price, rateValue())) : '—';

    const removeButton = h('button', { class: 'ad-danger', type: 'button' }, 'Eliminar');
    let armed = false;
    let timer = 0;
    removeButton.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        removeButton.textContent = '¿Confirmar?';
        removeButton.classList.add('is-armed');
        timer = window.setTimeout(() => {
          armed = false;
          removeButton.textContent = 'Eliminar';
          removeButton.classList.remove('is-armed');
        }, 4000);
        return;
      }
      window.clearTimeout(timer);
      removeButton.disabled = true;
      try {
        await adminDeleteProduct(product.id);
        await refreshCatalog();
        await loadAll();
        renderDashboard();
      } catch {
        removeButton.textContent = 'Error';
        window.setTimeout(() => {
          removeButton.textContent = 'Eliminar';
          removeButton.disabled = false;
        }, 2000);
      }
    });

    return h(
      'div',
      { class: `ad-row${isActive ? '' : ' is-hidden'}` },
      h('div', { class: 'ad-thumb' }, product.image ? h('img', { src: product.image, alt: '', loading: 'lazy' }) : null),
      h(
        'div',
        { class: 'ad-cell' },
        h('span', { class: 'ad-name' }, product.name),
        h(
          'span',
          { class: 'ad-meta' },
          [
            [product.category, product.colorway].filter(Boolean).join(' · ') || 'Sin categoría',
            (product.sections ?? []).length
              ? (product.sections ?? [])
                  .map((id) => SECTIONS.find((section) => section.id === id)?.label ?? id)
                  .join(' / ')
              : 'sin sección',
          ].join(' — '),
        ),
      ),
      h(
        'div',
        { class: 'ad-cell ad-cell--price' },
        h('span', { class: 'ad-price' }, money(product.price)),
        h('span', { class: 'ad-meta' }, ars),
      ),
      h('div', { class: 'ad-cell ad-sizes' }, `${product.sizes?.length ?? 0} talles`),
      h('div', { class: 'ad-cell' }, h('span', { class: `ad-badge${isActive ? '' : ' is-off'}` }, isActive ? 'Visible' : 'Oculto')),
      h(
        'div',
        { class: 'ad-actions' },
        h('button', { class: 'ad-ghost', type: 'button', onclick: () => openEditor(product) }, 'Editar'),
        removeButton,
      ),
    );
  }

  /* --------------------------- detalle de pedido -------------------------- */

  /** @param {any} order */
  function openOrder(order) {
    const statusSelect = h(
      'select',
      { class: 'ad-input' },
      [
        ['pending', 'A despachar'],
        ['packed', 'Empaquetado'],
        ['shipped', 'Despachado'],
        ['delivered', 'Entregado'],
        ['cancelled', 'Cancelado'],
      ].map(([value, label]) =>
        h('option', { value, selected: (order.fulfillment?.status ?? 'pending') === value ? 'selected' : undefined }, label),
      ),
    );
    const trackingInput = h('input', {
      class: 'ad-input',
      placeholder: 'Seguimiento (opcional)',
      value: order.fulfillment?.tracking ?? '',
    });
    const feedback = h('p', { class: 'ad-meta' });
    const save = h('button', { class: 'sm-btn', type: 'submit' }, 'Guardar envío');

    const items = (order.items ?? []).map((item) =>
      h(
        'div',
        { class: 'ad-item-row' },
        h('div', { class: 'ad-thumb ad-thumb--sm' }, item.image ? h('img', { src: item.image, alt: '' }) : null),
        h(
          'div',
          { class: 'ad-cell' },
          h('span', { class: 'ad-name' }, item.name),
          h('span', { class: 'ad-meta' }, `Talle ${item.size} · ${item.quantity} u.`),
        ),
        h('span', { class: 'ad-price' }, formatArs((item.unitPriceArs ?? 0) * (item.quantity ?? 1))),
      ),
    );

    const form = h(
      'form',
      { class: 'ad-form' },
      h('div', { class: 'ad-form-grid' }, h('div', { class: 'co-field' }, h('label', {}, 'Estado del envío'), statusSelect), h('div', { class: 'co-field' }, h('label', {}, 'Seguimiento'), trackingInput)),
      feedback,
      save,
    );

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      save.disabled = true;
      try {
        await adminUpdateOrder(order.id, {
          fulfillment: { status: statusSelect.value, tracking: trackingInput.value },
        });
        await loadAll();
        closeDrawer();
        renderDashboard();
      } catch (error) {
        feedback.textContent = error?.message ?? 'No se pudo guardar';
        save.disabled = false;
      }
    });

    const { drawer, closeDrawer } = drawerShell(`Pedido ${order.id}`);

    drawer.append(
      h(
        'div',
        { class: 'ad-order-summary' },
        statusPill(order.status),
        h('span', { class: 'ad-price' }, formatArs(orderRevenue(order))),
        h('span', { class: 'ad-meta' }, shortDate(order.createdAt)),
      ),
      h('h4', { class: 'ad-block-title' }, 'Productos'),
      h('div', { class: 'ad-items' }, items),
      h(
        'h4',
        { class: 'ad-block-title' },
        'Cliente',
      ),
      h(
        'div',
        { class: 'ad-address' },
        h('span', { class: 'ad-name' }, [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' ') || '—'),
        h('span', { class: 'ad-meta' }, order.customer?.email ?? '—'),
        h('span', { class: 'ad-meta' }, [order.customer?.address1, order.customer?.address2].filter(Boolean).join(' · ')),
        h('span', { class: 'ad-meta' }, [order.customer?.city, order.customer?.postalCode].filter(Boolean).join(', ')),
        h('span', { class: 'ad-meta' }, order.customer?.country ?? ''),
      ),
      h('h4', { class: 'ad-block-title' }, 'Pago'),
      h(
        'div',
        { class: 'ad-address' },
        h('span', { class: 'ad-meta' }, `Medio: ${methodLabel(order.payment?.methodType ?? order.payment?.provider)}`),
        h('span', { class: 'ad-meta' }, order.payment?.installments ? `${order.payment.installments} cuota${order.payment.installments === 1 ? '' : 's'}` : '1 pago'),
        h('span', { class: 'ad-meta' }, order.payment?.mpOrderId ? `MP ${order.payment.mpOrderId}` : 'sin id de MP'),
        h('span', { class: 'ad-meta' }, order.payment?.statusDetail ? `Detalle: ${order.payment.statusDetail}` : ''),
      ),
      h('h4', { class: 'ad-block-title' }, 'Envío'),
      form,
    );


  }

  /* --------------------------------- editor -------------------------------- */

  /** @param {any|null} product null = producto nuevo */
  function openEditor(product) {
    const editing = Boolean(product);
    const draft = {
      name: product?.name ?? '',
      category: product?.category ?? '',
      colorway: product?.colorway ?? '',
      price: product?.price ?? '',
      sizes: (product?.sizes ?? []).join(', '),
      blurb: product?.blurb ?? '',
      image: product?.image ?? '',
      images: Array.isArray(product?.images) && product.images.length
        ? [...product.images]
        : product?.image
          ? [product.image]
          : [],
      width: product?.width ?? 0,
      height: product?.height ?? 0,
      active: product?.active !== false,
      sections: Array.isArray(product?.sections) ? [...product.sections] : [],
    };

    const error = h('p', { class: 'co-alert', role: 'alert', hidden: true });
    // Galería: hasta 4 imágenes; la primera es la portada del muro.
    const galleryEl = h('div', { class: 'ad-gallery' });
    const galleryError = h('span', { class: 'ad-hint' });
    // Chequeo de la última imagen subida: tamaño mínimo, peso y tratamiento.
    const uploadCheck = h('span', { class: 'ad-hint ad-check' });

    /**
     * Diagnóstico de una imagen recién subida: si se va a ver borrosa, si pesa
     * demasiado y cómo la va a tratar el muro (alta = se agranda 1,7x).
     * @param {{ width: number, height: number, bytes: number }} info
     */
    function imageCheck({ width, height, bytes }) {
      const notes = [];
      let warn = false;
      const shortSide = Math.min(width || 0, height || 0);
      if (shortSide > 0 && shortSide < 1000) {
        notes.push(`lado corto de ${shortSide} px: se va a ver borrosa en el visor`);
        warn = true;
      }
      if (bytes > 500 * 1024) {
        notes.push(`pesa ${(bytes / 1024 / 1024).toFixed(1)} MB: conviene comprimirla a WebP`);
        warn = true;
      }
      if (width > 0 && height > 0) {
        const aspect = width / height;
        notes.push(
          aspect < 1.45
            ? `aspecto ${aspect.toFixed(2)} → pieza alta (se agranda 1,7×)`
            : `aspecto ${aspect.toFixed(2)} → pieza ancha (sin agrandar)`,
        );
      }
      return { warn, text: notes.join(' · ') };
    }

    const renderGallery = () => {
      const slots = draft.images.map((source, index) =>
        h(
          'div',
          { class: `ad-slot${index === 0 ? ' is-cover' : ''}` },
          h('img', { src: source, alt: '' }),
          index === 0 ? h('span', { class: 'ad-slot-badge' }, 'Portada') : null,
          h(
            'button',
            {
              class: 'ad-slot-remove',
              type: 'button',
              'aria-label': 'Quitar imagen',
              onclick: () => {
                draft.images.splice(index, 1);
                draft.image = draft.images[0] ?? '';
                renderGallery();
              },
            },
            '×',
          ),
        ),
      );

      const addButton =
        draft.images.length < 4
          ? h(
              'button',
              { class: 'ad-slot ad-slot-add', type: 'button' },
              h('span', {}, '+'),
              h('span', { class: 'ad-hint' }, `${draft.images.length}/4`),
            )
          : null;

      if (addButton) {
        addButton.addEventListener('click', () => fileInput.click());
      }

      replace(galleryEl, ...slots, addButton);
      galleryError.textContent = draft.images.length
        ? draft.images.length === 1
        ? 'Una imagen. Podés sumar hasta 3 más (otros ángulos, también con fondo transparente).'
        : `${draft.images.length} de 4 imágenes. La primera es la portada.`
        : 'Subí al menos una imagen.';
    };

    /** @param {string} message */
    const showError = (message) => {
      error.textContent = message;
      error.hidden = false;
    };

    const field = (label, control) => h('div', { class: 'co-field' }, h('label', {}, label), control);

    const nameInput = h('input', { value: draft.name, placeholder: 'Penny Loafer', maxlength: '80' });
    const categoryInput = h('input', { value: draft.category, placeholder: 'Sneakers', maxlength: '40' });
    const colorwayInput = h('input', { value: draft.colorway, placeholder: 'Black / Egret', maxlength: '80' });
    const priceInput = h('input', { type: 'number', min: '1', step: '1', value: String(draft.price), placeholder: '145' });
    const sizesInput = h('input', { value: draft.sizes, placeholder: '7, 8, 9, 10' });
    const blurbInput = h('textarea', { rows: '5', maxlength: '800', placeholder: 'Descripción del producto…' }, draft.blurb);
    const imageInput = h('input', { value: draft.image, placeholder: '/media/foto.png' });
    const fileInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: 'true' });
    const activeInput = h('input', { type: 'checkbox', checked: draft.active });

    // Secciones: un producto puede estar en varias vidrieras.
    const sectionButtons = SECTIONS.map((section) => {
      const button = h(
        'button',
        {
          class: `ad-section-toggle${draft.sections.includes(section.id) ? ' is-on' : ''}`,
          type: 'button',
          'aria-pressed': draft.sections.includes(section.id) ? 'true' : 'false',
          onclick: () => {
            const on = draft.sections.includes(section.id);
            draft.sections = on
              ? draft.sections.filter((id) => id !== section.id)
              : [...draft.sections, section.id];
            button.classList.toggle('is-on', !on);
            button.setAttribute('aria-pressed', on ? 'false' : 'true');
          },
        },
        section.label,
      );
      return button;
    });
    const sectionsWrap = h('div', { class: 'ad-sections' }, sectionButtons);
    const priceHint = h('span', { class: 'ad-hint' });

    const updateHint = () => {
      const usd = Number(priceInput.value);
      priceHint.textContent =
        rateValue() > 0 && usd > 0 ? `= ${formatArs(usdToArs(usd, rateValue()))} al tipo de cambio actual` : '';
    };
    priceInput.addEventListener('input', updateHint);
    updateHint();
    renderGallery();

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (draft.images.length >= 4) {
        showError('Máximo 4 imágenes por producto');
        fileInput.value = '';
        return;
      }
      fileInput.disabled = true;
      showError('Subiendo imagen…');
      try {
        const uploaded = await adminUploadImage(file, draft.name || 'producto');
        draft.images.push(uploaded.path);
        if (!draft.image) {
          draft.image = uploaded.path;
          draft.width = uploaded.width;
          draft.height = uploaded.height;
        }
        const check = imageCheck({
          width: uploaded.width,
          height: uploaded.height,
          bytes: file.size,
        });
        uploadCheck.textContent = check.text;
        uploadCheck.classList.toggle('is-warn', check.warn);
        renderGallery();
        error.hidden = true;
      } catch (failure) {
        showError(failure?.message ?? 'No se pudo subir la imagen');
      } finally {
        fileInput.disabled = false;
        fileInput.value = '';
      }
    });

    imageInput.addEventListener('input', () => {
      const value = imageInput.value.trim();
      draft.image = value;
      draft.width = 0;
      draft.height = 0;
      if (value) {
        draft.images = [value, ...draft.images.slice(1)];
      } else if (draft.images.length > 1) {
        draft.images = draft.images.slice(1);
      }
      renderGallery();
    });

    const save = h('button', { class: 'sm-btn', type: 'submit' }, editing ? 'Guardar cambios' : 'Crear producto');
    const cancel = h('button', { class: 'ad-ghost', type: 'button' }, 'Cancelar');

    const form = h(
      'form',
      { class: 'ad-form' },
      h(
        'div',
        { class: 'ad-form-grid' },
        field('Nombre', nameInput),
        field('Categoría', categoryInput),
        field('Colorway', colorwayInput),
        field('Secciones (dónde aparece)', sectionsWrap),
        field('Precio (USD)', priceInput),
        priceHint,
        field('Talles separados por coma', sizesInput),
        field('Descripción', blurbInput),
        field(
          'Imágenes (hasta 4, la primera es la portada)',
          h('div', { class: 'ad-image' }, fileInput, galleryEl, galleryError, uploadCheck, imageInput),
        ),
        h('label', { class: 'ad-check' }, activeInput, h('span', {}, 'Visible en el muro')),
      ),
      error,
      h('div', { class: 'ad-form-actions' }, save, cancel),
    );

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      save.disabled = true;
      error.hidden = true;

      const payload = {
        name: nameInput.value.trim(),
        category: categoryInput.value.trim(),
        colorway: colorwayInput.value.trim(),
        price: Number(priceInput.value),
        sizes: sizesInput.value,
        blurb: blurbInput.value.trim(),
        image: (draft.images[0] ?? draft.image ?? '').trim(),
        images: draft.images.slice(0, 4),
        width: draft.width,
        height: draft.height,
        active: activeInput.checked,
        sections: draft.sections,
      };

      try {
        if (editing) await adminUpdateProduct(product.id, payload);
        else await adminCreateProduct(payload);
        closeDrawer();
        await refreshCatalog();
        await loadAll();
        renderDashboard();
      } catch (failure) {
        const fields = failure?.payload?.fields;
        showError(
          fields && Object.keys(fields).length > 0
            ? Object.entries(fields)
                .map(([key, value]) => `${key}: ${value}`)
                .join(' · ')
            : failure?.message ?? 'No se pudo guardar',
        );
        save.disabled = false;
      }
    });

    const { drawer, closeDrawer } = drawerShell(editing ? 'Editar producto' : 'Nuevo producto');
    cancel.addEventListener('click', closeDrawer);
    drawer.append(form);
    nameInput.focus();
  }

  /* --------------------------------- helpers ------------------------------- */

  /** @param {string} title */
  function drawerShell(title) {
    const drawer = h('aside', { class: 'ad-drawer', role: 'dialog', 'aria-label': title });
    const closeDrawer = () => {
      drawer.remove();
      scrim.remove();
    };
    const scrim = h('div', { class: 'ad-scrim', onclick: closeDrawer });

    drawer.append(
      h(
        'div',
        { class: 'ad-drawer-head' },
        h('h2', { class: 'ad-title ad-title--xs' }, title),
        h('button', { class: 'ad-ghost', type: 'button', 'aria-label': 'Cerrar', onclick: closeDrawer }, '✕'),
      ),
    );

    page.append(scrim, drawer);
    return { drawer, scrim, closeDrawer };
  }

  /** @param {any} order */
  function orderRevenue(order) {
    return Number(order.totalArs ?? 0) || Math.round(Number(order.totalUsd ?? order.total ?? 0) * (Number(order.usdArsRate) || 1));
  }

  /** @param {string} status */
  function statusPill(status) {
    const labels = {
      paid: 'Pagado',
      pending: 'Pendiente',
      rejected: 'Rechazado',
      refunded: 'Reintegrado',
      failed: 'Falló',
    };
    return h('span', { class: `ad-status is-${status}` }, labels[status] ?? status);
  }

  /** @param {string|undefined} method */
  function methodLabel(method) {
    const labels = {
      credit_card: 'Tarjeta de crédito',
      debit_card: 'Tarjeta de débito',
      ticket: 'Efectivo',
      account_money: 'Dinero en cuenta',
      bank_transfer: 'Transferencia',
      mercadopago: 'Mercado Pago',
      demo: 'Demo',
    };
    if (!method) return '—';
    return labels[method] ?? String(method);
  }

  /** @param {any} order */
  function fulfillmentLabel(order) {
    const status = order.fulfillment?.status ?? 'pending';
    if (status === 'cancelled') return 'Cancelado';
    if (status === 'delivered') return 'Entregado';
    if (status === 'shipped') return order.fulfillment?.tracking ? `Desp. · ${order.fulfillment.tracking}` : 'Despachado';
    if (status === 'packed') return 'Empaquetado';
    return order.status === 'paid' ? 'A despachar' : '—';
  }

  /** @param {string} iso */
  function shortDate(iso) {
    if (!iso) return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('es-AR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  return {
    destroy() {
      root.replaceChildren();
    },
  };
}
