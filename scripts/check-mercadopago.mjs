/**
 * Smoke test against the configured Mercado Pago account.
 *
 * Talks to the running store (the one that reads `.env`), creates a real payment
 * order and prints the checkout URL. Use it after pasting credentials, and again
 * after switching to production — it answers "does this token actually work?"
 * without going through the UI.
 *
 *   node server.mjs            # in another terminal
 *   node scripts/check-mercadopago.mjs
 *
 * The access token is never printed: it only travels inside the server process.
 */

const base = process.env.CHECK_BASE_URL ?? 'http://127.0.0.1:5173';
const slug = process.argv[2] ?? 'cap-toe-oxford';
const size = process.argv[3] ?? '9';

/** @param {string} path @param {{ method?: string, body?: unknown }} [options] */
async function call(path, { method = 'GET', body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => null);
  return { status: response.status, body: payload };
}

const config = await call('/api/config');
console.log('\n— configuración —');
console.log(`  servidor   ${base}`);
console.log(`  modo       ${config.body?.mode ?? '(sin respuesta)'}`);
console.log(`  moneda     ${config.body?.currency} · 1 USD = ${config.body?.usdArsRate} ARS`);
console.log(`  public key ${config.body?.publicKey ? 'presente' : 'ausente'}`);
console.log(`  webhook    ${config.body?.webhookSignature ? 'secret cargado' : 'sin secret (no valida notificaciones)'}`);

if (config.status !== 200) {
  console.log(`\n  El servidor no responde en ${base}. Arrancalo con: node server.mjs\n`);
  process.exit(1);
}

if (config.body.mode !== 'mercadopago') {
  console.log('\n  Está en modo demo: no hay credenciales cargadas en `.env`.\n');
  process.exit(1);
}

console.log('\n— creando una orden de prueba —');
const checkout = await call('/api/checkout', {
  method: 'POST',
  body: {
    items: [{ slug, size, quantity: 1 }],
    customer: {
      email: 'test@example.com',
      firstName: 'Prueba',
      lastName: 'Solemate',
      address1: 'Av. Corrientes 1234',
      address2: '',
      city: 'CABA',
      postalCode: '1043',
      country: 'Argentina',
    },
  },
});

if (checkout.status !== 201) {
  console.log(`  respuesta ${checkout.status}: ${checkout.body?.message ?? 'sin detalle'}`);
  if (checkout.body?.mpMessage) console.log(`  mercadopago: ${checkout.body.mpMessage}`);
  console.log('\n  La orden no se pudo crear. Revisá el token, el entorno y el "Tipo de API" de la app.\n');
  process.exit(1);
}

const order = checkout.body.order;
console.log(`  orden local ${order.id}`);
console.log(`  orden MP    ${checkout.body.mpOrderId ?? '(sin id)'}`);
console.log(`  total       $ ${Number(order.totalArs).toLocaleString('es-AR')} ARS (US$ ${order.totalUsd})`);
console.log(`  items       ${order.items.map((item) => `${item.quantity}× ${item.name} talle ${item.size}`).join(', ')}`);
console.log('\n  checkout:');
console.log(`  ${checkout.body.initPoint}`);
console.log('\n  Abrí esa URL (o iniciá sesión con la cuenta de prueba comprador) para pagar.\n');
