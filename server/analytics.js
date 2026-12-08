import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Contadores diarios para medir el embudo.
 *
 * No guarda personas ni cookies: solo cuántas veces pasó cada evento cada día.
 * Con eso el panel puede mostrar conversión (pedidos / inicios de checkout) sin
 * inventar números ni sumar un servicio externo.
 */

export const TRACKED_EVENTS = /** @type {const} */ ([
  'view:home',
  'view:product',
  'checkout:start',
]);

/** @param {Date} date */
function dayKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * @param {string} file
 * @param {{ logger?: Console }} [options]
 */
export function createAnalytics(file, { logger = console } = {}) {
  /** @type {{ version: number, days: Record<string, Record<string, number>> }|null} */
  let data = null;
  let timer = 0;
  let pending = false;

  function load() {
    if (data) return data;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      data = {
        version: 1,
        days: parsed && typeof parsed.days === 'object' && parsed.days !== null ? parsed.days : {},
      };
    } catch {
      data = { version: 1, days: {} };
    }
    return data;
  }

  function persist() {
    if (!data) return;
    try {
      mkdirSync(dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(data));
      renameSync(tmp, file);
      pending = false;
    } catch (error) {
      logger.warn?.(`[analytics] no se pudo guardar: ${error instanceof Error ? error.message : error}`);
    }
  }

  function schedulePersist() {
    pending = true;
    if (timer) return;
    // Agrupa escrituras: el tráfico escribe mucho y no hace falta tocar el disco en cada hit.
    timer = setTimeout(() => {
      timer = 0;
      if (pending) persist();
    }, 3000);
    if (typeof timer === 'object' && timer && 'unref' in timer) timer.unref();
  }

  return {
    /** @param {string} event */
    record(event) {
      if (!TRACKED_EVENTS.includes(/** @type {any} */ (event))) return false;
      const store = load();
      const key = dayKey(new Date());
      const bucket = (store.days[key] ??= {});
      bucket[event] = (bucket[event] ?? 0) + 1;
      schedulePersist();
      return true;
    },

    /** @param {Date} from @param {Date} to */
    totals(from, to) {
      const store = load();
      /** @type {Record<string, number>} */
      const totals = Object.fromEntries(TRACKED_EVENTS.map((event) => [event, 0]));
      const cursor = new Date(from.getFullYear(), from.getMonth(), from.getDate());
      const end = new Date(to.getFullYear(), to.getMonth(), to.getDate());

      while (cursor <= end) {
        const bucket = store.days[dayKey(cursor)];
        if (bucket) {
          for (const [event, count] of Object.entries(bucket)) {
            totals[event] = (totals[event] ?? 0) + Number(count || 0);
          }
        }
        cursor.setDate(cursor.getDate() + 1);
      }
      return totals;
    },

    flush() {
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
      if (pending) persist();
    },

    dayKey,
  };
}
