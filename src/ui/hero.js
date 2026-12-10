import { h } from '../lib/dom.js';

/**
 * Hero de portada: la foto de la colección a pantalla completa con un llamado a
 * explorar. Al tocar el botón se retira y deja ver el muro 3D que ya está
 * detrás (no hay scroll de por medio).
 *
 * @param {{
 *   image: string,
 *   kicker?: string,
 *   title?: string,
 *   body?: string,
 *   cta?: string,
 *   onExplore: () => void,
 * }} config
 */
export function createHero({
  image,
  kicker = 'Drop FW26',
  title = 'Tech Fleece',
  body = 'Cuatro siluetas de la misma familia. Abrigo liviano, corte técnico y el escudo en el pecho.',
  cta = 'Explorar productos',
  onExplore,
}) {
  const ctaButton = h(
    'button',
    { class: 'sm-hero-cta', type: 'button' },
    cta,
    h('span', { class: 'sm-hero-arrow', 'aria-hidden': 'true' }, '→'),
  );

  const hint = h('span', { class: 'sm-hero-hint' }, 'Después podés arrastrar el muro para recorrer el catálogo');

  const el = h(
    'section',
    { class: 'sm-hero', 'data-ui': '1', 'aria-label': 'Presentación de la colección' },
    h('img', { class: 'sm-hero-media', src: image, alt: '', draggable: 'false' }),
    h('div', { class: 'sm-hero-scrim', 'aria-hidden': 'true' }),
    h(
      'div',
      { class: 'sm-hero-content' },
      h('span', { class: 'sm-hero-kicker' }, kicker),
      h('h1', { class: 'sm-hero-title' }, title),
      h('p', { class: 'sm-hero-body' }, body),
      h('div', { class: 'sm-hero-actions' }, ctaButton),
      hint,
    ),
  );

  let open = true;

  function explore() {
    if (!open) return;
    open = false;
    el.classList.add('is-leaving');
    el.setAttribute('aria-hidden', 'true');
    onExplore?.();
    window.setTimeout(() => {
      el.hidden = true;
    }, 620);
  }

  ctaButton.addEventListener('click', explore);

  // Escape también entra al catálogo: el hero no debe atrapar al usuario.
  el.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') explore();
  });

  // El foco arranca en el botón para que el teclado tenga un punto de entrada.
  requestAnimationFrame(() => {
    ctaButton.focus({ preventScroll: true });
    el.classList.add('is-in');
  });

  return {
    el,
    explore,
    isOpen: () => open,
  };
}
