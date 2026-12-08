import { h } from '../lib/dom.js';
import { brandMark } from './brand.js';

/**
 * Top bar: wordmark, interface-sound toggle, bag.
 * @param {{
 *   wordmark: string,
 *   sections?: Array<{{ id: string, label: string }}>,
 *   activeSection?: string|null,
 *   onSection?: (id: string|null) => void,
 *   onHome: () => void,
 *   onBag: () => void,
 *   onToggleFx: () => void,
 * }} config
 */
export function createHeader({ wordmark, sections = [], activeSection = null, onSection, onHome, onBag, onToggleFx }) {
  const fxButton = h(
    'button',
    { class: 'sm-hd-btn', type: 'button', 'data-sound': '1', 'aria-pressed': 'true' },
    'FX sí',
  );
  fxButton.addEventListener('click', onToggleFx);

  // Carrito: icono + contador de unidades (sin texto, se entiende solo).
  const bagCount = h('span', { class: 'sm-bag-count', hidden: true }, '0');
  const bagIcon = h('span', { class: 'sm-bag-icon', 'aria-hidden': 'true' });
  bagIcon.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/>' +
    '<path d="M2.5 3h2.2l2.3 11.2a1.6 1.6 0 0 0 1.6 1.3h9.3a1.6 1.6 0 0 0 1.6-1.3L21 7H6"/>' +
    '</svg>';

  const bagButton = h(
    'button',
    { class: 'sm-hd-btn sm-bag-btn', type: 'button', 'aria-label': 'Abrir el carrito' },
    bagIcon,
    bagCount,
  );
  bagButton.addEventListener('click', onBag);

  const logo = h('button', { class: 'sm-logo', type: 'button', 'aria-label': `${wordmark} home` }, brandMark({ height: 20 }));
  logo.addEventListener('click', onHome);

  // Tira de secciones: es la navegación principal de la tienda.
  const navLinks = [
    h(
      'button',
      {
        class: `sm-section-link${activeSection ? '' : ' is-active'}`,
        type: 'button',
        'aria-current': activeSection ? null : 'page',
        onclick: () => onSection?.(null),
      },
      'Todo',
    ),
    ...sections.map((section) =>
      h(
        'button',
        {
          class: `sm-section-link${activeSection === section.id ? ' is-active' : ''}`,
          type: 'button',
          'aria-current': activeSection === section.id ? 'page' : null,
          onclick: () => onSection?.(section.id),
        },
        section.label,
      ),
    ),
  ];

  const sectionNav = sections.length
    ? h(
        'nav',
        { class: 'sm-sections', 'data-ui': '1', 'aria-label': 'Secciones' },
        h('div', { class: 'sm-sections-track' }, navLinks),
      )
    : null;

  const el = h(
    'div',
    { class: 'sm-topbar', 'data-ui': '1' },
    h(
      'header',
      { class: 'sm-header', 'data-ui': '1' },
      logo,
      h('div', { class: 'sm-header-actions' }, fxButton, bagButton),
    ),
    sectionNav,
  );

  return {
    el,
    /** @param {number} count */
    setCount(count) {
      const total = Math.max(0, Math.round(Number(count) || 0));
      if (total > 0) {
        bagCount.hidden = false;
        bagCount.textContent = total > 99 ? '99+' : String(total);
      } else {
        bagCount.hidden = true;
        bagCount.textContent = '0';
      }
      bagButton.setAttribute(
        'aria-label',
        total === 0 ? 'Abrir el carrito, vacío' : `Abrir el carrito, ${total} ${total === 1 ? 'producto' : 'productos'}`,
      );
      bagButton.classList.toggle('is-empty', total === 0);
    },
    /** @param {boolean} enabled */
    setFx(enabled) {
      fxButton.textContent = enabled ? 'FX sí' : 'FX no';
      fxButton.setAttribute('aria-pressed', enabled ? 'true' : 'false');
      fxButton.setAttribute('aria-label', enabled ? 'Apagar los sonidos' : 'Prender los sonidos');
      fxButton.classList.toggle('is-off', !enabled);
    },
  };
}

/**
 * Bottom bar: hint, orbit toggle, progress rule, pair count.
 * @param {{ autoplay: boolean, pieces: string, onTogglePlay: () => void }} config
 */
export function createFooter({ autoplay, pieces, onTogglePlay }) {
  const hint = h('span', { class: 'sm-kicker' }, 'Arrastrá o hacé scroll');
  const playButton = autoplay
    ? h('button', { class: 'sm-btn sm-pill', type: 'button', 'aria-pressed': 'true' }, 'Pausar órbita')
    : null;
  playButton?.addEventListener('click', onTogglePlay);

  const bar = h('div', { class: 'sm-progress-bar' });
  const progress = h('div', { class: 'sm-progress' }, bar);

  const el = h(
    'div',
    { class: 'sm-footer', 'data-ui': '1' },
    hint,
    playButton,
    progress,
    h('span', { class: 'sm-kicker sm-pairs' }, pieces),
  );

  return {
    el,
    /** @param {boolean} playing */
    setPlaying(playing) {
      if (!playButton) return;
      playButton.textContent = playing ? 'Pausar órbita' : 'Reanudar órbita';
      playButton.setAttribute('aria-pressed', playing ? 'true' : 'false');
    },
    /** @param {{ width: string, transform: string }} placed */
    setProgress(placed) {
      bar.style.width = placed.width;
      bar.style.transform = placed.transform;
    },
    /** @param {boolean} narrow */
    setNarrow(narrow) {
      hint.textContent = narrow ? 'Deslizá para explorar' : 'Arrastrá o hacé scroll';
    },
  };
}

/** Toast used by "Add to bag". */
export function createToast(root) {
  const label = h('span', { class: 'sm-toast-text' }, '');
  const viewBag = h('button', { class: 'sm-toast-action', type: 'button' }, 'Ver carrito');
  const el = h(
    'div',
    { class: 'sm-toast', 'data-ui': '1', role: 'status', 'aria-live': 'polite' },
    label,
    viewBag,
  );
  root.append(el);

  let timer = 0;
  return {
    el,
    set onViewBag(fn) {
      viewBag.onclick = fn;
    },
    /** @param {string} text */
    show(text) {
      label.textContent = `Agregado — ${text}`;
      el.classList.add('is-visible');
      clearTimeout(timer);
      timer = window.setTimeout(() => el.classList.remove('is-visible'), 2400);
    },
    hide() {
      clearTimeout(timer);
      el.classList.remove('is-visible');
    },
  };
}

/**
 * Custom pointer for fine pointers: the chrome logo (public/media/cursor-chrome.png).
 *
 * El navegador oculta el cursor nativo (`.sm[data-pointer="fine"] { cursor: none }`)
 * y este elemento sigue al mouse desde el rAF del muro.
 */
export function createCursor(root) {
  // Precarga: si no, el primer movimiento muestra el hueco antes de la imagen.
  const img = new Image();
  img.src = '/media/cursor-chrome.png';

  const dot = h('div', { class: 'sm-cursor-dot', 'aria-hidden': 'true' });
  const el = h('div', { class: 'sm-cursor', 'aria-hidden': 'true' }, dot);
  root.append(el);
  return { el };
}
