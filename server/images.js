import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

/**
 * Lectura de dimensiones y guardado de imágenes subidas.
 *
 * El muro 3D necesita el ancho y alto reales para el zoom (proporción de la foto),
 * así que al subir una imagen se miden los píxeles desde la cabecera del archivo:
 * nada de dependencias ni de cargar la imagen entera en memoria.
 */

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * @param {Buffer} buffer
 * @returns {{ width: number, height: number, mime: string }|null}
 */
export function measureImage(buffer) {
  if (buffer.length < 24) return null;

  // PNG: IHDR empieza en el byte 16.
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), mime: 'image/png' };
  }

  // JPEG: recorrer segmentos hasta un SOF.
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1];
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) {
        return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5), mime: 'image/jpeg' };
      }
      const length = buffer.readUInt16BE(offset + 2);
      if (length <= 0) return null;
      offset += 2 + length;
    }
    return null;
  }

  // WebP: contenedor RIFF con chunks VP8 / VP8L / VP8X.
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buffer.toString('ascii', 12, 16);
    if (chunk === 'VP8 ') {
      return {
        width: buffer.readUInt16LE(26) & 0x3fff,
        height: buffer.readUInt16LE(28) & 0x3fff,
        mime: 'image/webp',
      };
    }
    if (chunk === 'VP8L') {
      const bits = buffer.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, mime: 'image/webp' };
    }
    if (chunk === 'VP8X') {
      return {
        width: (buffer.readUIntLE(24, 3) & 0xffffff) + 1,
        height: (buffer.readUIntLE(27, 3) & 0xffffff) + 1,
        mime: 'image/webp',
      };
    }
  }

  return null;
}

/**
 * Mide un archivo local sin leerlo entero (solo el encabezado alcanza).
 * @param {string} filePath
 */
export function measureImageFile(filePath) {
  try {
    const buffer = readFileSync(filePath);
    return measureImage(buffer);
  } catch {
    return null;
  }
}

const EXTENSIONS = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };

/**
 * Guarda una imagen subida en `public/media` y devuelve su ruta pública.
 * @param {Buffer} buffer
 * @param {{ directory: string, slug: string }} options
 */
export function saveUpload(buffer, { directory, slug }) {
  const size = measureImage(buffer);
  if (!size) {
    throw new Error('Formato de imagen no soportado: usá PNG, JPG o WebP');
  }
  const extension = EXTENSIONS[size.mime] ?? '.png';
  const safeSlug = String(slug || 'producto')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 40) || 'producto';

  const fileName = `${safeSlug}-${randomBytes(4).toString('hex')}${extension}`;
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, fileName), buffer);

  return { path: `/media/${fileName}`, width: size.width, height: size.height, mime: size.mime };
}

/** Resuelve `/media/x.png` a un archivo dentro de `public`. @param {string} publicPath @param {string} publicDir */
export function resolvePublicFile(publicPath, publicDir) {
  if (typeof publicPath !== 'string' || !publicPath.startsWith('/')) return null;
  if (!publicDir) return null;
  const clean = publicPath.split('?')[0];
  if (extname(clean) === '') return null;
  // Normalizar ambos lados: en Windows las rutas mezclan separadores y una
  // comparación directa de strings falla aunque el archivo exista.
  const base = resolve(publicDir);
  const full = resolve(base, `.${clean}`);
  if (!full.startsWith(base)) return null;
  return full;
}
