import { createServer } from 'node:http';
import { getApp } from './server/app.js';

/**
 * Servidor local de AndresStore: front + API + pagos + panel.
 *
 *   node server.mjs                → http://127.0.0.1:5173
 *   node server.mjs --port=8080
 *
 * Los pagos arrancan apagados (`PAYMENTS_MODE=demo`) y el panel queda
 * deshabilitado hasta que definas `ADMIN_PASSWORD`.
 * Ver docs/pagos-mercadopago.md y docs/admin.md.
 */

let app;
try {
  app = getApp();
} catch (error) {
  console.error(`\n  Error de configuración: ${error instanceof Error ? error.message : error}\n`);
  process.exit(1);
}

const { config, catalog, rates, handler } = app;

const argPort = process.argv.find((arg) => arg.startsWith('--port='));
const port = Number(argPort ? argPort.split('=')[1] : config.port) || 5173;

const server = createServer(handler);

// En local escuchamos sólo en loopback; en un hosting (Railway, Render, Fly…)
// la plataforma inyecta PORT y el proceso tiene que aceptar conexiones externas.
const host = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');

server.listen(port, host, () => {
  const payments =
    config.mode === 'mercadopago' ? `mercado pago · ${config.currency}` : 'demo · sin cobro real';
  const pairs = catalog.list().length;
  const rate = rates.get();

  console.log(`\n  AndresStore — sneakers & streetwear`);
  console.log(`  http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
  console.log(`  pagos: ${payments}`);
  console.log(`  catálogo: ${pairs} productos · ${config.catalogFile}`);
  console.log(
    `  cotización: ${rate.rate} ARS/USD (${rate.source}${rate.stale ? ', sin actualizar' : ''}) · P2P ${config.p2p.enabled ? config.p2p.source : 'desactivado'}`,
  );
  console.log(
    `  panel: ${config.admin.password ? '/admin (habilitado)' : '/admin (deshabilitado: falta ADMIN_PASSWORD)'}`,
  );
  for (const warning of config.warnings) console.log(`  ! ${warning}`);
  console.log('');

  // Calienta la cotización sin bloquear el arranque.
  void rates.resolve();
});
