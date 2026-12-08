/**
 * Cotización USD → ARS desde Binance P2P.
 *
 * P2P publica avisos de compra/venta de USDT contra ARS. Para fijar el precio de
 * un catálogo en dólares que se cobra en pesos, lo relevante es **cuántos pesos
 * cuesta comprar un dólar**, así que por defecto se usa el lado BUY (los avisos
 * de quienes venden USDT), con la mediana de los primeros N para que un aviso
 * fuera de mercado no mueva el precio.
 *
 * El endpoint es el mismo que usa la web de Binance:
 *   POST https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search
 *
 * La cotización se cachea, se refresca en segundo plano y, si Binance falla, se
 * sigue usando la última conocida (marcada como `stale`) o el valor de respaldo
 * de la configuración. Nunca se rompe un checkout por una caída de la API.
 */

const P2P_URL = 'https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search';

/** @param {number[]} values */
export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

/**
 * Extrae precios utilizables de una respuesta P2P.
 * @param {any} payload
 */
export function parseP2PPrices(payload) {
  const ads = Array.isArray(payload?.data) ? payload.data : [];
  /** @type {number[]} */
  const prices = [];
  for (const entry of ads) {
    const price = Number(entry?.adv?.price);
    // Filtro de cordura: cualquier cosa fuera de este rango no es un dólar P2P.
    if (Number.isFinite(price) && price >= 100 && price <= 100_000) prices.push(price);
  }
  return prices;
}

/**
 * @param {{
 *   fallback: number,
 *   source?: 'buy'|'sell'|'mid',
 *   ttlMs?: number,
 *   timeoutMs?: number,
 *   rows?: number,
 *   logger?: { warn: (message: string) => void, log?: (message: string) => void },
 *   fetchImpl?: typeof fetch,
 * }} options
 */
export function createRateProvider({
  fallback,
  source = 'buy',
  ttlMs = 5 * 60_000,
  timeoutMs = 4_000,
  rows = 10,
  enabled = true,
  logger = console,
  fetchImpl = fetch,
}) {
  const mode = source === 'sell' || source === 'mid' ? source : 'buy';

  /** @type {{ rate: number, source: string, fetchedAt: string|null, stale: boolean, error: string|null }} */
  let current = {
    rate: fallback,
    source: 'fallback',
    fetchedAt: null,
    stale: true,
    error: null,
  };

  /** @type {Promise<any>|null} */
  let inflight = null;

  function isFresh() {
    if (!current.fetchedAt || current.source === 'fallback') return false;
    return Date.now() - new Date(current.fetchedAt).getTime() < ttlMs;
  }  /**
   * @param {'BUY'|'SELL'} tradeType
   */
  async function requestSide(tradeType) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(P2P_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
        },
        body: JSON.stringify({
          page: 1,
          rows,
          payTypes: [],
          countries: [],
          publisherType: null,
          asset: 'USDT',
          fiat: 'ARS',
          tradeType,
          transAmount: '0',
          merchantCheck: false,
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Binance P2P responded ${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchRate() {
    const sides = mode === 'mid' ? /** @type {const} */ (['BUY', 'SELL']) : /** @type {const} */ ([mode === 'sell' ? 'SELL' : 'BUY']);
    /** @type {number[]} */
    const medians = [];

    for (const side of sides) {
      const payload = await requestSide(side);
      const prices = parseP2PPrices(payload);
      const value = median(prices);
      if (value) medians.push(value);
    }

    if (medians.length === 0) throw new Error('Binance P2P returned no usable prices');
    const rate = medians.reduce((sum, value) => sum + value, 0) / medians.length;
    if (!Number.isFinite(rate) || rate < 100 || rate > 100_000) {
      throw new Error(`Implausible P2P rate: ${rate}`);
    }
    return Math.round(rate * 100) / 100;
  }

  async function refresh() {
    if (!enabled) {
      current = { ...current, stale: true, error: 'P2P disabled' };
      return current;
    }
    if (inflight) return inflight;

    inflight = (async () => {
      try {
        const rate = await fetchRate();
        current = { rate, source: 'binance-p2p', fetchedAt: new Date().toISOString(), stale: false, error: null };
        logger.log?.(`[rates] USD/ARS ${rate} (Binance P2P ${mode})`);
        return current;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        current = { ...current, stale: true, error: message };
        logger.warn(`[rates] no se pudo actualizar la cotización (${message}); uso ${current.rate}`);
        return current;
      } finally {
        inflight = null;
      }
    })();

    return inflight;
  }

  return {
    /** Estado actual sin bloquear; dispara un refresco si venció. */
    get() {
      if (!isFresh()) void refresh();
      return { ...current, mode, ttlMs };
    },

    /** Cotización para cobrar: espera un valor fresco si es posible. */
    async resolve() {
      if (isFresh()) return { ...current, mode, ttlMs };
      return refresh();
    },

    /** Fuerza la actualización (admin / diagnóstico). */
    async forceRefresh() {
      return refresh();
    },

    ttlMs,
    mode,
  };
}
