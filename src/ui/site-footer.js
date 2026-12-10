import { h } from '../lib/dom.js';
import { brandMark } from './brand.js';
import { shop } from '../data/shop.js';
import { SECTIONS } from '../data/sections.js';
import { FAQ_WHATSAPP } from '../data/faq.js';

/**
 * Footer del sitio: marca, navegación, contacto, redes y legales.
 *
 * @param {{
 *   onNavigate?: (url: string) => void,
 *   whatsapp?: string,
 *   email?: string,
 *   instagram?: string,
 *   tiktok?: string,
 * }} [config]
 */
export function createSiteFooter({
  onNavigate,
  whatsapp = FAQ_WHATSAPP,
  email = 'hola@andresstore.com',
  instagram = 'https://instagram.com/',
  tiktok = 'https://tiktok.com/',
} = {}) {
  /** @param {string} label @param {string} href @param {string} path */
  const link = (label, href, path) =>
    path
      ? h('button', { class: 'sm-foot-link', type: 'button', onclick: () => onNavigate?.(path) }, label)
      : h('a', { class: 'sm-foot-link', href, target: '_blank', rel: 'noopener noreferrer' }, label);

  /** Icono de red social: SVG simple, sin dependencias. @param {string} name */
  const social = (name, href, path) => {
    const paths = {
      instagram:
        '<rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" stroke="none" />',
      tiktok:
        '<path d="M15 3v8.2a3.6 3.6 0 1 1-3.1-3.57" /><path d="M15 3c.3 2.2 1.9 3.8 4 4" />',
      whatsapp:
        '<path d="M20 12a8 8 0 1 1-3.2-6.4L20 4l-1.1 3.3A7.9 7.9 0 0 1 20 12Z" /><path d="M9.2 9.4c.3 2 2.4 4.1 4.4 4.4l1-1.2 1.8.7c-.2 1.5-1.3 2.3-2.6 2.2-2.9-.3-5.7-3.1-6-6-.1-1.3.7-2.4 2.2-2.6l.7 1.8-1.5.7Z" />',
    };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.6');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = paths[name] ?? '';

    return h(
      'a',
      {
        class: 'sm-foot-social',
        href: path ? '#' : href,
        target: path ? null : '_blank',
        rel: 'noopener noreferrer',
        'aria-label': name,
        onclick: path
          ? (event) => {
              event.preventDefault();
              onNavigate?.(path);
            }
          : null,
      },
      svg,
    );
  };

  const year = new Date().getFullYear();

  return h(
    'footer',
    { class: 'sm-section sm-sitefoot', id: 'contacto', 'aria-labelledby': 'foot-title' },
    h(
      'div',
      { class: 'sm-foot-main' },
      h(
        'div',
        { class: 'sm-foot-brand' },
        brandMark({ height: 24, className: 'brand-mark sm-foot-logo' }),
        h(
          'p',
          { class: 'sm-foot-tagline', id: 'foot-title' },
          'Zapatillas y streetwear originales, curados por drops. Envíos a todo el país.',
        ),
        h('div', { class: 'sm-foot-socials' }, social('instagram', instagram), social('whatsapp', `https://wa.me/${whatsapp}`), social('tiktok', tiktok)),
      ),
      h(
        'nav',
        { class: 'sm-foot-col', 'aria-label': 'Tienda' },
        h('span', { class: 'sm-foot-title' }, 'Tienda'),
        ...SECTIONS.map((section) => link(section.label, '#', `/${section.id}`)),
        link('Todo el catálogo', '#', '/'),
      ),
      h(
        'nav',
        { class: 'sm-foot-col', 'aria-label': 'Ayuda' },
        h('span', { class: 'sm-foot-title' }, 'Ayuda'),
        link('Preguntas frecuentes', '#preguntas'),
        link('Envíos y entregas', '#preguntas'),
        link('Cambios y devoluciones', '#preguntas'),
        link('Términos y condiciones', '#'),
      ),
      h(
        'div',
        { class: 'sm-foot-col' },
        h('span', { class: 'sm-foot-title' }, 'Contacto'),
        h('a', { class: 'sm-foot-link', href: `mailto:${email}` }, email),
        h('a', { class: 'sm-foot-link', href: `https://wa.me/${whatsapp}`, target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp'),
        h('span', { class: 'sm-foot-muted' }, 'Buenos Aires, Argentina'),
        h('span', { class: 'sm-foot-muted' }, 'Lun a vie, 10 a 18 h'),
      ),
    ),
    h(
      'div',
      { class: 'sm-foot-bottom' },
      h('span', { class: 'sm-foot-legal' }, `© ${year} ${shop.wordmark}. Todos los derechos reservados.`),
      h('span', { class: 'sm-foot-legal' }, 'Pagás con Mercado Pago · Pesos argentinos'),
    ),
  );
}
