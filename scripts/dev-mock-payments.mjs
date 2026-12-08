import { createServer } from 'node:http';
import { createHmac, randomUUID } from 'node:crypto';

/**
 * Local Mercado Pago simulator (Orders API).
 *
 * Lets you click through the whole payment loop — create order → hosted checkout →
 * signed webhook → receipt — without a Mercado Pago account, credentials or money.
 * It implements just enough of the API for this store:
 *
 *   POST /v1/orders            → returns checkout_url pointing at /pay
 *   GET  /v1/orders/{id}       → the order the store reads after the webhook
 *   GET  /pay?order=…          → a stand-in hosted checkout (Pagar / Rechazar)
 *   GET  /pay/complete?…       → posts a signed webhook, redirects back to the store
 *
 *   node scripts/dev-mock-payments.mjs        → store on :5173, mock on :4444
 */

const MP_PORT = Number(process.env.MOCK_MP_PORT ?? 4444);
const APP_PORT = Number(process.env.PORT ?? 5173);
const WEBHOOK_SECRET = 'local-mock-secret';

process.env.PAYMENTS_MODE = 'mercadopago';
process.env.MP_ACCESS_TOKEN ??= 'TEST-local-mock-token';
process.env.MP_PUBLIC_KEY ??= 'TEST-local-mock-public-key';
process.env.MP_WEBHOOK_SECRET ??= WEBHOOK_SECRET;
process.env.MP_API_BASE = `http://127.0.0.1:${MP_PORT}`;
process.env.PAYMENTS_PUBLIC_URL ??= `http://127.0.0.1:${APP_PORT}`;
process.env.PORT = String(APP_PORT);
process.env.ORDERS_FILE ??= 'data/orders-dev.json';

/** @type {Map<string, any>} */
const orders = new Map();
let sequence = 1000;

const money = (value) => Number(value ?? 0).toLocaleString('es-AR');

const html = (body) => `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mercado Pago — checkout simulado</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f5f5;
       font-family:"Inter Tight",Inter,-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#111}
  .card{background:#fff;border-radius:18px;padding:40px;width:min(440px,92vw);box-shadow:0 24px 60px rgba(0,0,0,.12)}
  .brand{font:600 11px/1 inherit;letter-spacing:.14em;text-transform:uppercase;color:#009ee3;margin-bottom:18px}
  h1{font-size:26px;letter-spacing:-.03em;margin:0 0 6px}
  p{color:#555;font-size:14px;line-height:1.6;margin:0 0 22px}
  .amount{font-size:40px;font-weight:700;letter-spacing:-.04em;margin:0 0 4px}
  ul{list-style:none;padding:0;margin:0 0 26px;border-top:1px solid #eee}
  li{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid #eee;font-size:13px}
  .row{display:grid;gap:10px}
  button{height:52px;border-radius:999px;border:0;font:600 13px/1 inherit;letter-spacing:.03em;cursor:pointer}
  .ok{background:#009ee3;color:#fff}
  .no{background:#fff;color:#111;border:1px solid #ddd}
  .note{margin-top:20px;font-size:11px;color:#888;line-height:1.5}
</style></head><body><div class="card">${body}</div></body></html>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${MP_PORT}`);

  const send = (status, payload) => {
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(payload));
  };

  if (req.method === 'POST' && url.pathname === '/v1/orders') {
    if (req.headers.authorization !== 'Bearer TEST-local-mock-token') {
      send(401, { message: 'invalid access token' });
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    const id = `ORDMOCK${String(++sequence).padStart(8, '0')}`;
    const order = {
      ...body,
      id,
      status: 'created',
      status_detail: 'created',
      currency: 'ARS',
      total_paid_amount: '0.00',
      last_updated_date: new Date().toISOString(),
      live_mode: false,
      transactions: { payments: [] },
    };
    orders.set(id, order);
    console.log(`[mock-mp] orden ${id} · ${money(body.total_amount)} ARS · ref ${body.external_reference}`);
    send(201, {
      id,
      type: order.type,
      status: 'created',
      status_detail: 'created',
      external_reference: order.external_reference,
      total_amount: order.total_amount,
      total_paid_amount: '0.00',
      currency: 'ARS',
      checkout_url: `http://127.0.0.1:${MP_PORT}/pay?order=${id}`,
      items: order.items,
      config: order.config,
    });
    return;
  }

  const orderMatch = /^\/v1\/orders\/([\w-]+)$/.exec(url.pathname);
  if (req.method === 'GET' && orderMatch) {
    const order = orders.get(orderMatch[1]);
    if (!order) {
      send(404, { message: 'order not found' });
      return;
    }
    send(200, order);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/pay') {
    const order = orders.get(url.searchParams.get('order') ?? '');
    if (!order) {
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }).end(html('<h1>Orden desconocida</h1>'));
      return;
    }
    const lines = (order.items ?? [])
      .map((item) => `<li><span>${item.title}</span><strong>$${money(item.unit_price)}</strong></li>`)
      .join('');

    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(
      html(`
        <div class="brand">Mercado Pago · simulado</div>
        <h1>Confirmá tu pago</h1>
        <p>Esta pantalla reemplaza al checkout real. Elegí un resultado para probar el flujo completo.</p>
        <p class="amount">$${money(order.total_amount)}</p>
        <ul>${lines}</ul>
        <div class="row">
          <button class="ok" onclick="location.href='/pay/complete?order=${order.id}&result=approved'">Pagar</button>
          <button class="no" onclick="location.href='/pay/complete?order=${order.id}&result=rejected'">Rechazar el pago</button>
        </div>
        <p class="note">Orden ${order.external_reference ?? ''}. Al continuar se envía un webhook firmado a la tienda y volvés al sitio.</p>
      `),
    );
    return;
  }

  if (req.method === 'GET' && url.pathname === '/pay/complete') {
    const order = orders.get(url.searchParams.get('order') ?? '');
    const approved = url.searchParams.get('result') !== 'rejected';
    if (!order) {
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }).end(html('<h1>Orden desconocida</h1>'));
      return;
    }

    const paymentId = `PAYMOCK${++sequence}`;
    order.status = 'processed';
    order.status_detail = approved ? 'accredited' : 'cc_rejected_other_reason';
    order.total_paid_amount = approved ? order.total_amount : '0.00';
    order.last_updated_date = new Date().toISOString();
    order.transactions = {
      payments: [
        {
          id: paymentId,
          status: 'processed',
          status_detail: order.status_detail,
          amount: order.total_amount,
          paid_amount: order.total_paid_amount,
          reference: { id: paymentId },
          payment_method: { id: 'visa', type: 'credit_card', installments: 1 },
        },
      ],
    };

    const ts = String(Date.now());
    const requestId = randomUUID();
    // Mercado Pago lowercases data.id inside the manifest; the id itself travels as-is.
    const manifest = `id:${order.id.toLowerCase()};request-id:${requestId};ts:${ts};`;
    const signature = createHmac('sha256', process.env.MP_WEBHOOK_SECRET ?? WEBHOOK_SECRET)
      .update(manifest)
      .digest('hex');

    try {
      const response = await fetch(
        `http://127.0.0.1:${APP_PORT}/api/webhooks/mercadopago?data.id=${order.id}&type=order`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-signature': `ts=${ts},v1=${signature}`,
            'x-request-id': requestId,
          },
          body: JSON.stringify({ action: 'order.processed', type: 'order', data: { id: order.id } }),
        },
      );
      console.log(`[mock-mp] webhook → ${response.status} (${order.id} ${order.status_detail})`);
    } catch (error) {
      console.error('[mock-mp] webhook failed', error);
    }

    const back = order.config?.online?.success_url ?? `http://127.0.0.1:${APP_PORT}/`;
    res.writeHead(302, { location: `${back}&status=${approved ? 'approved' : 'rejected'}` }).end();
    return;
  }

  send(404, { message: 'not found' });
});

server.listen(MP_PORT, '127.0.0.1', async () => {
  console.log(`\n  Mock Mercado Pago (Orders API) en http://127.0.0.1:${MP_PORT}`);
  console.log('  Levantando la tienda…\n');
  await import('../server.mjs');
});
