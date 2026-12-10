import { clamp, h } from '../lib/dom.js';
import { formatArs, money, usdToArs } from '../lib/format.js';

import { centerForColumn, columnTransform, computeLayout, productIndexForCell, progressFor } from './layout.js';

/** `$ 254.000` for a USD amount at the current rate; empty when there is no rate. */
function arsLabel(usd, rate) {
  const value = Number(rate) || 0;
  if (value <= 0) return '';
  return `≈ ${formatArs(usdToArs(usd, value))} ARS`;
}

/**
 * The 3D wall.
 *
 * Cards stand on a ring (`translate3d` + `rotateY` per column). One scalar — the
 * camera scroll `x` — moves the ring. Motion is a critically damped spring; the
 * orbit drifts on its own when the visitor is idle. Everything is written
 * directly to element styles inside a single rAF loop.
 */
export class Wall {
  /**
   * @param {{
   *   root: HTMLElement,
   *   gallery: HTMLElement,
   *   cursor: HTMLElement|null,
   *   products: any[],
   *   options: { visible: number, rowCount: 1|2, autoplay: boolean, autoSpeed: number, accent: string },
   *   onOpen: (cellIndex: number) => void,
   *   onHover: (cellIndex: number) => void,
   *   onProgress: (p: { width: string, transform: string, progress: number }) => void,
   * }} config
   */
  constructor({ root, gallery, cursor, products, options, onOpen, onHover, onProgress }) {
    this.root = root;
    this.gallery = gallery;
    this.cursor = cursor;
    this.products = products;
    this.options = options;
    this.onOpen = onOpen;
    this.onHover = onHover;
    this.onProgress = onProgress;

    this.track = h('div', { class: 'sm-track' });
    gallery.append(this.track);

    /** @type {Array<{ el: HTMLElement, cells: any[] }>} */
    this.columns = [];
    /** @type {Map<number, any>} */
    this.cells = new Map();

    this.layout = /** @type {import('./layout.js').Layout|null} */ (null);
    this.builtColumns = -1;
    this.builtRows = -1;
    this.entered = false;
    this.raf = 0;

    /** Evita abrir dos veces cuando llegan pointerup y click. */
    this.lastOpenAt = 0;

    this.state = {
      x: 0,
      target: 0,
      v: 0,
      dragging: false,
      lastX: 0,
      lastT: 0,
      moved: 0,
      idleUntil: 0,
      autoDir: 1,
      hoverOn: false,
      reduce: false,
      lastFrame: 0,
      dx: -100,
      dy: -100,
      cx: -100,
      cy: -100,
      dotOn: false,
      wheelTimer: 0,
      downShoe: -1,
      dotVisible: false,
      pointerId: -1,
    };

    this.playing = true;
    this.suspended = false;
    this.zoomed = /** @type {number|null} */ (null);
    this.resizeObserver = new ResizeObserver(() => this.measure());

    this.onResize = () => this.measure();
    if (window.matchMedia) {
      this.state.reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  }

  /* ------------------------------- lifecycle ------------------------------ */

  start() {
    this.resizeObserver.observe(this.root);
    this.measure();
    this.root.addEventListener('pointerdown', this.handlePointerDown);
    this.root.addEventListener('pointermove', this.handlePointerMove);
    this.root.addEventListener('pointerup', this.handlePointerUp);
    // Cancelar (scroll del navegador) o perder la captura no es un toque
    // intencional: sólo termina el arrastre, no abre la prenda.
    this.root.addEventListener('pointercancel', this.handlePointerCancel);
    this.root.addEventListener('lostpointercapture', this.handlePointerCancel);
    this.root.addEventListener('pointerleave', this.handlePointerLeave);
    this.root.addEventListener('wheel', this.handleWheel, { passive: false });

    // Si el botón se suelta fuera de la ventana, si la ventana pierde el foco o si
    // la pestaña queda oculta, el navegador puede no entregar el pointerup: sin
    // esto el arrastre queda "pegado" y el muro sigue girando sin botón apretado.
    this.handleWindowRelease = () => this.abortDrag();
    this.handleWindowBlur = () => {
      this.abortDrag();
      this.hideDot();
      this.clearHover();
    };
    this.handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        this.abortDrag();
        this.hideDot();
      }
    };
    // En fase de burbuja: el pointerup del muro corre primero (y decide si abre
    // producto o hace snap); esto sólo limpia lo que quedó colgado.
    window.addEventListener('pointerup', this.handleWindowRelease);
    window.addEventListener('pointercancel', this.handleWindowRelease);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);
    document.addEventListener('mouseleave', this.handleWindowBlur);

    this.kick();
    return this;
  }

  destroy() {
    this.resizeObserver.disconnect();
    this.root.removeEventListener('pointerdown', this.handlePointerDown);
    this.root.removeEventListener('pointermove', this.handlePointerMove);
    this.root.removeEventListener('pointerup', this.handlePointerUp);
    this.root.removeEventListener('pointercancel', this.handlePointerUp);
    this.root.removeEventListener('lostpointercapture', this.handlePointerUp);
    this.root.removeEventListener('pointerleave', this.handlePointerLeave);
    this.root.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('pointerup', this.handleWindowRelease);
    window.removeEventListener('pointercancel', this.handleWindowRelease);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    document.removeEventListener('mouseleave', this.handleWindowBlur);
    clearTimeout(this.state.wheelTimer);
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /* -------------------------------- layout -------------------------------- */

  measure() {
    const rect = this.root.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (width <= 0 || height <= 0) return;

    const layout = computeLayout({
      width,
      height,
      count: this.products.length,
      visible: this.options.visible,
      rowCount: this.options.rowCount,
      autoplay: this.options.autoplay,
      chromeTop: this.options.chromeTop ?? 0,
      compact: !!this.options.compact,
      cellRatio: this.options.cellRatio ?? 0.78,
      tall: this.products.some((product) => {
        const aspect = product.width > 0 && product.height > 0 ? product.width / product.height : 1.8;
        return aspect < 1.45;
      }),
    });
    this.layout = layout;

    const style = this.root.style;
    style.setProperty('--pad-x', `${layout.padX}px`);
    style.setProperty('--col-w', `${layout.colW}px`);
    style.setProperty('--cell-h', `${layout.cellH}px`);
    style.setProperty('--row-gap', `${layout.rowGap}px`);
    style.setProperty('--grid-top', `${layout.gridTop}px`);
    style.setProperty('--header-h', `${layout.headerH}px`);
    style.setProperty('--footer-h', `${layout.footerH}px`);
    style.setProperty('--accent', this.options.accent);
    this.root.classList.toggle('is-narrow', layout.narrow);
    this.gallery.style.perspective = `${layout.narrow ? 900 : 1500}px`;

    if (layout.columns !== this.builtColumns || layout.rows !== this.builtRows) {
      this.buildGrid();
    }

    if (!layout.loop) {
      this.state.x = clamp(this.state.x, 0, layout.maxScroll);
      this.state.target = clamp(this.state.target, 0, layout.maxScroll);
    }

    this.applyStack();
    this.kick();
  }

  /* --------------------------------- cells -------------------------------- */

  buildGrid() {
    const layout = this.layout;
    if (!layout) return;
    const count = this.products.length;

    this.track.replaceChildren();
    this.columns = [];
    this.cells = new Map();
    this.builtColumns = layout.columns;
    this.builtRows = layout.rows;

    const stagger = this.entered ? null : (cell) => `${(0.08 + cell * 0.04).toFixed(2)}s`;

    for (let column = 0; column < layout.columns; column += 1) {
      const colEl = h('div', { class: 'sm-col' });
      /** @type {any[]} */
      const cells = [];

      for (let row = 0; row < layout.rows; row += 1) {
        if (column * layout.rows + row >= layout.totalCells) continue;
        const cell = row * layout.columns + column;
        const productIndex = productIndexForCell(cell, layout.columns, layout.rows, count);
        const product = this.products[productIndex];

        const img = h('img', {
          src: product.image,
          alt: product.name,
          width: product.width,
          height: product.height,
          draggable: 'false',
          decoding: 'async',
          loading: 'lazy',
        });
        // Si la foto no existe (por ejemplo, un archivo que se perdió en un
        // redeploy), la tarjeta avisa en vez de mostrar el icono roto y el alt.
        img.addEventListener('error', () => {
          img.classList.add('is-missing');
          img.alt = '';
        });

        // Una prenda casi cuadrada o vertical ocupa menos ancho que una zapatilla en
        // la misma celda; se marca para agrandarla desde la repisa y que pese igual.
        const aspect = product.width > 0 && product.height > 0 ? product.width / product.height : 1.8;
        const tallImage = aspect < 1.45;

        // Price in the catalog currency plus the peso amount at the current rate.
        const arsNode = h('span', { class: 'sm-cell-price-ars' }, arsLabel(product.price, this.options.usdArsRate));
        const meta = h(
          'span',
          { class: 'sm-cell-meta' },
          h('span', { class: 'sm-cell-name' }, product.name),
          h('span', { class: 'sm-cell-price' },
            h('span', { class: 'sm-cell-price-usd' }, money(product.price)),
            arsNode,
          ),
        );

        const cellEl = h(
          'button',
          {
            class: 'sm-cell',
            type: 'button',
            dataset: { shoe: String(cell), row: String(row) },
            'aria-label': `View ${product.name}, ${money(product.price)}`,
            // Respaldo para touch: algunos navegadores reciclan el pointerup
            // como scroll y la prenda no abría.
            onclick: () => {
              if (Date.now() - this.lastOpenAt < 350) return;
              this.lastOpenAt = Date.now();
              this.onOpen(cell);
            },
            onpointerenter: () => this.handleHover(cell, true),
            onpointerleave: () => this.handleHover(cell, false),
            onfocus: () => {
              this.hovered = cell;
              this.syncHoverClasses();
            },
            onblur: () => {
              if (this.hovered === cell) this.hovered = null;
              this.syncHoverClasses();
            },
            onkeydown: (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                this.onOpen(cell);
              }
            },
          },
          h('span', { class: `sm-cell-media` + (tallImage ? ' is-tall' : '') }, img),
          h('span', { class: 'sm-cell-shadow', 'aria-hidden': 'true' }),
          h('span', { class: 'sm-cell-shelf', 'aria-hidden': 'true' }),
          meta,
        );

        if (stagger) cellEl.style.transitionDelay = stagger(cell);
        else cellEl.classList.add('is-in');

        const record = { el: cellEl, cell, row, column, product, productIndex, img, meta, ars: arsNode };
        cells.push(record);
        this.cells.set(cell, record);
        colEl.append(cellEl);
      }

      this.track.append(colEl);
      this.columns.push({ el: colEl, cells });
    }

    if (!this.entered) {
      // Entrance: cards start low and faded, then settle in a wave.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          for (const record of this.cells.values()) record.el.classList.add('is-in');
          this.entered = true;
        });
      });
    }

    this.syncHoverClasses();
  }

  /** @param {number} cell @param {boolean} inside */
  handleHover(cell, inside) {
    const state = this.state;
    if (inside) {
      this.hovered = cell;
      state.hoverOn = true;
      this.onHover?.(cell);
    } else {
      if (this.hovered === cell) this.hovered = null;
      state.hoverOn = false;
    }
    this.syncHoverClasses();
    this.kick();
  }

  syncHoverClasses() {
    const hovered = this.hovered ?? -1;
    for (const record of this.cells.values()) {
      record.el.classList.toggle('is-hover', record.cell === hovered);
      record.el.classList.toggle('is-zoomed', record.cell === this.zoomed);
    }
    if (this.cursor) this.cursor.classList.toggle('is-hot', hovered >= 0 && !this.suspended);
  }

  /** @param {number|null} cell */
  setZoomed(cell) {
    this.zoomed = cell;
    this.syncHoverClasses();
  }

  /** @param {boolean} value */
  setSuspended(value) {
    this.suspended = value;
    if (value) {
      // Abrir la ficha en medio de un arrastre no debe dejar el muro girando.
      this.abortDrag();
      this.clearHover();
    }
    this.kick();
  }

  /** @param {number} rate */
  setRate(rate) {
    this.options.usdArsRate = rate;
    for (const record of this.cells.values()) {
      if (!record.ars) continue;
      record.ars.textContent = arsLabel(record.product.price, rate);
      record.ars.hidden = !(Number(rate) > 0);
    }
  }

  /** @param {boolean} value */
  setPlaying(value) {
    this.playing = value;
    this.state.idleUntil = 0;
    this.kick();
  }

  /* --------------------------------- motion -------------------------------- */

  kick() {
    if (!this.raf) this.raf = requestAnimationFrame(this.step);
  }

  step = () => {
    this.raf = 0;
    const state = this.state;
    const layout = this.layout;
    if (!layout) return;

    const now = performance.now();
    const dt = state.lastFrame ? Math.min(0.05, (now - state.lastFrame) / 1000) : 1 / 60;
    state.lastFrame = now;

    const canOrbit =
      this.options.autoplay &&
      this.playing &&
      !this.suspended &&
      !state.reduce &&
      !state.hoverOn &&
      now > state.idleUntil;

    if (canOrbit && !state.dragging) {
      state.x += this.options.autoSpeed * dt * state.autoDir;
      if (!layout.loop) {
        if (state.x >= layout.maxScroll) {
          state.x = layout.maxScroll;
          state.autoDir = -1;
        }
        if (state.x <= 0) {
          state.x = 0;
          state.autoDir = 1;
        }
      }
      state.target = state.x;
      state.v = 0;
    } else if (!state.dragging) {
      if (state.reduce) {
        state.x = state.target;
      } else {
        const damping = 2 * Math.sqrt(120);
        const halfStep = 1 / 60 / 2;
        for (let i = 0; i < 2; i += 1) {
          const acceleration = -120 * (state.x - state.target) - damping * state.v;
          state.v += acceleration * halfStep;
          state.x += state.v * halfStep;
        }
        if (Math.abs(state.x - state.target) < 0.2 && Math.abs(state.v) < 0.2) {
          state.x = state.target;
          state.v = 0;
        }
      }
    }

    this.applyStack();

    const cursorMoving = Math.abs(state.dx - state.cx) > 0.3 || Math.abs(state.dy - state.cy) > 0.3;
    if (canOrbit || state.dragging || state.x !== state.target || cursorMoving) this.kick();
  };

  applyStack() {
    const layout = this.layout;
    const state = this.state;
    if (!layout) return;

    for (let column = 0; column < this.columns.length; column += 1) {
      const placed = columnTransform(column, state.x, layout);
      const el = this.columns[column].el;
      el.style.transform = placed.transform;
      el.style.opacity = String(placed.opacity);
    }

    this.onProgress?.(progressFor(state.x, layout));

    if (this.cursor) {
      const ease = state.reduce ? 1 : 0.5;
      state.cx += (state.dx - state.cx) * ease;
      state.cy += (state.dy - state.cy) * ease;
      this.cursor.style.transform = `translate3d(${state.cx.toFixed(1)}px, ${state.cy.toFixed(1)}px, 0)`;
    }
  }

  /** @param {number} x */
  snap(x) {
    const layout = this.layout;
    if (!layout) return;
    const stepped = Math.round(x / layout.colW) * layout.colW;
    this.state.target = layout.loop ? stepped : clamp(stepped, 0, layout.maxScroll);
    this.state.idleUntil = performance.now() + 4000;
    this.kick();
  }

  /** @param {number} direction */
  nudge(direction) {
    this.snap(this.state.target + direction * this.layout.colW);
  }

  /**
   * Scroll so a column sits in the middle of the viewport, unwrapped to the
   * nearest equivalent position on the ring.
   * @param {number} column
   */
  centerOn(column) {
    const layout = this.layout;
    if (!layout) return;
    let target = centerForColumn(column, layout);
    if (layout.loop) target += Math.round((this.state.x - target) / layout.trackW) * layout.trackW;
    this.state.target = layout.loop ? target : clamp(target, 0, layout.maxScroll);
    this.state.idleUntil = performance.now() + 4000;
    this.kick();
  }

  /* -------------------------------- pointer -------------------------------- */

  handlePointerDown = (event) => {
    if (this.suspended) return;
    // Sólo el botón principal y el puntero primario: un clic derecho abría el menú
    // contextual con el arrastre ya empezado y quedaba pegado al soltar.
    if (event.button !== 0 || !event.isPrimary) return;
    const target = /** @type {HTMLElement} */ (event.target);
    if (target.closest?.('[data-ui]')) return;

    const state = this.state;
    state.dragging = true;
    state.pointerId = event.pointerId;
    state.lastX = event.clientX;
    state.lastT = performance.now();
    state.moved = 0;
    state.v = 0;
    state.pointerType = event.pointerType || 'mouse';
    state.idleUntil = performance.now() + 4000;
    const shoe = target.closest?.('[data-shoe]');
    state.downShoe = shoe ? Number(shoe.getAttribute('data-shoe')) : -1;
    try {
      this.root.setPointerCapture(event.pointerId);
    } catch {
      /* capture is best effort */
    }
    this.cursor?.classList.add('is-down');
    this.kick();
  };

  handlePointerMove = (event) => {
    const state = this.state;
    const rect = this.root.getBoundingClientRect();
    if (event.pointerType === 'mouse') {
      state.dx = event.clientX - rect.left;
      state.dy = event.clientY - rect.top;
      // Primer movimiento: el punto aparece donde está el mouse, no vuela desde
      // el último lugar donde se vio.
      if (!state.dotOn) {
        state.dotOn = true;
        state.cx = state.dx;
        state.cy = state.dy;
      }
      if (!state.dotVisible && this.cursor) {
        state.dotVisible = true;
        this.cursor.style.opacity = '1';
      }
      // El cursor se posiciona dentro del rAF. Si el loop está dormido (orbit
      // pausado, mouse sobre una tarjeta, ficha abierta) nadie lo despertaba y el
      // puntero quedaba clavado hasta el próximo arrastre: esto lo arranca.
      if (this.cursor) this.kick();
    }
    if (!state.dragging) return;

    const layout = this.layout;
    const now = performance.now();
    const delta = event.clientX - state.lastX;
    const elapsed = Math.max(1, now - state.lastT);
    let next = state.x - delta;
    if (!layout.loop) {
      if (next < 0) next = state.x - delta * 0.35;
      if (next > layout.maxScroll) next = state.x - delta * 0.35;
    }
    state.x = next;
    state.target = next;
    state.v = (-delta / elapsed) * 1000;
    state.moved += Math.abs(delta);
    state.lastX = event.clientX;
    state.lastT = now;
    this.kick();
  };

  handlePointerUp = () => {
    const state = this.state;
    if (!state.dragging) return;
    state.dragging = false;
    this.cursor?.classList.remove('is-down');
    if (state.pointerId >= 0) {
      try {
        if (this.root.hasPointerCapture(state.pointerId)) {
          this.root.releasePointerCapture(state.pointerId);
        }
      } catch {
        /* capture may already be gone */
      }
      state.pointerId = -1;
    }
    // El dedo tiembla: con touch hace falta más recorrido para distinguir un
    // toque intencional de un intento de scroll.
    const tolerance = state.pointerType === 'touch' ? 14 : 6;
    if (state.moved < tolerance) {
      state.target = this.layout.loop ? state.x : clamp(state.x, 0, this.layout.maxScroll);
      if (state.downShoe >= 0) {
        this.lastOpenAt = Date.now();
        this.onOpen(state.downShoe);
      }
      this.kick();
    } else {
      this.snap(state.x + state.v * 0.22);
    }
  };

  handlePointerCancel = () => {
    this.abortDrag();
  };

  /**
   * Termina un arrastre sin abrir producto ni hacer snap: se usa cuando el
   * navegador no entrega el pointerup (foco perdido, pestaña oculta, captura
   * perdida). Sin esto el muro sigue girando con el mouse quieto.
   */
  abortDrag() {
    const state = this.state;
    if (!state.dragging) return;
    state.dragging = false;
    state.downShoe = -1;
    state.v = 0;
    this.cursor?.classList.remove('is-down');
    if (state.pointerId >= 0) {
      try {
        if (this.root.hasPointerCapture(state.pointerId)) {
          this.root.releasePointerCapture(state.pointerId);
        }
      } catch {
        /* ignorar */
      }
      state.pointerId = -1;
    }
    if (this.layout) {
      state.target = this.layout.loop ? state.x : clamp(state.x, 0, this.layout.maxScroll);
    }
    this.kick();
  }

  hideDot() {
    this.state.dotVisible = false;
    this.state.dotOn = false;
    if (this.cursor) this.cursor.style.opacity = '0';
  }

  clearHover() {
    this.hovered = undefined;
    this.state.hoverOn = false;
    this.syncHoverClasses();
  }

  handlePointerLeave = () => {
    this.hideDot();
    this.clearHover();
  };

  handleWheel = (event) => {
    if (this.suspended) return;
    const target = /** @type {HTMLElement} */ (event.target);
    if (target.closest?.('[data-scroll]')) return;

    // La rueda vertical queda para la pagina (ahora tiene secciones debajo del
    // hero); la horizontal y el trackpad siguen girando la orbita.
    if (Math.abs(event.deltaY) >= Math.abs(event.deltaX)) return;

    event.preventDefault();

    const layout = this.layout;
    const state = this.state;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const next = state.target + delta * 1.1;
    state.target = layout.loop ? next : clamp(next, 0, layout.maxScroll);
    state.idleUntil = performance.now() + 4000;
    clearTimeout(state.wheelTimer);
    state.wheelTimer = window.setTimeout(() => this.snap(this.state.target), 160);
    this.kick();
  };

  /* ------------------------------- geometry -------------------------------- */

  /** @param {number} cell */
  cellRecord(cell) {
    return this.cells.get(cell) ?? null;
  }

  /** Screen rect of a card's photo, in root coordinates. @param {number} cell */
  imageRect(cell) {
    const record = this.cells.get(cell);
    if (!record) return null;
    const rootRect = this.root.getBoundingClientRect();
    const rect = record.img.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const aspect =
      record.img.naturalWidth && record.img.naturalHeight
        ? record.img.naturalWidth / record.img.naturalHeight
        : record.product.width / record.product.height;
    let width = rect.width;
    let height = width / aspect;
    if (height > rect.height) {
      height = rect.height;
      width = height * aspect;
    }
    return {
      x: rect.left - rootRect.left + (rect.width - width) / 2,
      y: rect.top - rootRect.top + (rect.height - height),
      w: width,
      h: height,
    };
  }

}
