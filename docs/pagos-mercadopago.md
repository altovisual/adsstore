# Cobrar con Mercado Pago en Argentina

Guía de la integración que quedó implementada en este repo: **Checkout Pro
(vía Orders API)**, cobrando en **ARS**, con webhook firmado y órdenes
persistidas en el servidor.

> Documentación oficial: [Credenciales](https://www.mercadopago.com.ar/developers/es/docs/your-integrations/credentials) ·
> [Checkout Pro](https://www.mercadopago.com.ar/developers/es/docs/checkout-pro-orders/create-order) ·
> [Notificaciones](https://www.mercadopago.com.ar/developers/es/docs/checkout-pro-orders/notifications) ·
> [Tarjetas de prueba](https://www.mercadopago.com.ar/developers/es/docs/your-integrations/test/cards)

---

## 1. Qué necesitás

| Cosa | Para qué | Dónde |
| --- | --- | --- |
| Cuenta de Mercado Pago | recibir la plata | [mercadopago.com.ar](https://www.mercadopago.com.ar) |
| Aplicación | agrupa credenciales y webhooks | [Tus integraciones](https://www.mercadopago.com.ar/developers/panel/app) |
| `Public Key` | frontend (solo si usás Bricks/Checkout API) | Credenciales → Prueba |
| `Access Token` | **backend**, nunca en el navegador | Credenciales → Prueba |
| `secret` del webhook | validar que la notificación es de MP | Webhooks → Configurar notificaciones |

### Paso a paso en el panel

1. Entrá a <https://www.mercadopago.com.ar/developers/panel/app> → **Crear aplicación**.
2. Aparece una pantalla con dos caminos: **Crear con IA** (nuevo) y **Crear en el
   panel de integración**. Elegí **Crear en el panel de integración**: la opción de
   IA arma un proyecto aparte, y acá ya tenemos backend propio.
3. Nombre de la aplicación: el de la tienda (ej. `Solemate`). No es la razón social,
   es solo la etiqueta de la app en el panel.
4. En **Elegí una solución para integrar**, marcá **Checkout Pro** ("checkout listo
   que redirige a Mercado Pago").
   Las otras cinco no van para esta tienda: **Checkout API** sería rehacer el
   checkout sin redirección (ver sección 9), **Plataforma de e-commerce** es para
   WooCommerce/Shopify, y **Suscripciones / QR / Point** son otros productos.
5. Desplegá "Otros datos":
   - **Tipo de API**: elegí **API de Orders**. La opción *API de Preferences* sirve
     pero el panel la marca como *"será discontinuada pronto"*, así que no se usa
     para un proyecto nuevo. El backend de este repo crea la orden con
     `POST /v1/orders` y redirige a `checkout_url`.
   - **Nombre de la aplicación**: poné algo reconocible (`Solemate Tienda`); el
     nombre autogenerado funciona pero no lo reconocés después.
   - Tildá la autorización de datos personales (es obligatoria).
6. **Crear aplicación**. Luego, modelo de negocio **Comercio** (un solo vendedor).
   No es marketplace: eso es para plataformas que reparten pagos entre varios
   vendedores.
7. En el menú lateral: **Credenciales**. Arriba hay un selector de entorno: dejalo
   en **Prueba** mientras desarrollás.
8. Copiá **Access Token** (va al `.env`, `MP_ACCESS_TOKEN`) y **Public Key**
   (`MP_PUBLIC_KEY`). Pegalos vos en el `.env`: no hacen falta en el chat ni en
   ningún otro lado.
9. Menú lateral: **Webhooks → Configurar notificaciones**.
   - Evento: **Order (Mercado Pago)**. No es "Pagos": con la Orders API el evento
     que importa es la orden.
   - URL: `https://TU-DOMINIO/api/webhooks/mercadopago`
   - Guardá: ahí aparece el **secret** (`MP_WEBHOOK_SECRET`).
10. Cuando quieras cobrar de verdad: selector → **Producción** → *Activar ambiente de
    producción* → completá rubro y sitio → aceptá términos. Reemplazá las dos
    credenciales por las de producción.

> Si la tienda todavía no está en un dominio público, salteá el paso 9 y volvé
> cuando esté: la URL del webhook tiene que ser HTTPS y accesible desde internet.
> Mientras tanto podés probar el circuito completo con el simulador local
> (sección 4).

> **Nunca** pongas el `Access Token` en el frontend ni lo commitees. En este repo
> solo lo lee el servidor, y `GET /api/config` devuelve únicamente la `Public Key`.
> El `.env` está en `.gitignore`.

### ¿De quién tiene que ser la cuenta?

**De la tienda.** La regla no tiene excepciones: la plata entra en la cuenta
dueña del `Access Token` que esté en el `.env`. Si usás el token de tu cuenta de
desarrollador, el dinero se acredita en **tu** cuenta, no en la del cliente.

| | Dueño del ecommerce | Desarrollador |
| --- | --- | --- |
| Crea la cuenta y la aplicación | ✅ sí | ❌ |
| Es dueño del dinero y de las devoluciones | ✅ sí | ❌ nunca |
| Factura la venta (CUIT / IVA / monotributo) | ✅ sí | ❌ |
| Copia token y secret y los pone en el `.env` | puede | ✅ normalmente |
| Configura webhook y `PAYMENTS_PUBLIC_URL` | revisa | ✅ |
| Hace el handover y rota el token de producción | ✅ sí | — |

**Cómo darle acceso al desarrollador sin compartir la contraseña**, dos caminos
del panel:

1. **Colaboradores** — el dueño invita a la cuenta del dev a la aplicación; el dev
   entra con su propio usuario y ve el panel de esa app.
2. **Compartir credenciales** — en *Credenciales → Comparte las credenciales con un
   desarrollador*. El dev recibe los valores exactos (sirve si solo necesita el
   token). Se revoca eliminando la cuenta y renovando credenciales.

Los dos caminos se hacen **desde la cuenta del dueño**. El dev nunca inicia sesión
como el dueño.

**Qué se rompe si cobrás con tu cuenta:**

- **Fiscal**: la venta la factura el dueño de la tienda, pero la plata entró en
  otra cuenta. Terminás siendo intermediario: tenés que facturarle a la tienda,
  pagar impuestos sobre el total y justificar cada transferencia.
- **Operativo**: las devoluciones y los contracargos los resuelve quien controla
  la cuenta. Si es tuya, el dueño depende de vos para devolver plata.
- **Riesgo**: si Mercado Pago limita o bloquea tu cuenta por volumen o por una
  revisión, se cae la tienda del cliente con vos. Y si mañana dejás el proyecto,
  se lleva la integración entera.
- **Conciliación**: los reportes de liquidación quedan en una cuenta que no es la
  del negocio; el contador no puede cerrar.

**Cuándo sí es tu cuenta:** si la tienda es tuya (tu marca, tu CUIT), sos el
dueño y el desarrollador a la vez. Ahí no hay problema.

**Handover al entregar** (dejalo por escrito con el cliente):

- [ ] El dueño es el titular de la aplicación en *Tus integraciones*.
- [ ] El webhook y `PAYMENTS_PUBLIC_URL` apuntan al dominio del dueño.
- [ ] El dueño rota el `Access Token` de producción y lo carga en el `.env` del
      server; el dev deja de tener acceso a las credenciales de producción.
- [ ] `statement_descriptor` con el nombre comercial del dueño (es lo que ve el
      comprador en el resumen de la tarjeta; hoy dice `SOLEMATE` en
      `buildPreference`, `server/api.js`).
- [ ] Datos de contacto y quién responde por devoluciones y contracargos.

### Si el cliente no puede crear la cuenta solo

Es válido hacerlo **por él, con sus datos y con él presente** (lo normal en una
agencia). La cuenta queda a nombre del cliente porque el titular es quien figura
con DNI/CUIT. Dos reglas que no se negocian:

1. **Email y teléfono del cliente.** Son los canales de recuperación y de
   verificación. Si ponés los tuyos, quedás como dueño de facto: si un día se
   pelean, el cliente no puede recuperar su propia cuenta.
2. **La contraseña no se queda con vos.** O la tipea él en el momento, o la generás
   y la cambia al final de la sesión, con vos mirando.

**Antes de sentarte, pedile:**

- email de la tienda (mejor `ventas@` o `admin@` del dominio, no un Gmail personal,
  así sobrevive a los cambios de empleados) con la bandeja abierta,
- celular a mano (MP manda SMS o WhatsApp),
- DNI y, si va a facturar, CUIT y constancia de monotributo / IVA,
- CBU o CVU de una cuenta **a nombre del mismo titular** (si no coincide, MP puede
  retener los fondos),
- nombre comercial, rubro y dirección del negocio,
- el dominio donde va a estar la tienda (te lo piden al activar producción).

**El orden que conviene seguir en la sesión:**

1. Crear la cuenta con **su** email y verificar el teléfono.
2. Completar datos personales y validación de identidad. **El selfie y la foto del
   DNI los hace él**: es lo único que no se puede delegar, y es lo que habilita a
   cobrar.
3. *Tus integraciones* → crear la aplicación (nombre: la tienda, no tu estudio).
4. *Credenciales → Prueba* → copiar token y public key al `.env`.
5. *Webhooks → Configurar notificaciones* → URL y secret.
6. Probar con **cuentas de prueba** y las tarjetas de la sección 5.
7. Cuando el dominio esté publicado: activar producción, cargar rubro y sitio,
   aceptar términos, reemplazar credenciales.
8. Una compra real chica con tarjeta propia y **un reembolso**, para comprobar el
   circuito completo.
9. Cerrar sesión, y que él **cambie la contraseña** delante tuyo. Recién ahí se
   termina la sesión.

**Si después te necesita para mantener la integración**, que te invite con
*Colaboradores* desde su cuenta. Así entrás con tu usuario, sin conocer su
contraseña, y él puede revocarte el acceso cuando quiera.

**Lo que no hay que hacer**, aunque parezca más rápido: crear la cuenta con tu
email y "pasársela" después, dejar tu teléfono como alternativo, o cobrar con tu
cuenta y transferirle. Eso te pone como titular del dinero y de la
responsabilidad fiscal, y al cliente le deja una integración que no controla.

**Sobre la pantalla de login** que muestra DNI / e-mail / teléfono: depende para
qué la estés usando.

| Situación | Quién inicia sesión |
| --- | --- |
| Entrar al panel a crear la app y copiar credenciales | la cuenta **del dueño** (o el dev invitado como colaborador) |
| Pagar en el checkout de prueba (`checkout_url` con credenciales de prueba) | la **cuenta de prueba comprador** que creaste en *Cuentas de prueba* |
| Entrar al panel de *Cuentas de prueba* | la cuenta **del dueño**, que es la que administra sus usuarios de prueba |

Nunca uses la cuenta del dueño para pagar en el checkout: te estarías comprando a
vos mismo y ensucia las métricas de la cuenta real.

### Si el cliente es una persona física (no una empresa)

**Funciona igual.** Checkout Pro funciona con cualquier cuenta de Mercado Pago,
incluida una cuenta personal identificada solo con DNI. No hace falta CUIT, ni
razón social, ni cuenta de comercio, ni banco: la plata se acredita en el saldo de
Mercado Pago del vendedor y desde ahí él la transfiere a su CBU o la usa con la
tarjeta. Para el código y las credenciales no cambia **nada**.

Lo que sí conviene revisar con él:

- **Identidad validada.** Una cuenta nueva sin validar tiene límites bajos para
  recibir dinero. Que complete la validación (DNI + selfie) antes de abrir la
  tienda. Es lo que destraba los límites.
- **Límites y revisión.** Si de golpe entra volumen (una campaña, un pico), MP
  puede pedir documentación o retener una operación hasta revisarla. No es un error
  de la integración: es su control de riesgo. Avisarle antes de una promo fuerte.
- **Plazos de acreditación.** Dependen de la cuenta y del medio de pago; una cuenta
  nueva sin historial cobra más tarde. Está en *Costos* / *Cuánto tarda* del panel.
- **Cuotas.** Las ofrece el vendedor y tienen costo cuando son "sin interés". Con
  cuenta personal suele haber menos opciones; se ajusta desde el panel, no desde el
  código.
- **Facturación.** Es tema de él, no de la integración: si vende seguido, el
  monotributo (CUIT + factura C) le da límites más altos, menos fricción y la
  posibilidad de pasar a cuenta de negocio. Una venta ocasional no lo necesita.

**Detalle de marca:** en el checkout de Mercado Pago el comprador ve el **nombre y
el avatar del vendedor**. Con cuenta personal va a ver su nombre. Que suba un logo
y use el nombre de la tienda en la aplicación, así el pago no parece de un
particular. Cuando quiera, agregar CUIT lo convierte en cuenta de negocio sin
cambiar nada de lo que ya configuramos.

---

## 2. Cómo está armado

```
navegador                este servidor                        Mercado Pago
─────────                ─────────────                        ────────────
carrito ──POST──► /api/checkout
                      1. re-valida precios y stock (catálogo)
                      2. crea la orden local (pending)
                      3. POST /v1/orders ─────────────────────►  orden de pago
                      4. guarda el id de MP y la checkout_url
                  ◄── { initPoint: checkout_url }
redirect  ─────────────────────────────────────────────────►  checkout hospedado
                                                              (tarjeta, Rapipago…)
                  ◄── webhook firmado (type: order) ─────────  order.processed
                      5. verifica HMAC del header x-signature
                      6. GET /v1/orders/{id} ────────────────►  orden real
                      7. actualiza la orden (paid/pending/rejected)
                  ◄── redirect a /checkout/resultado?order=…
resultado ◄─GET── /api/orders/:id → estado real (polling si pending)
```

### Archivos

| Archivo | Qué hace |
| --- | --- |
| `server/config.js` | lee `.env`, valida que haya token si el modo es `mercadopago` |
| `server/mercadopago.js` | cliente REST de Orders + `buildManifest` / `verifyWebhookSignature` / mapeo de estados |
| `server/orders.js` | órdenes en JSON, escritura atómica, cola de mutaciones, precedencia de estados |
| `server/api.js` | rutas, re-precio, armado de la orden, webhook, proyección pública |
| `src/data/pricing.js` | precios compartidos: el navegador y el servidor calculan igual |
| `src/pages/result.js` | pantalla de resultado con polling |
| `scripts/dev-mock-payments.mjs` | simulador local de Mercado Pago (sin cuenta ni credenciales) |
| `scripts/test-payments.mjs` | 66 asserts del backend contra un MP falso |

### Endpoints

| Método | Ruta | Para qué |
| --- | --- | --- |
| `GET` | `/api/config` | modo, moneda, cotización, public key |
| `POST` | `/api/checkout` | re-precio + orden local + orden en MP → `initPoint` |
| `POST` | `/api/webhooks/mercadopago` | notificaciones `order.*` (valida firma, responde 200/401) |
| `GET` | `/api/orders/:id` | estado de la orden para la pantalla de resultado |

---

## 3. Configurar

```bash
cp .env.example .env
```

```ini
PAYMENTS_MODE=mercadopago
MP_ACCESS_TOKEN=APP_USR-...        # Credenciales → Prueba
MP_PUBLIC_KEY=APP_USR-...          # opcional en Checkout Pro
MP_WEBHOOK_SECRET=...              # Webhooks → Configurar notificaciones
PAYMENTS_PUBLIC_URL=https://tu-dominio.com
USD_ARS_RATE=1200
```

- `PAYMENTS_MODE=demo` (default) deja la tienda funcionando sin proveedor.
- `PAYMENTS_PUBLIC_URL` es necesaria para `back_urls` y `notification_url`.
  Mercado Pago exige **HTTPS público**; con `http://localhost` no permite
  `auto_return` (por eso el código lo omite si no es HTTPS).
- La cotización sale de **Binance P2P** (server/rates.js): mediana de los
  primeros avisos, cacheada 5 minutos y refrescada en segundo plano.
  - `P2P_SOURCE=buy` (default): lo que cuesta comprar USDT, protege el margen.
  - `sell` o `mid` si preferís el otro lado del spread.
  - Si Binance no responde, se usa la última cotización conocida y, como último
    recurso, `USD_ARS_RATE`. Un checkout nunca falla por la cotización.
  - `USD_ARS_RATE` sigue existiendo como respaldo y se ve en `/api/config`.

Arrancar:

```bash
node server.mjs
```

Si falta el token en modo `mercadopago`, el server **no arranca** y explica qué
falta. Es a propósito: mejor fallar al inicio que cobrar mal.

### Verificar que el token funciona

Con el server corriendo:

```bash
node scripts/check-mercadopago.mjs
```

Imprime modo, moneda y si hay secret de webhook, crea una **orden real** en el
entorno de prueba y muestra la `checkout_url`. Si Mercado Pago rechaza algo,
muestra su mensaje exacto (por ejemplo *`items[0] adicional 'id' no permitido`*)
en lugar de un 502 opaco. El token nunca se imprime.

---

## 4. Probarlo sin plata (simulador incluido)

```bash
node scripts/dev-mock-payments.mjs
```

Levanta la tienda en `:5173` y un Mercado Pago falso en `:4444` que:

- responde `POST /v1/orders` con un `checkout_url` local,
- muestra una pantalla de pago con **Pagar / Rechazar**,
- manda el **webhook firmado** (`type: order`) a tu servidor igual que MP,
- expone `GET /v1/orders/{id}` para que el backend lea la orden real.

Recorrido: agregá un par al bolso → /checkout → completá datos → **Pay with
Mercado Pago** → "Pagar" → volvés a la tienda con la orden **approved**.

Tests automáticos del backend (firma, precios, webhook, idempotencia, rate
limit, modo demo):

```bash
node scripts/test-payments.mjs
# PASS — 66 passed, 0 failed
```

---

## 5. Probarlo con credenciales de prueba reales

### Cuentas de prueba

En el panel: **Cuentas de prueba** → creá una cuenta *comprador*. Con ella
iniciá sesión en una ventana incógnito para pagar como si fueras el cliente.

### Tarjetas de prueba

| Marca | Número | CVV | Vence |
| --- | --- | --- | --- |
| Mastercard | `5031 7557 3453 0604` | `123` | `11/30` |
| Visa | `4509 9535 6623 3704` | `123` | `11/30` |
| Amex | `3711 803032 57522` | `1234` | `11/30` |
| Mastercard débito | `5287 3383 1025 3304` | `123` | `11/30` |

El **resultado** lo decide el nombre del titular:

| Nombre | Resultado |
| --- | --- |
| `APRO` | aprobado |
| `OTHE` | rechazado (error general) |
| `CONT` | pendiente |
| `CALL` | rechazado con validación para autorizar |
| `FUND` | rechazado por saldo insuficiente |
| `SECU` | rechazado por CVV inválido |
| `EXPI` | rechazado por vencimiento |
| `FORM` | rechazado por error de formulario |
| `LOCK` | rechazado por tarjeta deshabilitada |
| `DUPL` | rechazado por pago duplicado |

Documento del titular: `DNI 12345678`.

### Webhooks en local

Los pagos de prueba **no disparan notificaciones** (solo el botón *Simular* del
panel). Para probar el webhook de punta a punta usá el simulador, o:

```bash
# túnel a tu :5173 y usá esa URL como PAYMENTS_PUBLIC_URL y en el panel
cloudflared tunnel --url http://127.0.0.1:5173
# o
ngrok http 5173
```

Para verificar que tu receptor funciona, el panel tiene **Simular** → elegí URL
→ evento → pegá un `Data ID` → *Enviar test*.

---

## 6. Qué hace el backend (y por qué así)

**1. Re-precio del lado del servidor.**
El navegador manda `{slug, size, quantity}`. El servidor busca el producto en el
catálogo y calcula el total. Si alguien manda `price: 1`, se ignora. Está
cubierto por el test *"tampered client price is ignored"*.

**2. La orden de pago, con datos estables.**

```js
{
  type: 'online',
  processing_mode: 'manual',
  total_amount: '272160.00',                    // suma exacta de items
  external_reference: 'SM-HP28UNCKVV',          // obligatorio en AR (la doc lo marca opcional)
  payer: { email },
  items: [{ title: 'Cap-Toe Oxford — Talle 9', quantity, unit_price: '252000.00' }, …],
  config: {
    online: {
      success_url, pending_url, failure_url,    // las tres al resultado
      auto_return: 'approved'                   // solo si la URL es HTTPS
    }
  }
}
```

Dos cosas que la API rechaza y que ya están resueltas en el código (probadas contra
la cuenta real, no contra el simulador):

| Lo que probé | Respuesta de Mercado Pago |
| --- | --- |
| `items[].id` | `400 unsupported_properties` → *additionalProperties 'id' not allowed* |
| sin `external_reference` | `400 required_properties` → *missing properties: `$.external_reference`* |
| sin `X-Idempotency-Key` | `400 empty_required_header` → *Missing HTTP header* |

`external_reference` es la bisagra: el webhook la recibe y con eso encuentra la
orden, aunque el usuario cierre el navegador. El webhook **no** se configura acá
—en la Orders API se configura una vez en el panel, evento *Order (Mercado
Pago)*—, por eso no viaja `notification_url` en el pedido.

**3. Idempotencia.** Se manda `X-Idempotency-Key: <order id>`. Si el usuario
hace doble clic o el navegador reintenta, Mercado Pago no crea dos órdenes.

**4. Webhook: no se confía en el body.**

```js
const manifest = `id:${data.id};request-id:${xRequestId};ts:${ts};`;  // data.id en minúsculas
const expected = createHmac('sha256', secret).update(manifest).digest('hex');
timingSafeEqual(expected, v1);   // firma del header x-signature
```

Si la firma no cierra → **401**. Si cierra → se lee la orden real con
`GET /v1/orders/{id}` y recién ahí se cambia el estado. El body solo sirve para
saber *qué* orden mirar.

**5. Estado de la orden, no del body.** `processed` por sí solo no dice si salió
bien: el resultado está en `status_detail` (`accredited`, `cc_rejected_…`,
`refunded`) y, si falta, se compara `total_paid_amount` con `total_amount`.
Ese mapeo está en `orderStatusFromOrder` y tiene tests propios.

**6. Precedencia de estados.** Una notificación `pending` que llega después de
un `paid` no degrada la orden (`server/orders.js`, `applyPayment`). Un webhook
repetido es idempotente.

**7. El carrito se vacía cuando se paga.** La orden se crea al ir a pagar, pero
el bolso del navegador se limpia solo cuando el estado es `paid`, en
`/checkout/resultado`.

**8. Rate limit y tamaños.** 15 checkouts por minuto por IP, 600 webhooks,
cuerpos de 64 KB / 32 KB. Sin eso, cualquiera puede inflar tu cuenta con órdenes
de prueba.

---

## 7. Salir a producción

- [ ] Selector en **Producción** y ambiente activado.
- [ ] `MP_ACCESS_TOKEN` / `MP_PUBLIC_KEY` de producción en el server (no en el repo).
- [ ] `node scripts/check-mercadopago.mjs` devuelve una `checkout_url` con las credenciales de producción.
- [ ] `PAYMENTS_PUBLIC_URL` con HTTPS real.
- [ ] Webhook configurado en el panel apuntando a `https://tu-dominio/api/webhooks/mercadopago`, con el secret nuevo.
- [ ] Compra real con tarjeta propia por un monto chico, y reembolso desde el panel.
- [ ] Probar un rechazo (`OTHE`) y mirar que la orden quede `rejected` y el bolso intacto.
- [ ] Confirmar que el webhook responde 200 (panel → Webhooks → historial de entregas).
- [ ] `P2P_SOURCE` y `P2P_TTL_MS` a gusto (por defecto: lado compra, 5 minutos).
- [ ] Definir qué pasa con el stock: hoy no se descuenta inventario.
- [ ] Guardar el `Access Token` en un secret manager, no en un archivo.

---

## 8. Detalles de Argentina

**Moneda.** Mercado Pago Argentina cobra en **ARS**. La tienda muestra USD
(es el catálogo original) y convierte para el cobro. En el checkout se ve el
total en pesos y la cotización usada: `Charged in ARS · 1 USD = 1200 ARS`.
Si preferís precios nativos en pesos, cambiá `price` en
`data/catalog.json` (o desde el panel) a pesos y poné `USD_ARS_RATE=1`.

**IVA.** El cálculo de la tienda es 8 % "tax" (heredado del diseño original).
En Argentina lo normal es IVA 21 % **incluido** en el precio de lista. Si querés
eso, poné `taxRate: 0` en `shop` (`src/data/products.js`) y dejá los precios
finales; la línea "Tax" desaparece del resumen y de la orden de pago.

**Medios de pago.** Con Checkout Pro el comprador elige: tarjeta de crédito
(con cuotas), débito, dinero en cuenta y efectivo (Rapipago / Pago Fácil). Los
pagos en efectivo quedan `pending` hasta que se acreditan: por eso la pantalla
de resultado tiene polling y mensaje propio.

**Costos y plazos.** La comisión y los días de acreditación dependen de tu
cuenta y del medio de pago; están en *Costos* del panel y cambian con el tiempo,
así que no los fijo acá.

**Facturación.** Mercado Pago no emite tu factura A/B: eso lo resolvés con tu
sistema (AFIP/ARCA). El webhook te da el `payment_id` y el importe para conciliar.

---

## 9. Si querés el formulario de tarjeta dentro de tu página

Checkout Pro redirige. Si preferís que el usuario tipee la tarjeta en tu
checkout (el diseño que ya tiene la tienda), hay que usar **Checkout API /
Bricks**:

1. Cargar `https://sdk.mercadopago.com/js/v2` en el frontend con tu **Public Key**.
2. Tokenizar la tarjeta en el navegador: `mp.createCardToken({...})`.
   El número de tarjeta **nunca** toca tu servidor.
3. Mandar el `token` a tu backend y crear el pago:
   `POST /v1/payments` con `transaction_amount`, `token`, `installments`,
   `payment_method_id`, `issuer_id`, `payer`, `external_reference`,
   `notification_url`, `description`.
4. Mismos webhooks y mismos estados.

Implica más superficie de PCI y manejar 3DS (`three_d_secure_mode`). El código
de este repo ya deja el lugar: `placeOrder()` en `src/pages/checkout.js` y el
endpoint `POST /api/checkout` en `server/api.js`.

---

## 10. Cuándo algo no anda

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| `PAYMENTS_MODE=mercadopago requires MP_ACCESS_TOKEN` | falta el token | copialo en `.env` |
| `502 Mercado Pago rejected the payment order` | 401/400 de MP: token inválido, de otro entorno, o la app es *Preferences* y el código manda *Orders* | revisá entorno y **Tipo de API** de la aplicación |
| `Mercado Pago did not return a checkout_url` | la app no tiene Checkout Pro habilitado | recreá la app con la solución **Checkout Pro** |
| Webhook responde **401** | secret distinto o `data.id` no coincide | copiá el secret actual y no toques el `id` del manifest |
| Webhook responde **503** | tu server no pudo leer la orden | revisá salida a `api.mercadopago.com`; MP reintenta solo |
| La orden queda `pending` para siempre | el webhook no llega, o el evento configurado no es *Order (Mercado Pago)* | revisá el historial de entregas del panel |
| La orden queda `paid` pero el bolso sigue lleno | el usuario no volvió a `/checkout/resultado` | limpiá el bolso también en el webhook si querés |
| `auto_return` da error | `success_url` en HTTP o localhost | usá HTTPS o dejá que el código lo omita |
