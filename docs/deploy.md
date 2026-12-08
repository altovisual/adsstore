# Deploy en Railway

Guía para llevar AndresStore a producción. El repo ya está preparado: `railway.json`
define el arranque y el chequeo de salud, y `server.mjs` escucha en `0.0.0.0` cuando
la plataforma define `PORT`.

---

## Paso 0 · Antes de empezar

- [ ] Repo en GitHub (`altovisual/adsstore`) con la rama `main`.
- [ ] Cuenta en [railway.com](https://railway.com) (sin tarjeta para el plan Free).
- [ ] Los datos de Mercado Pago a mano: `MP_ACCESS_TOKEN`, `MP_PUBLIC_KEY`, `MP_WEBHOOK_SECRET`.
- [ ] Una contraseña larga para el panel y otra para `SESSION_SECRET` (mínimo 32 caracteres).

---

## Paso 1 · Crear el proyecto (5 minutos)

1. **New Project → Deploy from GitHub repo →** `altovisual/adsstore`.
2. Railway detecta Node y ejecuta `npm install` + `npm start` (definido en `railway.json`).
3. **Settings → Networking → Generate Domain**. Anotá la URL: `algo.up.railway.app`.
4. Cuando el deploy quede en verde, verificá:

   ```
   https://algo.up.railway.app/api/health   → {"ok":true,"products":8,"mode":"demo"}
   https://algo.up.railway.app/             → la tienda
   ```

Si `/` responde pero `/api/health` da error, el proceso no arrancó: mirá **Deploy Logs**.

---

## Paso 2 · Variables de entorno

**Service → Variables → Raw Editor** y pegá:

```
PAYMENTS_MODE=demo
PORT=3000
DATA_DIR=/data
ADMIN_PASSWORD=<contraseña larga del panel>
SESSION_SECRET=<32+ caracteres aleatorios>
```

`PORT` lo inyecta Railway sola; si la definís, usá el mismo valor en **Settings → Networking**.

Con `PAYMENTS_MODE=demo` la tienda funciona completa: carrito, checkout, pedido y panel.
**No cobra nada real**, así que podés mostrarla sin riesgo.

> Para generar el secreto: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

---

## Paso 3 · Volumen persistente (los pedidos)

Los datos viven en archivos JSON. Sin volumen, cada redeploy los borra.

1. **Service → Settings → Volumes → Add Volume**.
2. Mount path: **`/data`**.
3. Asegurate de que `DATA_DIR=/data` esté en las variables (paso 2).
4. Redeploy y confirmá en los logs:

   ```
   catálogo: 8 productos · /data/catalog.json
   ```

Si el plan no permite volúmenes, la tienda funciona igual pero **los pedidos se
pierden en cada deploy**: sirve para demo, no para vender.

---

## Paso 4 · Verificación funcional

- [ ] Home carga el muro 3D con los 8 productos.
- [ ] `/zapatillas`, `/tech`, `/hoodies`, `/remeras` filtran bien.
- [ ] Abrir una ficha, elegir talle, **Agregar al carrito** → aparece el aviso.
- [ ] Carrito abre con el icono, se puede cambiar cantidad y quitar.
- [ ] Checkout completa un pedido (modo demo) y muestra la confirmación.
- [ ] `/admin` pide contraseña, muestra KPIs, pedidos y productos.
- [ ] `/api/health` responde 200.

---

## Paso 5 · Mercado Pago (cuando vayas a cobrar)

1. Pasá a **Hobby** (US$5/mes): el servicio deja de dormir y habilita dominio propio.
2. Conectá el dominio: **Settings → Networking → Custom Domain** y apuntá el DNS.
3. Cambiá las variables:

   ```
   PAYMENTS_MODE=mercadopago
   MP_ACCESS_TOKEN=<token de producción>
   MP_PUBLIC_KEY=<public key>
   MP_WEBHOOK_SECRET=<secreto del webhook>
   PAYMENTS_PUBLIC_URL=https://tudominio.com
   ```

4. En el panel de Mercado Pago → **Webhooks**, configurá la URL:

   ```
   https://tudominio.com/api/webhooks/mercadopago
   ```

   El servidor valida la firma `x-signature`; sin `MP_WEBHOOK_SECRET` rechaza las
   notificaciones con 401 (es intencional).

5. Prueba real: comprá con una cuenta de test, esperá el webhook y verificá que el
   pedido pase a **pagado** en `/admin`.

---

## Paso 6 · Respaldos

Un pedido perdido es una venta perdida. Mínimo: una copia diaria de `/data`.

```bash
# dentro del servicio (Railway → Shell)
tar czf /tmp/andresstore-$(date +%F).tar.gz -C /data .
```

Subila a Backblaze B2 / S3 con un cron externo, o guardá el `.tar.gz` en tu máquina.
Con el catálogo ya versionado en git, lo crítico de respaldar son `orders.json` y
`analytics.json`.

---

## Problemas típicos

| Síntoma | Causa | Solución |
| --- | --- | --- |
| Deploy rojo: `Cannot find module` | Falta `src/data/` en el repo | Verificar `git ls-files src/data` |
| `/api/health` 502 | El proceso no escucha en `0.0.0.0` | Ya resuelto en `server.mjs` (usa `PORT`) |
| Pedidos desaparecen | Sin volumen o `DATA_DIR` mal | Montar `/data` y setear `DATA_DIR=/data` |
| Pagos no se confirman | Webhook rechazado (401) | Revisar `MP_WEBHOOK_SECRET` y la URL pública |
| El sitio duerme | Plan Free | Pasar a Hobby para always-on |

---

## Costos

| Concepto | Free | Hobby |
| --- | --- | --- |
| Hosting | US$5 de crédito/mes, **duerme** | US$5/mes, always-on |
| Dominio propio | 0 (1 solo en el trial de 30 días) | 2 por servicio |
| Volumen | limitado | 5 GB incluidos |
| Dominio `.com` | ~US$12/año aparte | ~US$12/año aparte |
| Mercado Pago | comisión por venta | comisión por venta |
