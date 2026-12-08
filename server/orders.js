import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

/**
 * Order store.
 *
 * A single JSON file, written atomically (temp file + rename) and serialized
 * through a promise queue so two concurrent webhooks can never interleave a
 * read-modify-write. Good enough for one shop on one box; swap for Postgres when
 * the volume or the team grows.
 */

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** @param {number} [length] */
function randomToken(length = 10) {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export const ORDER_STATUS = /** @type {const} */ ({
  pending: 'pending',
  paid: 'paid',
  rejected: 'rejected',
  refunded: 'refunded',
  failed: 'failed',
});

/** Rank used to avoid regressions (a late `pending` must not undo a `paid`). */
const STATUS_RANK = { pending: 1, rejected: 2, failed: 3, paid: 4, refunded: 5 };

/**
 * @param {string} file absolute path
 * @param {{ maxOrders?: number }} [options]
 */
export function createOrderStore(file, { maxOrders = 5000 } = {}) {
  /** @type {{ version: number, orders: any[] }|null} */
  let data = null;
  /** @type {Promise<unknown>} */
  let queue = Promise.resolve();

  function load() {
    if (data) return data;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      data = { version: 1, orders: Array.isArray(parsed?.orders) ? parsed.orders : [] };
    } catch {
      data = { version: 1, orders: [] };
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

  /**
   * Run a mutation without interleaving.
   * @template T
   * @param {() => T} fn
   * @returns {Promise<Awaited<T>>}
   */
  function mutate(fn) {
    const run = queue.then(() => {
      const result = fn();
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
    /**
     * @param {Record<string, any>} order
     * @returns {Promise<any>}
     */
    create(order) {
      return mutate(() => {
        const store = load();
        const now = new Date().toISOString();
        const record = {
          id: order.id ?? `SM-${randomToken(10)}`,
          status: ORDER_STATUS.pending,
          createdAt: now,
          updatedAt: now,
          ...order,
        };
        store.orders.push(record);
        if (store.orders.length > maxOrders) store.orders.splice(0, store.orders.length - maxOrders);
        return structuredClone(record);
      });
    },

    /** @param {string} id */
    get(id) {
      const record = load().orders.find((order) => order.id === id);
      return record ? structuredClone(record) : null;
    },

    /**
     * @param {string} id
     * @param {(order: any) => any} patch
     * @returns {Promise<any|null>}
     */
    update(id, patch) {
      return mutate(() => {
        const store = load();
        const index = store.orders.findIndex((order) => order.id === id);
        if (index === -1) return null;
        const current = store.orders[index];
        const next = { ...current, ...patch(current), updatedAt: new Date().toISOString() };
        store.orders[index] = next;
        return structuredClone(next);
      });
    },

    /**
     * Apply a payment status with precedence rules (idempotent, order-agnostic).
     * @param {string} id
     * @param {{ status: string, payment: Record<string, any> }} update
     */
    applyPayment(id, update) {
      return mutate(() => {
        const store = load();
        const index = store.orders.findIndex((order) => order.id === id);
        if (index === -1) return null;
        const current = store.orders[index];
        const currentRank = STATUS_RANK[current.status] ?? 0;
        const nextRank = STATUS_RANK[update.status] ?? 0;
        const payment = { ...(current.payment ?? {}), ...update.payment };

        if (nextRank < currentRank) {
          // Older information than what we already have: keep the status, merge facts.
          store.orders[index] = { ...current, payment, updatedAt: new Date().toISOString() };
          return structuredClone(store.orders[index]);
        }

        store.orders[index] = {
          ...current,
          status: update.status,
          payment,
          updatedAt: new Date().toISOString(),
        };
        return structuredClone(store.orders[index]);
      });
    },

    /** @param {string|number} paymentId */
    findByPayment(paymentId) {
      const id = String(paymentId);
      const record = load().orders.find((order) => String(order.payment?.paymentId ?? '') === id);
      return record ? structuredClone(record) : null;
    },

    /** @param {string} mpOrderId */
    findByMpOrder(mpOrderId) {
      const id = String(mpOrderId);
      const record = load().orders.find((order) => String(order.payment?.mpOrderId ?? '') === id);
      return record ? structuredClone(record) : null;
    },

    /** Newest first. */
    all() {
      return load()
        .orders.slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map((order) => structuredClone(order));
    },
  };
}
