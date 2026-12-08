# Panel de administración

Todo lo que se puede hacer sin tocar código: ver las ventas, gestionar pedidos y
envíos, mirar quiénes son los clientes y editar el catálogo.

> Se habilita con `ADMIN_PASSWORD` en el `.env`. Sin esa variable la ruta
> `/admin` responde 404: no hay panel abierto por defecto.

---

## 1. Entrar

```bash
# en .env
ADMIN_PASSWORD=una-clave-larga-y-propia
```

```bash
node server.mjs
# → panel: /admin (habilitado)
```

Abrí `http://127.0.0.1:5173/admin` y poné la contraseña. La sesión es una cookie
firmada que dura 12 horas; "Salir" la borra.

**En producción, HTTPS es obligatorio**: la cookie es `HttpOnly` y `SameSite=Strict`
(y `Secure` cuando el sitio es https), pero sin TLS la contraseña viajaría en claro.

El panel tiene cuatro pestañas: **Resumen**, **Pedidos**, **Clientes**, **Productos**.

---

## 2. Resumen

Lo primero que ves al entrar. Se puede mirar por **7, 30 o 90 días**.

| Indicador | Qué cuenta |
| --- | --- |
| **Ventas** | suma de los pedidos **pagados** del período, en pesos |
| **Pedidos** | todos los pedidos del período, con pendientes y rechazados |
| **Ticket promedio** | ventas ÷ pedidos pagados |
| **Conversión** | pedidos ÷ checkouts iniciados |
| **A despachar** | pedidos pagados sin marcar como enviados (se resalta en naranja) |

Debajo:

- **Ventas por día**: barras de los pedidos pagados, un punto por día. Pasá el mouse
  por una barra y te dice la fecha, el monto y cuántos pedidos.
- **Más vendidos**: ranking por facturación, con unidades.
- **Medios de pago**: cuánto pesa tarjeta de crédito, efectivo, dinero en cuenta.
- **Últimos pedidos**: los seis más recientes; clic para abrir el detalle.

### Cómo se mide la conversión

El servidor cuenta tres eventos anónimos por día (`server/analytics.js`):

| Evento | Cuándo se dispara |
| --- | --- |
| `view:home` | alguien abre el muro |
| `view:product` | alguien abre la ficha de un producto |
| `checkout:start` | alguien llega al checkout |

No hay cookies, ni IPs, ni identificadores: es un contador por día
(`data/analytics.json`). La conversión del panel es **pedidos ÷ checkouts
iniciados**, no "ventas ÷ visitas", porque es el número que sirve para decidir:
mide qué pasa entre que alguien decide comprar y paga.

Si todavía no hay tráfico, la tarjeta muestra **—** en vez de un número inventado.

---

## 3. Pedidos

Tabla con todos los pedidos, del más nuevo al más viejo. Filtros rápidos:
**Todos · Pagados · A despachar · Pendientes · Rechazados**, más un buscador por
número de orden o email.

Cada fila muestra fecha, orden y cliente, medio de pago, estado del envío, total y
estado del pago. Al hacer clic se abre el detalle:

- **Productos**: imagen, talle, cantidad y precio.
- **Cliente**: nombre, email y dirección completa (calle, ciudad, código postal, país).
- **Pago**: medio, cuotas, número de orden de Mercado Pago y detalle del estado.
- **Envío**: estado + número de seguimiento.

### Estados de envío

| Estado | Para qué |
| --- | --- |
| A despachar | pagado, todavía sin preparar (default) |
| Empaquetado | preparado, esperando retiro del correo |
| Despachado | en camino — acá cargás el **número de seguimiento** |
| Entregado | cerrado |
| Cancelado | se cayó la venta |

El cambio se guarda en la orden y es lo que alimenta la tarjeta **A despachar** del
resumen: si la lista está en cero, no quedan pagos sin enviar.

---

## 4. Clientes

Agrupados por email, con todo el historial (no sólo el período elegido):

- nombre y email,
- ciudad y país,
- pedidos pagados sobre el total,
- **gastado** acumulado en pesos,
- fecha de la última compra.

Ordenados por facturación, así que arriba quedan los mejores clientes. Sale de las
órdenes reales: si alguien compró dos veces, es una sola fila con dos compras.

---

## 5. Productos

| Acción | Cómo |
| --- | --- |
| Crear | **Nuevo producto** → completar → **Crear producto** |
| Editar | **Editar** en la fila → cambiar lo que haga falta → **Guardar cambios** |
| Ocultar / mostrar | En el editor, destildar **Visible en el muro** |
| Eliminar | **Eliminar** → **¿Confirmar?** (dos pasos, se desarma a los 4 s) |
| Cambiar la cotización | Botón **↻** en la barra superior |

Un producto **oculto** desaparece del muro, de `/api/products` y de `/p/<slug>`,
pero sigue existiendo y se puede volver a mostrar. Las órdenes viejas conservan su
nombre y precio (están guardados en la orden, no se recalculan).

### Campos

| Campo | Notas |
| --- | --- |
| Nombre | 2–80 caracteres. Define el `slug` la primera vez. |
| Categoría | Texto libre; se muestra arriba del producto (`03 / 07 — Dress Shoes`). |
| Colorway | Se ve bajo el nombre en el zoom. |
| Precio (USD) | El catálogo está en dólares. Debajo del campo ves el equivalente en pesos a la cotización actual. |
| Talles | Separados por coma (`7, 7.5, 8`). Es la lista que ofrece el zoom. |
| Descripción | Hasta 800 caracteres. Se usa en el `meta description` de la ficha. |
| Imagen | Ver abajo. |
| Visible | Si se destilda, el producto no aparece en la tienda. |

### Imagen

1. **Subir un archivo** (PNG, JPG o WebP, hasta 8 MB). El servidor lo guarda en
   `public/media/` con un nombre único y **mide los píxeles** desde la cabecera del
   archivo, porque el zoom del muro necesita la proporción real.
2. **Pegar una ruta o URL** (`/media/foto.png` o `https://…`).

La subida es el cuerpo crudo del request, sin multipart: no hay dependencias ni
procesamiento de formularios del lado del servidor.

**Prendas.** El muro está pensado para zapatillas (imagen apaisada). Si el producto
es casi cuadrado o vertical —una campera, un pantalón— se agranda solo desde la
repisa (`transform: scale(1.7)` en `.sm-cell-media.is-tall` de `src/styles.css`) para
tener el peso visual de un par. Si te parece muy grande o muy chico, ese número es
el único que hay que tocar. El corte de la imagen tiene que venir con fondo
transparente: la foto se apoya sobre el fondo oscuro del muro.

### Medidas de las imágenes

La ficha del producto amplía la foto hasta 980 px de ancho, así que apuntá a esa
medida: más grande se desperdicia, más chico se ve blando en pantallas retina.

| Tipo | Tamaño ideal | Aspecto | Mínimo |
| --- | --- | --- | --- |
| Zapatillas | 1800 × 900 | 2:1 (entre 1.6 y 2.6) | 1200 × 670 |
| Prendas | 1600 × 1600 | ≤ 1.4 (cuadrado o vertical) | 1200 × 1200 |
| Accesorios | 1600 × 1200 | 1.33 | 1200 × 900 |

Reglas que hacen la diferencia:

- **PNG o WebP con transparencia**, sin fondo blanco ni recuadro.
- El producto ocupa **~90 % del ancho** (dejá 5–8 % de aire en los bordes, ni más
  ni menos: mucho margen hace que se vea chico).
- **Sin sombras ni reflejos pintados**: el muro agrega su propia sombra.
- Peso: apuntá a **150–350 KB** por imagen (el límite de subida es 8 MB, pero de
  nada sirve una foto de 4 MB).
- Encuadre centrado y el mismo ángulo para todos: es lo que hace que el muro se
  lea como una colección y no como un collage.



---

## 6. Cómo está hecho

```
src/pages/admin.js      UI: pestañas, tablas, cajones de detalle y edición
server/admin.js         rutas /api/admin/* (sesión, métricas, pedidos, catálogo)
server/stats.js         KPIs, serie diaria, top productos, clientes
server/analytics.js     contadores anónimos por día
server/auth.js          cookie firmada, comparación en tiempo constante, CSRF
server/catalog.js       store del catálogo (JSON, validación, slugs únicos)
server/orders.js        store de órdenes (escrituras atómicas)
server/images.js        medición y guardado de imágenes
data/catalog.json       el catálogo (se siembra con los 7 pares originales)
data/orders.json        las órdenes
data/analytics.json     contadores de tráfico (sin datos personales)
```

### Endpoints

| Método | Ruta | Qué hace |
| --- | --- | --- |
| `GET` | `/api/products` | catálogo público (sólo visibles) |
| `GET` | `/api/rates` | cotización actual |
| `POST` | `/api/track` | cuenta un evento del embudo (anónimo) |
| `POST` | `/api/admin/login` | inicia sesión (máx. 8 intentos / 5 min por IP) |
| `POST` | `/api/admin/logout` | cierra sesión |
| `GET` | `/api/admin/session` | estado de la sesión + cotización |
| `GET` | `/api/admin/overview?days=N` | KPIs, serie diaria, top productos, medios de pago |
| `GET` | `/api/admin/orders?status=&q=` | pedidos (filtrables) |
| `PATCH` | `/api/admin/orders/:id` | estado de envío + seguimiento |
| `GET` | `/api/admin/customers` | clientes agregados |
| `GET` | `/api/admin/products` | catálogo completo (incluye ocultos) |
| `POST` | `/api/admin/products` | crea |
| `PATCH` | `/api/admin/products/:id` | edita |
| `DELETE` | `/api/admin/products/:id` | elimina |
| `POST` | `/api/admin/upload` | sube una imagen (cuerpo binario) |
| `POST` | `/api/admin/rates/refresh` | fuerza la actualización de la cotización |

### Seguridad

- **Panel apagado sin contraseña.** No hay endpoint que se pueda usar sin sesión.
- **Contraseña en tiempo constante** (`timingSafeEqual`) y con rate limit por IP.
- **Cookie firmada** con `SESSION_SECRET`; si no está, se deriva de la contraseña,
  así que rotarla cierra todas las sesiones.
- **CSRF**: `SameSite=Strict` y, si el navegador manda `Sec-Fetch-Site`, se rechaza
  todo lo que no sea del mismo origen.
- **Subidas validadas** por firma del archivo, no por el `Content-Type`.
- **`/data` no se sirve** por HTTP: las órdenes tienen datos de clientes.
- La contraseña **no** se devuelve nunca por API.

---

## 7. Operación

**Backup.** Todo son tres archivos:

```bash
cp data/catalog.json data/catalog.$(date +%F).json
cp data/orders.json  data/orders.$(date +%F).json
```

**Datos de demostración.** Para ver el panel con contenido antes de tener ventas:

```bash
node scripts/seed-demo-orders.mjs --reset   # crea pedidos y tráfico falsos
node scripts/seed-demo-orders.mjs --reset   # vuelve a ejecutarlo = datos limpios
```

**Son pedidos falsos con nombres inventados: borralos antes de abrir la tienda al
público.** Un `--reset` sobre un `orders.json` vacío deja el panel listo para la
primera venta real.

**Cambiar la contraseña.** Editá `ADMIN_PASSWORD` y reiniciá el server: las
sesiones viejas quedan inválidas.

**Restaurar el catálogo original.** Borrá `data/catalog.json` y reiniciá: se vuelve
a sembrar con los siete pares.

---

## 8. Qué NO hace (todavía)

- **No hay stock**: no se descuenta inventario al vender ni bloquea un talle agotado.
- **No hay devoluciones** desde el panel: se marca el envío como cancelado y, si hace
  falta, se reintegra desde el panel de Mercado Pago.
- **No hay carga masiva** (CSV) ni duplicar producto.
- **No hay orden manual**: los productos se muestran en el orden en que se crearon
  (el campo `sortOrder` existe en el JSON, la UI todavía no lo expone).
- **No hay historial de cambios** ni papelera: eliminar es definitivo.
- **La conversión no distingue tráfico**: si mandás publicidad, el panel no sabe de
  dónde vino cada visita (haría falta un parámetro de campaña).
