import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { SECTION_IDS } from '../src/data/sections.js';
import { measureImageFile, resolvePublicFile } from './images.js';

/**
 * Catálogo de productos.
 *
 * Vive en un JSON editable (`data/catalog.json`) y es la única fuente de verdad:
 * el servidor valida y re-precía con esto, y el frontend lo consume por
 * `GET /api/products`. La primera vez se siembra con el catálogo original de la
 * tienda, así la tienda arranca igual que el diseño.
 */

const READY_SIZES = ['7', '7.5', '8', '8.5', '9', '9.5', '10', '10.5', '11', '12'];

export class CatalogError extends Error {
  /** @param {string} message @param {Record<string, string>} [fields] */
  constructor(message, fields) {
    super(message);
    this.name = 'CatalogError';
    this.fields = fields ?? {};
  }
}

/** Catálogo original, usado solo para sembrar el archivo la primera vez. */
export const SEED_PRODUCTS = [
  {
    id: 'yWZsrLJhJ',
    slug: 'penny-loafer',
    name: 'Penny Loafer',
    category: 'Mocasines',
sections: ['zapatillas'],
    colorway: 'Taupe Suede / Cream Sole',
    price: 145,
    image: '/media/penny-loafer.png',
    blurb:
      'A soft suede penny loafer on a stacked cream sole. Unlined vamp, hand-stitched apron and a low profile that sits under a trouser break.',
  },
  {
    id: 'pMhFE3X16',
    slug: 'trail-hiker-mid',
    name: 'Trail Hiker Mid',
    category: 'Botas',
sections: ['zapatillas'],
    colorway: 'Stone / Black / Orange',
    price: 175,
    image: '/media/trail-hiker-mid.png',
    blurb:
      'A mid-cut hiker with a lugged rubber outsole, padded collar and a stone nubuck upper. Built for wet pavement and long weekends.',
  },
  {
    id: 'XBk65bERR',
    slug: 'cap-toe-oxford',
    name: 'Cap-Toe Oxford',
    category: 'Zapatos de vestir',
sections: ['zapatillas'],
    colorway: 'Chestnut Leather',
    price: 210,
    image: '/media/cap-toe-oxford.png',
    blurb:
      'Goodyear-welted chestnut calfskin with a closed lacing and a hand-burnished cap toe. A shoe that keeps its shape for a decade.',
  },
  {
    id: 'MK5o6M0Pk',
    slug: 'work-boot',
    name: 'Work Boot',
    category: 'Botas',
sections: ['zapatillas'],
    colorway: 'Tobacco Suede / Gum',
    price: 165,
    image: '/media/work-boot.png',
    blurb:
      'Six-inch tobacco suede work boot with a gum commando sole, speed hooks and a resoleable welt. Wears in, not out.',
  },
  {
    id: 'pYazZP7sJ',
    slug: 'court-high',
    name: 'Court High',
    category: 'Zapatillas',
sections: ['zapatillas'],
    colorway: 'Varsity Red / Black / Sail',
    price: 180,
    image: '/media/court-high.png',
    blurb:
      'A varsity-red high-top on a sail midsole. Tumbled leather panels, a padded ankle collar and a herringbone outsole.',
  },
  {
    id: 'WNmWtjB3d',
    slug: 'canvas-low',
    name: 'Canvas Low',
    category: 'Zapatillas',
sections: ['zapatillas'],
    colorway: 'Black / Egret',
    price: 75,
    image: '/media/canvas-low.png',
    blurb:
      'The everyday low: 12oz black canvas, egret foxing tape and a vulcanised rubber cup sole. Light enough to wear barefoot.',
  },
  {
    id: 'w8Zn6aKL_',
    slug: 'volume-runner',
    name: 'Volume Runner',
    category: 'Zapatillas',
sections: ['zapatillas'],
    colorway: 'Coral / Cream / Rose',
    price: 120,
    image: '/media/volume-runner.png',
    blurb:
      'A chunky runner in coral mesh and cream leather with a rose volume midsole. All-day cushioning with a nineties silhouette.',
  },
];

/** @param {string} text */
export function slugify(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 60);
}

/** @param {string} length */
function productId() {
  return `p_${randomBytes(5).toString('hex')}`;
}

/**
 * @param {unknown} raw
 * @param {{ products: any[], currentId?: string, imageDirs: { publicDir: string } }} context
 */
export function normalizeProduct(raw, { products, currentId, imageDirs }) {
  const input = /** @type {Record<string, any>} */ (raw ?? {});
  /** @type {Record<string, string>} */
  const fields = {};

  const name = String(input.name ?? '').trim();
  if (name.length < 2 || name.length > 80) fields.name = 'Entre 2 y 80 caracteres';

  const price = Number(input.price);
  if (!Number.isFinite(price) || price <= 0 || price > 1_000_000) fields.price = 'Precio en USD mayor a 0';

  const category = String(input.category ?? '').trim().slice(0, 40);
  const colorway = String(input.colorway ?? '').trim().slice(0, 80);
  const blurb = String(input.blurb ?? '').trim().slice(0, 800);

  const sizes = (Array.isArray(input.sizes) ? input.sizes : String(input.sizes ?? '').split(','))
    .map((size) => String(size).trim())
    .filter((size) => size.length > 0 && size.length <= 8);
  if (sizes.length === 0 || sizes.length > 24) fields.sizes = 'Entre 1 y 24 talles';

  // Hasta 4 imágenes por producto. La primera es la portada (muro, carrito,
  // checkout); las demás se ven en la ficha para mostrar detalles.
  const MAX_IMAGES = 4;
  const rawImages = Array.isArray(input.images) ? input.images : [input.image];
  /** @type {string[]} */
  const images = [];
  for (const candidate of rawImages) {
    const value = String(candidate ?? '').trim();
    if (!value) continue;
    if (!value.startsWith('/') && !/^https:\/\//.test(value)) continue;
    if (images.includes(value)) continue;
    images.push(value);
    if (images.length === MAX_IMAGES) break;
  }
  if (images.length === 0) {
    fields.image = 'Subí una imagen o usá una ruta /media/… o una URL https';
  }
  const image = images[0] ?? '';

  let width = Number(input.width) || 0;
  let height = Number(input.height) || 0;
  if (image.startsWith('/') && (!width || !height)) {
    const file = resolvePublicFile(image, imageDirs.publicDir);
    const size = file ? measureImageFile(file) : null;
    if (size) {
      width = size.width;
      height = size.height;
    }
  }
  if (width < 0 || height < 0) {
    width = 0;
    height = 0;
  }

  // Secciones: la vidriera donde aparece el producto (puede estar en varias).
  const rawSections = input.sections;
  const sections = Array.isArray(rawSections)
    ? [...new Set(rawSections.map((id) => String(id).trim()).filter((id) => SECTION_IDS.includes(id)))]
    : [];

  if (Object.keys(fields).length > 0) {
    throw new CatalogError('Revisá los datos del producto', fields);
  }

  // An existing slug wins over the name so renaming a product never breaks a
  // shared link or a bag that already references it; an explicit slug overrides.
  const baseSlug = slugify(input.slug || name) || `producto-${randomBytes(2).toString('hex')}`;
  let slug = baseSlug;
  let suffix = 2;
  while (products.some((product) => product.slug === slug && product.id !== currentId)) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  return {
    name,
    slug,
    price: Math.round(price * 100) / 100,
    category,
    colorway,
    blurb,
    image,
    images,
    width,
    height,
    sizes,
    sections,
    active: input.active !== false,
    sortOrder: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : products.length,
  };
}

/** Catálogo semilla versionado en el repo, si existe. @param {string} file @returns {any[]|null} */
function readSeed(file) {
  if (!file) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    const products = Array.isArray(parsed?.products) ? parsed.products : [];
    return products.length ? products : null;
  } catch {
    return null;
  }
}

/**
 * @param {string} file
 * @param {{ logger?: { log?: Function, warn?: Function }, publicDir?: string, seedFile?: string }} [options]
 */
export function createCatalog(file, { logger = console, publicDir = '', seedFile = '' } = {}) {
  /** @type {{ version: number, updatedAt: string, products: any[] }|null} */
  let data = null;
  /** @type {Promise<unknown>} */
  let queue = Promise.resolve();

  function load() {
    if (data) return data;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      data = {
        version: 1,
        updatedAt: parsed?.updatedAt ?? new Date().toISOString(),
        products: Array.isArray(parsed?.products) ? parsed.products : [],
      };
    } catch {
      // Primer arranque (o volumen vacío): si hay un catálogo semilla versionado
      // en el repo, se usa tal cual — conserva secciones, imágenes y órdenes.
      const seeded = readSeed(seedFile);
      if (seeded) {
        data = { version: 1, updatedAt: new Date().toISOString(), products: seeded };
        persist();
        logger.log?.(`[catalog] catálogo inicial desde ${seedFile} (${seeded.length} productos)`);
        return data;
      }

      // Respaldo: sembrar desde el código con todos los talles.
      const now = new Date().toISOString();
      data = {
        version: 1,
        updatedAt: now,
        products: SEED_PRODUCTS.map((product, index) => {
          const fsPath = publicDir ? resolvePublicFile(product.image, publicDir) : null;
          const size = fsPath ? measureImageFile(fsPath) : null;
          return {
          ...product,
          width: size?.width ?? 0,
          height: size?.height ?? 0,
          sizes: [...READY_SIZES],
          active: true,
          sortOrder: index,
          createdAt: now,
          updatedAt: now,
          };
        }),
      };
      persist();
      logger.log?.(`[catalog] catálogo sembrado con ${data.products.length} productos en ${file}`);
    }
    return data;
  }

  function persist() {
    if (!data) return;
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2));
    renameSync(tmp, file);
  }

  /** @template T @param {() => T} fn @returns {Promise<Awaited<T>>} */
  function mutate(fn) {
    const run = queue.then(() => {
      const result = fn();
      data.updatedAt = new Date().toISOString();
      persist();
      return result;
    });
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  return {
    /** Productos para el público: solo activos, en orden. */
    list() {
      return load()
        .products.filter((product) => product.active !== false)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .map((product) => structuredClone(product));
    },

    /** Productos para el panel: incluye los ocultos. */
    listAll() {
      return load()
        .products.slice()
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .map((product) => structuredClone(product));
    },

    /** @param {string} slug */
    find(slug) {
      const product = load().products.find((candidate) => candidate.slug === slug);
      return product ? structuredClone(product) : null;
    },

    /** @param {string} id */
    findById(id) {
      const product = load().products.find((candidate) => candidate.id === id);
      return product ? structuredClone(product) : null;
    },

    /**
     * @param {Record<string, unknown>} input
     * @param {{ imageDirs: { publicDir: string } }} options
     */
    create(input, { imageDirs }) {
      return mutate(() => {
        const store = load();
        const now = new Date().toISOString();
        const normalized = normalizeProduct(input, {
          products: store.products,
          imageDirs,
        });
        const product = {
          id: productId(),
          ...normalized,
          createdAt: now,
          updatedAt: now,
        };
        store.products.push(product);
        return structuredClone(product);
      });
    },

    /**
     * @param {string} id
     * @param {Record<string, unknown>} input
     * @param {{ imageDirs: { publicDir: string } }} options
     */
    update(id, input, { imageDirs }) {
      return mutate(() => {
        const store = load();
        const index = store.products.findIndex((product) => product.id === id);
        if (index === -1) throw new CatalogError('Producto no encontrado');

        const current = store.products[index];
        const normalized = normalizeProduct(
          { ...current, ...input },
          { products: store.products, currentId: id, imageDirs },
        );

        store.products[index] = {
          ...current,
          ...normalized,
          id: current.id,
          createdAt: current.createdAt ?? new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        return structuredClone(store.products[index]);
      });
    },

    /** @param {string} id */
    remove(id) {
      return mutate(() => {
        const store = load();
        const index = store.products.findIndex((product) => product.id === id);
        if (index === -1) throw new CatalogError('Producto no encontrado');
        const [removed] = store.products.splice(index, 1);
        return structuredClone(removed);
      });
    },
  };
}

/** Ruta absoluta del archivo de catálogo. @param {string} root @param {string} file */
export function catalogPath(root, file) {
  return join(root, file);
}
