/**
 * Secciones de la tienda.
 *
 * Cada producto pertenece a una o más secciones. La categoría (`Zapatillas`,
 * `Botas`, `Mocasines`…) describe la prenda; la sección es la vidriera donde se
 * muestra. Un mismo producto puede estar en dos: el buzo Tech Fleece del Chelsea
 * aparece en `tech` y en `hoodies`.
 */

export const SECTIONS = [
  {
    id: 'zapatillas',
    label: 'Zapatillas',
    blurb: 'Sneakers, botas y zapatos de vestir. Stock limitado por drop.',
  },
  {
    id: 'tech',
    label: 'Ropa Tech',
    blurb: 'Tech Fleece y conjuntos técnicos originales, por encargo.',
  },
  {
    id: 'hoodies',
    label: 'Hoodies',
    blurb: 'Buzos y camperas con capucha.',
  },
  {
    id: 'remeras',
    label: 'Remeras',
    blurb: 'Remeras y básicos de temporada.',
  },
];

/** @type {string[]} */
export const SECTION_IDS = SECTIONS.map((section) => section.id);

/** @param {string} id */
export function findSection(id) {
  return SECTIONS.find((section) => section.id === id) ?? null;
}

/**
 * ¿El producto se muestra en esta sección?
 * @param {{ sections?: string[] }} product
 * @param {string} id
 */
export function inSection(product, id) {
  return Array.isArray(product?.sections) && product.sections.includes(id);
}

/**
 * Filtra el catálogo por sección. Sin sección devuelve todo.
 * @param {any[]} products
 * @param {string|null} id
 */
export function productsForSection(products, id) {
  if (!id) return products;
  return products.filter((product) => inSection(product, id));
}
