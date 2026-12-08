import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Sesión de administración, sin base de datos.
 *
 * El login compara la contraseña en tiempo constante y emite una cookie firmada
 * (HMAC-SHA256) con vencimiento. Si no hay `ADMIN_PASSWORD`, el panel queda
 * apagado: mejor un 404 que un panel abierto.
 */

const COOKIE_NAME = 'solemate_admin';

/** @param {string} header */
export function parseCookies(header) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const part of String(header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name) out[name] = decodeURIComponent(value);
  }
  return out;
}

/**
 * Comparación en tiempo constante entre dos strings.
 * @param {string} a @param {string} b
 */
export function safeEqual(a, b) {
  const left = Buffer.from(String(a), 'utf8');
  const right = Buffer.from(String(b), 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * @param {{ password?: string, secret?: string, ttlMs?: number }} options
 */
export function createAdminAuth({ password = '', secret = '', ttlMs = 12 * 60 * 60_000 }) {
  const enabled = password.length >= 6;
  // Sin secret explícito, la clave se deriva de la contraseña: rotarla invalida
  // todas las sesiones, que es el comportamiento deseable.
  const key = secret || createHash('sha256').update(`solemate-admin|${password}`).digest('hex');

  /** @param {string} payload */
  function sign(payload) {
    return createHmac('sha256', key).update(payload).digest('base64url');
  }

  function issue() {
    const expiresAt = Date.now() + ttlMs;
    return `${expiresAt}.${sign(String(expiresAt))}`;
  }

  /** @param {string} token */
  function verify(token) {
    const [expiresAt, signature] = String(token ?? '').split('.');
    if (!expiresAt || !signature) return false;
    if (!/^\d+$/.test(expiresAt) || Number(expiresAt) < Date.now()) return false;
    return safeEqual(sign(expiresAt), signature);
  }

  return {
    enabled,
    ttlMs,

    /** @param {import('node:http').IncomingMessage} req */
    authenticated(req) {
      if (!enabled) return false;
      const cookie = parseCookies(req.headers.cookie)[COOKIE_NAME];
      return verify(cookie);
    },

    /**
     * @param {string} candidate
     * @returns {boolean}
     */
    checkPassword(candidate) {
      if (!enabled) return false;
      return safeEqual(candidate ?? '', password);
    },

    /**
     * @param {import('node:http').ServerResponse} res
     * @param {{ secure?: boolean }} [options]
     */
    startSession(res, { secure = false } = {}) {
      const cookie = [
        `${COOKIE_NAME}=${encodeURIComponent(issue())}`,
        'HttpOnly',
        'SameSite=Strict',
        'Path=/',
        `Max-Age=${Math.floor(ttlMs / 1000)}`,
        ...(secure ? ['Secure'] : []),
      ].join('; ');
      res.setHeader('set-cookie', cookie);
    },

    /** @param {import('node:http').ServerResponse} res */
    endSession(res) {
      res.setHeader('set-cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    },
  };
}

/**
 * Guarda CSRF barata para métodos que mutan: si el navegador manda
 * `Sec-Fetch-Site`, tiene que ser del mismo origen. curl no manda el header y
 * sigue funcionando (queda protegido por la cookie SameSite=Strict).
 * @param {import('node:http').IncomingMessage} req
 */
export function sameSiteRequest(req) {
  const site = req.headers['sec-fetch-site'];
  if (typeof site !== 'string' || site === '') return true;
  return site === 'same-origin' || site === 'none';
}
