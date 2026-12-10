import { h } from '../lib/dom.js';
import { FAQ, FAQ_WHATSAPP } from '../data/faq.js';

/**
 * Sección de preguntas frecuentes: acordeón accesible con `<details>`, que
 * funciona sin JavaScript y mantiene el foco del teclado.
 *
 * @param {{ onContact?: () => void }} [config]
 */
export function createFaq({ onContact } = {}) {
  const items = FAQ.map((entry, index) =>
    h(
      'details',
      { class: 'sm-faq-item', name: 'faq', open: index === 0 ? '' : null },
      h(
        'summary',
        { class: 'sm-faq-q' },
        h('span', { class: 'sm-faq-index' }, String(index + 1).padStart(2, '0')),
        h('span', { class: 'sm-faq-text' }, entry.q),
        h('span', { class: 'sm-faq-icon', 'aria-hidden': 'true' }),
      ),
      h('p', { class: 'sm-faq-a' }, entry.a),
    ),
  );

  const contact = h(
    'button',
    { class: 'sm-faq-contact', type: 'button' },
    'Hacé tu pregunta por WhatsApp',
  );
  contact.addEventListener('click', () => onContact?.());

  return h(
    'section',
    { class: 'sm-section sm-faq', id: 'preguntas', 'aria-labelledby': 'faq-title' },
    h(
      'div',
      { class: 'sm-section-head' },
      h('span', { class: 'sm-section-kicker' }, 'Preguntas frecuentes'),
      h('h2', { class: 'sm-section-title', id: 'faq-title' }, 'Todo lo que suelen preguntar'),
    ),
    h('div', { class: 'sm-faq-list' }, items),
    h('div', { class: 'sm-faq-foot' }, h('span', { class: 'sm-faq-foot-text' }, '¿Te quedó otra duda?'), contact),
  );
}
