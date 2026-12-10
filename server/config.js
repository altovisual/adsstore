import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Configuración: todo sale del entorno (o de un `.env` local).
 *
 * El access token de Mercado Pago y la contraseña del panel nunca se exponen por
 * API: `GET /api/config` devuelve solo la public key, el modo y la cotización.
 */

const DEFAULTS = {
  PAYMENTS_MODE: 'demo',
  PORT: '5173',
  PAYMENTS_PUBLIC_URL: '',
  USD_ARS_RATE: '1200',
  MP_API_BASE: 'https://api.mercadopago.com',
  ORDERS_FILE: 'data/orders.json',
  CATALOG_FILE: 'data/catalog.json',
  P2P_ENABLED: 'true',
  P2P_SOURCE: 'buy',
  P2P_TTL_MS: '300000',
};

/** @param {string} text */
export function parseEnvFile(text) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/** @param {string} [file] */
export function readEnvFile(file = resolve('.env')) {
  try {
    return parseEnvFile(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

/**
 * @param {Record<string, string|undefined>} [env]
 * @param {{ envFile?: string }} [options]
 */
export function loadConfig(env = process.env, { envFile = '.env' } = {}) {
  const fromFile = readEnvFile(resolve(envFile));
  const value = (name) => env[name] ?? fromFile[name] ?? DEFAULTS[name] ?? '';

  const rawMode = String(value('PAYMENTS_MODE')).toLowerCase();
  const mode = rawMode === 'mercadopago' ? 'mercadopago' : 'demo';

  /** @type {string[]} */
  const warnings = [];

  const accessToken = String(value('MP_ACCESS_TOKEN') || '').trim();
  const publicKey = String(value('MP_PUBLIC_KEY') || '').trim();
  const webhookSecret = String(value('MP_WEBHOOK_SECRET') || '').trim();
  const publicUrl = String(value('PAYMENTS_PUBLIC_URL') || '').trim().replace(/\/+$/, '');

  const rate = Number(value('USD_ARS_RATE'));
  const usdArsRate = Number.isFinite(rate) && rate > 0 ? rate : Number(DEFAULTS.USD_ARS_RATE);

  // DATA_DIR permite mover los archivos de datos a un disco escribible
  // (por ejemplo /tmp en Vercel). Sin ORDERS_FILE/CATALOG_FILE explícitos,
  // los archivos cuelgan de ahí.
  // En Vercel el proyecto es de solo lectura: /tmp es lo único escribible.
  const dataDir =
    String(value('DATA_DIR') || (process.env.VERCEL ? '/tmp/andresstore' : 'data')).trim() || 'data';
  const ordersFile = String(value('ORDERS_FILE') || '').trim() || join(dataDir, 'orders.json');
  const catalogFile = String(value('CATALOG_FILE') || '').trim() || join(dataDir, 'catalog.json');

  const adminPassword = String(value('ADMIN_PASSWORD') || '').trim();
  const sessionSecret = String(value('SESSION_SECRET') || '').trim();

  if (mode === 'mercadopago') {
    if (!accessToken) {
      throw new Error(
        'PAYMENTS_MODE=mercadopago necesita MP_ACCESS_TOKEN. ' +
          'Creá una aplicación en https://www.mercadopago.com.ar/developers/panel/app, ' +
          'abrí Credenciales > Prueba y pegá el Access Token en .env',
      );
    }
    if (!webhookSecret) {
      warnings.push(
        'Falta MP_WEBHOOK_SECRET: las notificaciones de pago se van a rechazar (HTTP 401). ' +
          'Copiá el secreto desde Webhooks > Configurar notificaciones en el panel de Mercado Pago.',
      );
    }
    if (!publicUrl) {
      warnings.push(
        'Falta PAYMENTS_PUBLIC_URL: el servidor la va a deducir del Host del request. ' +
          'Mercado Pago necesita una URL pública HTTPS para las notificaciones y para auto_return.',
      );
    }
  }

  if (!adminPassword) {
    warnings.push('Falta ADMIN_PASSWORD: el panel de administración está deshabilitado.');
  } else if (adminPassword.length < 8) {
    warnings.push('ADMIN_PASSWORD debería tener al menos 8 caracteres.');
  }

  const p2pTtl = Number(value('P2P_TTL_MS'));

  return {
    mode,
    port: Number(value('PORT')) || 5173,
    publicUrl,
    usdArsRate,
    currency: 'ARS',
    ordersFile: resolve(ordersFile),
    catalogFile: resolve(catalogFile),
    dataDir: resolve(dataDir),
    publicDir: resolve('public'),
    // Las subidas del panel van al disco de datos (volumen), no a public/: si no,
    // un redeploy borra las fotos y el catálogo queda apuntando a archivos que ya
    // no existen. Las imágenes originales del repo siguen viviendo en public/media.
    mediaDir: resolve(String(value('MEDIA_DIR') || '').trim() || join(dataDir, 'media')),
    seedMediaDir: resolve('public/media'),
    admin: {
      password: adminPassword,
      secret: sessionSecret,
    },
    p2p: {
      enabled: String(value('P2P_ENABLED')).toLowerCase() !== 'false',
      source: String(value('P2P_SOURCE')).toLowerCase(),
      ttlMs: Number.isFinite(p2pTtl) && p2pTtl >= 30_000 ? p2pTtl : Number(DEFAULTS.P2P_TTL_MS),
    },
    mercadopago: {
      accessToken,
      publicKey,
      webhookSecret,
      apiBase: String(value('MP_API_BASE')).replace(/\/+$/, ''),
    },
    warnings,
  };
}
