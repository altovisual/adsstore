import { h, pad2, replace } from '../lib/dom.js';
import { formatArs, money, usdToArs } from '../lib/format.js';
import { productImages } from '../data/catalog.js';
import { centerForColumn } from './layout.js';

const EASE_SOFT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const EASE_FLIP = 'cubic-bezier(0.65, 0, 0.2, 1)';

/**
 * Product zoom.
 *
 * Clicking a pair lifts its photo out of the wall: the image is measured where
 * it sits (FLIP `from`), the wall blurs back, and the photo glides to its detail
 * position while the buy panel slides in. Closing reverses it.
 */
export function createOverlay({ root, gallery, wall, products, usdArsRate = 0, sfx, onOpenChange, onAdd, onRouteChange }) {
  /** @type {{ cell: number, phase: 'in'|'open'|'out', from: Rect, to: Rect }|null} */
  let state = null;
  /** @type {Map<number, string>} */
  const sizes = new Map();
  /** Imagen elegida por producto cuando tiene galería. @type {Map<number, number>} */
  const imageIndex = new Map();
  let exitTimer = 0;

  /** @typedef {{ x: number, y: number, w: number, h: number }} Rect */

  const imgEl = h('img', { class: 'sm-zoom', alt: '', draggable: 'false' });
  const detailEl = h('div', { class: 'sm-detail', 'data-ui': '1' });
  imgEl.style.display = 'none';

  // Lupa: al pasar el cursor sobre la foto grande de la ficha se agranda esa
  // zona (como una lente). Requiere el mouse sobre la imagen, por eso sólo se ve
  // con puntero fino.
  const lensEl = h('div', { class: 'sm-lens', 'aria-hidden': 'true' });

  // Visor ampliado: se abre al tocar/clickear la foto, para ver el producto
  // grande. También permite cambiar de ángulo con un swipe.
  const lightboxImg = h('img', { class: 'sm-lightbox-img', alt: '', draggable: 'false' });
  const lightboxClose = h(
    'button',
    { class: 'sm-lightbox-close', type: 'button', 'aria-label': 'Cerrar' },
    '×',
  );
  const lightboxEl = h(
    'div',
    { class: 'sm-lightbox', 'data-ui': '1', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Foto ampliada' },
    lightboxImg,
    lightboxClose,
  );
  lightboxEl.hidden = true;
  lightboxClose.addEventListener('click', () => closeLightbox());
  // Se cierra con pointerdown, no con click: el toque que ABRE el visor ya emitió
  // su pointerdown antes de que el elemento existiera, así que no puede cerrarlo
  // en el mismo gesto (eso producía el parpadeo de "abre y se cierra").
  // El cierre se decide al soltar (y solo si fue un toque, no un gesto): así
  // se puede pellizcar o arrastrar sin que el visor se cierre solo.


  // Capa táctil sobre la foto: recibe el tap y el arrastre en cualquier
  // dispositivo. Con data-ui el muro la ignora y no cierra la ficha.
  /** Momento en que se abrió el visor, para ignorar el gesto que lo abrió. */
  let lightboxOpenedAt = 0;

  const hitEl = h('div', {
    class: 'sm-zoom-hit',
    'data-ui': '1',
    role: 'button',
    tabindex: '0',
    'aria-label': 'Ampliar la foto del producto',
  });
  hitEl.style.display = 'none';

  // Bloque de información de la ficha en mobile: nombre y precio arriba de la
  // foto, como en las tiendas grandes. En desktop esa info vive en el panel.
  const infoEl = h('div', { class: 'sm-detail-info', 'data-ui': '1', hidden: true });

  root.append(imgEl, detailEl, lensEl, hitEl, lightboxEl, infoEl);
  const LENS_ZOOM = 2.2;
  let lensSrc = '';
  root.addEventListener('pointermove', (event) => lensMove(event));

  /** Alto de la hoja inferior en mobile (igual que .sm.is-narrow .sm-panel). */
  const NARROW_PANEL_RATIO = 0.54;
  /** Primera fila libre debajo de los controles (flechas, cerrar y contador). */
  const NARROW_INFO_TOP = 132;
  /** Arranque de la foto: fijo, debajo de los controles y del contador. */
  const narrowBandTop = 138;

  /* ---------------------------------- lupa ---------------------------------- */

  /** Mueve (o esconde) la lente según la posición del cursor sobre la foto. */
  function lensMove(event) {
    if (!state || state.phase !== 'open') {
      lensEl.classList.remove('is-on');
      return;
    }
    const rect = imgEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      lensEl.classList.remove('is-on');
      return;
    }
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) {
      lensEl.classList.remove('is-on');
      return;
    }

    // La foto se dibuja con object-fit: contain; hay que mapear el cursor al
    // rectángulo real de la imagen, no al del elemento.
    const natW = imgEl.naturalWidth || 1;
    const natH = imgEl.naturalHeight || 1;
    const scale = Math.min(rect.width / natW, rect.height / natH);
    const contentW = natW * scale;
    const contentH = natH * scale;
    const originX = rect.left + (rect.width - contentW) / 2;
    const originY = rect.top + (rect.height - contentH) / 2;

    const px = Math.min(1, Math.max(0, (event.clientX - originX) / contentW));
    const py = Math.min(1, Math.max(0, (event.clientY - originY) / contentH));

    if (lensSrc !== imgEl.src) {
      lensEl.style.backgroundImage = `url("${imgEl.src}")`;
      lensSrc = imgEl.src;
    }

    const rootRect = root.getBoundingClientRect();
    // El diámetro lo define el CSS (responsive); acá sólo se lee.
    const lensSize = lensEl.offsetWidth || 240;
    lensEl.style.backgroundSize = `${contentW * LENS_ZOOM}px ${contentH * LENS_ZOOM}px`;
    lensEl.style.backgroundPosition = `${-(px * contentW * LENS_ZOOM - lensSize / 2)}px ${
      -(py * contentH * LENS_ZOOM - lensSize / 2)
    }px`;
    lensEl.style.left = `${event.clientX - rootRect.left - lensSize / 2}px`;
    lensEl.style.top = `${event.clientY - rootRect.top - lensSize / 2}px`;
    lensEl.classList.add('is-on');
  }

  function lensHide() {
    lensEl.classList.remove('is-on');
  }

  /** @param {number} cell @returns {Rect} */
  function detailRect(cell) {
    const layout = wall.layout;
    const product = products[wall.cellRecord(cell)?.productIndex ?? 0];
    const aspect = product.width / product.height;
    const C = layout.width;
    const H = layout.height;

    if (layout.narrow) {
      // Mobile: la ficha es una hoja abajo. La prenda se acomoda en la banda que
      // queda libre entre el botón de cerrar / kicker y la hoja, sin taparlos.
      // NARROW_PANEL_RATIO refleja el max-height de .sm.is-narrow .sm-panel.
      const panelTop = H * NARROW_PANEL_RATIO;
      const bandTop = narrowBandTop;
      const available = Math.max(120, panelTop - bandTop - 10);
      let height = Math.min(available, (C * 0.92) / aspect);
      let width = height * aspect;
      if (width > C * 0.92) {
        width = C * 0.92;
        height = width / aspect;
      }
      return {
        x: (C - width) / 2,
        y: bandTop + (available - height) / 2,
        w: width,
        h: height,
      };
    }
    const span = C - 420 - layout.padX;
    let width = Math.min(span * 0.88, 980);
    let height = width / aspect;
    if (height > H * 0.56) {
      height = H * 0.56;
      width = height * aspect;
    }
    return { x: layout.padX + (span - width) / 2, y: (H - height) / 2 + 10, w: width, h: height };
  }

  /** @param {Rect} rect @param {boolean} animate */
  function placeImage(rect, animate) {
    imgEl.style.transition = animate
      ? `left 0.8s ${EASE_FLIP}, top 0.8s ${EASE_FLIP}, width 0.8s ${EASE_FLIP}, height 0.8s ${EASE_FLIP}`
      : 'none';
    for (const el of [imgEl, hitEl]) {
      el.style.left = `${rect.x}px`;
      el.style.top = `${rect.y}px`;
      el.style.width = `${rect.w}px`;
      el.style.height = `${rect.h}px`;
    }
  }

  /* ---------------------- gestos sobre la foto de la ficha ------------------- */

  /** ¿El punto cae dentro de la foto grande? @param {number} x @param {number} y */
  function isOverImage(x, y) {
    const rect = imgEl.getBoundingClientRect();
    return rect.width > 0 && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }

  /** Cambia al ángulo anterior/siguiente del producto abierto. @param {number} direction */
  function shiftImage(direction) {
    if (!state || state.phase !== 'open') return false;
    const record = wall.cellRecord(state.cell);
    if (!record) return false;
    const gallery = productImages(products[record.productIndex]);
    if (gallery.length < 2) return false;

    const current = imageIndex.get(record.productIndex) ?? 0;
    const next = (current + direction + gallery.length) % gallery.length;
    imageIndex.set(record.productIndex, next);
    lastSwipe = Date.now();
    imgEl.src = gallery[next];
    if (!lightboxEl.hidden) lightboxImg.src = gallery[next];
    renderDetail();
    return true;
  }

  function openLightbox() {
    if (!state || state.phase !== 'open') return;
    const record = wall.cellRecord(state.cell);
    if (!record) return;
    const product = products[record.productIndex];
    const gallery = productImages(product);
    lightboxImg.src = gallery[imageIndex.get(record.productIndex) ?? 0] ?? product.image;
    lightboxImg.alt = product.name;
    lensHide();
    lightboxOpenedAt = Date.now();
    resetView();
    lightboxEl.hidden = false;
    requestAnimationFrame(() => lightboxEl.classList.add('is-on'));
  }

  function closeLightbox() {
    if (lightboxEl.hidden) return;
    lightboxEl.classList.remove('is-on');
    lightboxEl.hidden = true;
  }

  /** Gestos: swipe horizontal cambia de ángulo; el toque abre el visor. */
  let gesture = null;
  /** Marca del último swipe, para ignorar el click sintético posterior. */
  let lastSwipe = 0;

  function onGestureStart(event) {
    if (!state || state.phase !== 'open' || !lightboxEl.hidden) return;
    if (!isOverImage(event.clientX, event.clientY)) return;
    gesture = { x: event.clientX, y: event.clientY, id: event.pointerId, moved: false };
  }

  function onGestureMove(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    if (Math.abs(event.clientX - gesture.x) > 8 || Math.abs(event.clientY - gesture.y) > 8) {
      gesture.moved = true;
    }
  }

  function onGestureEnd(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    gesture = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      // Deslizar sobre la foto pasa a la prenda anterior/siguiente.
      step(dx < 0 ? 1 : -1);
      return;
    }
    // En touch abrimos también acá: algunos navegadores móviles no emiten el
    // click si el gesto se interpretó como scroll. openLightbox es idempotente,
    // así que si después llega el click no pasa nada.
    if (event.pointerType !== 'mouse' && Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      if (Date.now() - lastSwipe > 450) openLightbox();
    }
  }

  hitEl.addEventListener('pointerdown', onGestureStart);
  hitEl.addEventListener('pointermove', onGestureMove);
  hitEl.addEventListener('pointerup', onGestureEnd);
  hitEl.addEventListener('pointercancel', () => {
    gesture = null;
  });
  // El toque se resuelve con 'click': en mobile llega siempre, aunque el
  // navegador recicle el pointerup como scroll. El swipe deja su marca para que
  // su click sintético no abra el visor.
  hitEl.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (Date.now() - lastSwipe < 450) return;
    openLightbox();
  });
  hitEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openLightbox();
    }
  });

  /* --------------------- gestos del visor ampliado ------------------------- */

  const LENS_MIN = 1;
  const LENS_MAX = 4;

  /** @type {Map<number, {x: number, y: number}>} */
  const pointers = new Map();
  let view = { scale: 1, x: 0, y: 0 };
  let pinchStart = 0;
  let pinchBase = 1;
  let moved = false;
  let startX = 0;
  let startY = 0;
  let startTime = 0;

  function applyView() {
    lightboxImg.style.transform = `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`;
  }

  function resetView() {
    view = { scale: 1, x: 0, y: 0 };
    applyView();
  }

  /** Mantiene la imagen dentro de límites razonables al panear. */
  function clampPan() {
    const rect = lightboxImg.getBoundingClientRect();
    const limitX = Math.max(0, (rect.width * view.scale - rect.width) / 2);
    const limitY = Math.max(0, (rect.height * view.scale - rect.height) / 2);
    view.x = Math.max(-limitX, Math.min(limitX, view.x));
    view.y = Math.max(-limitY, Math.min(limitY, view.y));
  }

  /** @param {number} x @param {number} y */
  function distance(x1, y1, x2, y2) {
    return Math.hypot(x2 - x1, y2 - y1);
  }

  lightboxEl.addEventListener('pointerdown', (event) => {
    if (lightboxEl.hidden) return;
    lightboxEl.setPointerCapture?.(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size === 1) {
      moved = false;
      startX = event.clientX;
      startY = event.clientY;
      startTime = Date.now();
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchStart = distance(a.x, a.y, b.x, b.y) || 1;
      pinchBase = view.scale;
      moved = true;
    }
  });

  lightboxEl.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    const previous = pointers.get(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const current = distance(a.x, a.y, b.x, b.y) || 1;
      view.scale = Math.max(LENS_MIN, Math.min(LENS_MAX, pinchBase * (current / pinchStart)));
      clampPan();
      applyView();
      return;
    }

    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    if (Math.abs(event.clientX - startX) > 6 || Math.abs(event.clientY - startY) > 6) moved = true;

    // Con zoom, un dedo mueve la imagen; sin zoom, el movimiento se resuelve al soltar.
    if (view.scale > 1.02) {
      view.x += dx;
      view.y += dy;
      clampPan();
      applyView();
    }
  });

  function endPointer(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);

    if (pointers.size > 0) return;

    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    const elapsed = Date.now() - startTime;

    // Toque corto y quieto: si hay zoom lo vuelve a 1, si no cierra.
    if (!moved && elapsed < 400) {
      if (view.scale > 1.02) resetView();
      else closeLightbox();
      return;
    }

    // Arrastre horizontal sin zoom: variante anterior/siguiente de la prenda.
    if (view.scale <= 1.02 && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      shiftImage(dx < 0 ? 1 : -1);
      resetView();
    }
  }

  lightboxEl.addEventListener('pointerup', endPointer);
  lightboxEl.addEventListener('pointercancel', endPointer);

  document.addEventListener('keydown', onKeyDown);

  /** @param {KeyboardEvent} event */
  function onKeyDown(event) {
    if (event.key === 'Escape' && !lightboxEl.hidden) {
      event.stopPropagation();
      closeLightbox();
    }
  }

  function syncSuspended() {
    gallery.classList.toggle('is-blurred', !!state && state.phase !== 'out');
    onOpenChange?.(!!state);
  }

  /** @param {number} cell @param {boolean} animate */
  function open(cell, animate = true) {
    lensHide();
    closeLightbox();
    const record = wall.cellRecord(cell);
    if (!record) return;
    if (state) {
      if (animate) step(0, cell);
      else jumpTo(cell);
      return;
    }
    clearTimeout(exitTimer);

    const start = (animate ? wall.imageRect(cell) : null) ?? detailRect(cell);
    state = { cell, phase: animate ? 'in' : 'open', from: start, to: start };

    const product = products[record.productIndex];
    imgEl.src = product.image;
    imgEl.alt = product.name;
    imgEl.style.display = 'block';
    hitEl.style.display = 'block';
    placeImage(start, false);

    wall.setZoomed(cell);
    syncSuspended();
    onRouteChange?.(product);

    if (!animate) {
      state.phase = 'open';
      state.to = detailRect(cell);
      placeImage(state.to, false);
      renderDetail();
      return;
    }

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!state) return;
        state.phase = 'open';
        state.to = detailRect(cell);
        placeImage(state.to, true);
        renderDetail();
      });
    });
  }

  /**
   * Jump straight to an open state (used for deep links and back/forward where
   * there is no card to fly out of).
   * @param {number} cell
   */
  function jumpTo(cell) {
    const record = wall.cellRecord(cell);
    if (!record) return;
    const product = products[record.productIndex];
    const to = detailRect(cell);
    state = { cell, phase: 'open', from: to, to };
    imgEl.src = product.image;
    imgEl.alt = product.name;
    imgEl.style.display = 'block';
    hitEl.style.display = 'block';
    placeImage(to, false);
    wall.setZoomed(cell);
    syncSuspended();
    renderDetail();
    onRouteChange?.(product);
  }

  /** @param {number} productIndex */
  function nearestCell(productIndex) {
    const layout = wall.layout;
    let best = null;
    let bestDistance = Infinity;
    for (const record of wall.cells.values()) {
      if (record.productIndex !== productIndex) continue;
      const distance = Math.abs(centerForColumn(record.column, layout) - wall.state.x);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = record.cell;
      }
    }
    return best;
  }

  function close() {
    if (!state || state.phase === 'out') return;
    closeLightbox();
    const cell = state.cell;
    const product = products[wall.cellRecord(cell)?.productIndex ?? 0];
    const back = wall.imageRect(cell) ?? state.from;

    state = { ...state, phase: 'out', to: back };
    placeImage(back, true);

    // Alto real de la hoja: el aviso de "agregado" se apoya justo arriba.
    const sheet = root.querySelector('.sm-panel');
    if (sheet) {
      root.style.setProperty('--sheet-h', `${Math.round(sheet.getBoundingClientRect().height)}px`);
    }

    detailEl.replaceChildren();
    gallery.classList.remove('is-blurred');
    wall.setZoomed(null);
    onRouteChange?.(null);

    syncSuspended();
    clearTimeout(exitTimer);
    exitTimer = window.setTimeout(() => {
      if (state?.phase !== 'out') return;
      state = null;
      imgEl.style.display = 'none';
      hitEl.style.display = 'none';
      infoEl.hidden = true;
      detailEl.replaceChildren();
      syncSuspended();
    }, 760);

    void product;
  }

  /**
   * Move to another pair while zoomed.
   * @param {number} direction
   * @param {number} [absoluteCell]
   */
  function step(direction, absoluteCell) {
    if (!state) return;
    closeLightbox();
    const current = wall.cellRecord(state.cell);
    if (!current) return;

    const count = products.length;
    const nextProductIndex =
      absoluteCell !== undefined
        ? (wall.cellRecord(absoluteCell)?.productIndex ?? 0)
        : (((current.productIndex + direction) % count) + count) % count;

    const nextCell = absoluteCell !== undefined ? absoluteCell : bestCellForProduct(current.column, nextProductIndex);
    if (nextCell === undefined || nextCell === null) return;

    const nextRecord = wall.cellRecord(nextCell);
    if (!nextRecord) return;

    wall.setZoomed(nextCell);
    wall.centerOn(nextRecord.column);
    sfx?.('click');

    state = { cell: nextCell, phase: 'open', from: state.to, to: detailRect(nextCell) };
    placeImage(state.to, true);
    imgEl.src = products[nextRecord.productIndex].image;
    imgEl.alt = products[nextRecord.productIndex].name;
    renderDetail();
    onRouteChange?.(products[nextRecord.productIndex]);
  }

  /**
   * The visible cell showing `productIndex`, preferring the one nearest the
   * reference column so the wall does not jump across the ring.
   * @param {number} nearColumn @param {number} productIndex
   */
  function bestCellForProduct(nearColumn, productIndex) {
    let best = null;
    let bestDistance = Infinity;
    for (const record of wall.cells.values()) {
      if (record.productIndex !== productIndex) continue;
      const distance = Math.abs(record.column - nearColumn);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = record.cell;
      }
    }
    return best;
  }

  function renderDetail() {
    if (!state || state.phase !== 'open') return;
    const record = wall.cellRecord(state.cell);
    if (!record) return;
    const product = products[record.productIndex];
    const count = products.length;
    const chosen = sizes.get(record.productIndex) ?? (product.sizes.length === 1 ? product.sizes[0] : '');
    if (chosen && !sizes.has(record.productIndex)) sizes.set(record.productIndex, chosen);

    // Nombre, colorway y precio viven en la hoja (diseño original).
    infoEl.hidden = true;

    // Aviso accesible: se anuncia apenas aparece y vuelve a anunciarse cada vez
    // que el usuario intenta agregar sin talle.
    const hint = h(
      'span',
      { class: 'sm-panel-hint', role: 'alert', 'aria-live': 'assertive', hidden: true },
      'Elegí un talle para continuar',
    );

    const sizeButtons = product.sizes.map((size) =>
      h(
        'button',
        {
          class: 'sm-sz',
          type: 'button',
          role: 'radio',
          'aria-checked': size === chosen ? 'true' : 'false',
          onclick: () => {
            sizes.set(record.productIndex, size);
            hint.hidden = true;
            sizeGrid.classList.remove('is-alert');
            record.el.classList.remove('is-nudge');
            renderDetail();
          },
        },
        size,
      ),
    );

    const singleSize = product.sizes.length === 1;
    const sizeGrid = h(
      'div',
      { class: `sm-size-grid${singleSize ? ' is-single' : ''}`, role: 'radiogroup', 'aria-label': 'Talle' },
      sizeButtons,
    );

    const add = h(
      'button',
      {
        class: 'sm-btn sm-panel-add',
        type: 'button',
        onclick: () => {
          if (!chosen) {
            hint.hidden = false;
            sizeGrid.classList.remove('is-alert');
            // Reinicia la animación de aviso aunque el usuario insista.
            void sizeGrid.offsetWidth;
            sizeGrid.classList.add('is-alert');
            record.el.classList.add('is-nudge');
            sizeGrid.querySelector('.sm-sz')?.focus({ preventScroll: true });
            window.setTimeout(() => {
              sizeGrid.classList.remove('is-alert');
              record.el.classList.remove('is-nudge');
            }, 900);
            return;
          }
          onAdd?.(product, chosen);
          // Feedback inmediato en el propio botón (además del aviso flotante).
          add.classList.add('is-added');
          add.textContent = `✓ Agregado · Talle ${chosen}`;
          window.setTimeout(() => {
            add.classList.remove('is-added');
            add.textContent = 'Agregar al carrito';
          }, 1400);
        },
      },
      'Agregar al carrito',
    );

    const gallery = productImages(product);
    const activeImage = Math.min(imageIndex.get(record.productIndex) ?? 0, gallery.length - 1);
    if (gallery.length > 1) imgEl.src = gallery[activeImage];

    // Si hay fotos de otros ángulos, se cambian con puntos discretos: la imagen
    // grande sigue siendo un recorte con transparencia, nunca una miniatura
    // cuadrada.
    const dots =
      gallery.length > 1
        ? h(
            'div',
            { class: 'sm-panel-dots', role: 'group', 'aria-label': 'Ángulos del producto' },
            gallery.map((source, index) =>
              h('button', {
                class: `sm-dot${index === activeImage ? ' is-active' : ''}`,
                type: 'button',
                'aria-label': `Ángulo ${index + 1} de ${gallery.length}`,
                'aria-pressed': index === activeImage ? 'true' : 'false',
                onclick: () => {
                  imageIndex.set(record.productIndex, index);
                  imgEl.src = source;
                  renderDetail();
                },
              }),
            ),
          )
        : null;

    const panel = h(
      'div',
      { class: 'sm-panel sm-in' },
      h(
        'div',
        { class: 'sm-panel-head' },
        h('span', { class: 'sm-panel-name' }, product.name),
        h('span', { class: 'sm-panel-colorway' }, product.colorway),
        h(
          'span',
          { class: 'sm-panel-price' },
          h('span', { class: 'sm-price-now' }, `US$ ${product.price.toLocaleString('es-AR')}`),
          usdArsRate > 0
            ? h('span', { class: 'sm-panel-price-ars' }, `≈ ${formatArs(usdToArs(product.price, usdArsRate))} ARS`)
            : null,
        ),
      ),
      dots,
      h(
        'div',
        { class: 'sm-panel-sizes' },
        h('div', { class: 'sm-panel-sizehead' }, h('span', { class: 'sm-kicker is-light' }, 'Elegí tu talle'), hint),
        sizeGrid,
      ),
      add,
    );

    detailEl.replaceChildren(
      h(
        'div',
        { class: 'sm-detail-count sm-in' },
        `${pad2(record.productIndex + 1)} / ${pad2(count)}${product.category ? ` — ${product.category}` : ''}`,
      ),
      panel,
      h(
        'div',
        { class: 'sm-nav sm-in' },
        h(
          'div',
          { class: 'sm-nav-group' },
          h(
            'button',
            { class: 'sm-nav-btn', type: 'button', 'aria-label': 'Anterior', onclick: () => step(-1) },
            '←',
          ),
          h('button', { class: 'sm-nav-btn', type: 'button', 'aria-label': 'Siguiente', onclick: () => step(1) }, '→'),
        ),
        h(
          'button',
          { class: 'sm-nav-btn sm-nav-close', type: 'button', 'aria-label': 'Cerrar', title: 'Cerrar', onclick: close },
          '×',
        ),
      ),
    );
  }

  return {
    open,
    /**
     * Open a pair by catalog index, choosing the card nearest the current view.
     * @param {number} productIndex @param {boolean} [animate]
     */
    openProduct(productIndex, animate = true) {
      const cell = nearestCell(productIndex);
      if (cell == null) return;
      if (state) {
        if (animate) step(0, cell);
        else jumpTo(cell);
      } else {
        open(cell, animate);
      }
    },
    lensMove,
    lensHide,
    close,
    step,
    /**
     * Re-measure the open pair after a viewport change.
     */
    relayout() {
      if (!state) return;
      state.to = detailRect(state.cell);
      placeImage(state.to, false);
    },
    isOpen() {
      return !!state;
    },
    cell() {
      return state?.cell ?? null;
    },
    product() {
      if (!state) return null;
      const record = wall.cellRecord(state.cell);
      return record ? products[record.productIndex] : null;
    },
    destroy() {
      clearTimeout(exitTimer);
      document.removeEventListener('keydown', onKeyDown);
      imgEl.remove();
      detailEl.remove();
      lensEl.remove();
      hitEl.remove();
      lightboxEl.remove();
      infoEl.remove();
    },
  };
}
