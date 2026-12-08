# AndresStore — 3D sneaker store

A pixel-faithful, dependency-free reconstruction of the Framer reference store
<https://communicative-sheets-094090.framer.app/>, rebuilt as a working storefront:
3D orbit wall → product zoom → size picker → bag → checkout → receipt.

Everything is plain ES modules, CSS and Web Audio. There is no build step, no
framework, no runtime dependency and no tracking.

| Reference (Framer) | Clone | Pixel diff |
| --- | --- | --- |
| ![reference](screens/reference-wall.png) | ![clone](screens/clone-wall.png) | ![diff](screens/diff-wall.png) |

The diff is 0.43% of pixels (mean channel delta 1.27) and what remains is only
Framer's own "Made in Framer" badge and the editor pencil, which are not part of
the design and are intentionally not cloned.

## Run it

```bash
node server.mjs          # http://127.0.0.1:5173
```

Node 18+ and nothing else. `npm run dev` is the same command.

## What was cloned

The wall is a ring of cards in 3D space; one scalar (`x`) drives the camera.
The reconstruction reproduces the reference's own layout and motion model, not
an approximation of it:

- **Ring geometry.** `translate3d(x, 0, z) rotateY(θ)` per column, with
  `θ = clamp(-ratio * 16, ±40)`, `z = -(ratio^1.6) * colW * 0.55` and an edge
  fade past `|ratio| 0.92`, where `ratio = offset / (width / 2)`. Positions wrap
  with the track width so the wall loops seamlessly.
- **Motion.** A critically damped spring (`k = 120`, `c = 2√120`, two half-steps
  per frame) plus a slow auto-orbit that resumes four seconds after the last
  interaction.
- **Layout.** Four visible columns × two rows on desktop, two × two under 760px,
  with the reference's exact header/footer reservation and cell aspect
  (`min((h - header - footer) / rows, colW * 0.78)`).
- **Interaction.** Drag with momentum and snap, wheel with a 160ms settle timer,
  arrow keys, `Escape`, hover glow on the shelf bar, tap-to-open.
- **Product zoom.** The card's photo is measured where it sits, then FLIPs to its
  detail slot while the wall blurs back (`blur(14px) brightness(.35)`),
  `translateY(-50%)` side panel, `01 / 07 — Category` counter, ← → Close.
- **Chrome.** Wordmark, `FX on` toggle, `Bag (n)`, "Drag or scroll to explore",
  "Pause orbit", the progress rule and `07 pairs`.
- **Interface sound.** The reference synthesises its FX with the Web Audio API;
  the same tones and gain envelope are reproduced (880Hz hover blip, 330→660Hz
  open, 520Hz click, 523.25/659.25/783.99Hz triad on add).
- **Cursor.** A 10px difference-blend dot that eases toward the pointer on fine
  pointers, dots scaling 1.8× over a card.

## What was added (storefront)

The reference is a gallery with a local-storage bag and an external checkout
link (`https://alimusa.co`). This build keeps the gallery byte-for-byte and wires
a real storefront behind it:

- **Cart** — `localStorage['solemate-bag']` (the reference's own key and item
  shape, so a bag saved on the Framer site still loads), quantities capped at
  9 per line, live subtotal, cross-tab sync.
- **Checkout** — a single on-brand page: contact, shipping address, payment.
  Field-level validation, Luhn + expiry checks, `4-4-4-4` card formatting,
  inline errors, focus to the first invalid field. Shipping is free over $150,
  tax 8%, totals shown in a sticky white summary.
- **Orders** — an order is written to `localStorage['solemate-orders']` and the
  cart is cleared; the receipt page reloads from that record, so refresh and
  back/forward keep working.
- **Deep links** — opening a pair pushes `/p/<slug>` (steps use `replaceState`),
  so a product can be shared or bookmarked; `Escape`/Close returns to `/`.
  The document title and meta description follow the open product.
- **Robustness** — reduced-motion support, keyboard navigation, focus
  management on the drawer, `aria-pressed`/`aria-expanded`-style state on every
  toggle, and no layout shift from late-loading images (intrinsic sizes).

## Payments (Mercado Pago, Argentina)

The storefront ships with two payment modes, chosen by `PAYMENTS_MODE`:

| Mode | Behaviour |
| --- | --- |
| `demo` (default) | No provider. The card is validated in the browser (Luhn + expiry), the order is stored locally, nothing is charged. |
| `mercadopago` | Real Checkout Pro (Orders API): the server creates the payment order, the buyer pays on Mercado Pago, a signed webhook settles it. |

```bash
cp .env.example .env      # add MP_ACCESS_TOKEN + MP_WEBHOOK_SECRET
node server.mjs
```

The backend is dependency-free (`server/*.js`) and does the parts that matter:

- **re-prices every order from the catalog** — the client cannot change what is charged;
- **creates the payment order** with `external_reference`, `total_amount` and return URLs
  and an `X-Idempotency-Key` so a double click cannot create two payments;
- **verifies the webhook** `x-signature` (HMAC-SHA256 over the documented manifest,
  constant-time compare) and then reads the order from the API instead of
  trusting the notification body;
- **settles the order** with status precedence, so a late `pending` never
  downgrades a `paid` order, and replays are idempotent;
- **converts USD → ARS** per line at the live **Binance P2P** rate (median of the
  top ads, cached five minutes, with the last known value and `USD_ARS_RATE` as
  fallbacks), so a checkout never fails because the exchange is down.

Prices show both currencies: the catalogue amount and the peso amount at the
current rate, on the wall, the product panel, the bag and the checkout.

## Admin panel

`/admin` has four tabs:

- **Resumen** — sales, orders, average ticket, conversion and pending shipments for
  the last 7/30/90 days, plus a daily sales chart, best sellers and payment mix.
- **Pedidos** — every order with its customer, address and payment; set the shipping
  status and tracking number from the detail panel.
- **Clientes** — one row per email with orders, lifetime spend and last purchase.
- **Productos** — create, edit, hide and delete products (description, sizes, price,
  image upload with automatic pixel measurement, and the storefront sections where
  the product appears).

Products live in `data/catalog.json` and orders in `data/orders.json`; the server
re-prices every checkout from the catalogue, so the panel is the single source of
truth. The conversion figure comes from three anonymous daily counters
(`server/analytics.js`) — no cookies, no identifiers.

The panel is **disabled until `ADMIN_PASSWORD` is set**, and protects itself with
a signed HttpOnly cookie, constant-time password comparison, a login rate limit
and a same-origin check on mutations. Full walkthrough:
[docs/admin.md](docs/admin.md).

Two test harnesses ship with it:

```bash
node scripts/test-payments.mjs        # 67 assertions against a fake Mercado Pago
node scripts/test-catalog.mjs         # 73 assertions: catalogue, rate, auth, metrics, shipping
node scripts/seed-demo-orders.mjs     # fake orders + traffic so the dashboard has data
node scripts/dev-mock-payments.mjs    # store + local Mercado Pago simulator (:4444)
```

The simulator renders a stand-in checkout with **Pay / Reject** buttons, posts the
same signed webhook Mercado Pago does, and lets the whole loop run on localhost
with no account and no money. Full walkthrough, test cards and go-live checklist:
[docs/pagos-mercadopago.md](docs/pagos-mercadopago.md).

The demo checkout is honest about itself: the card is validated in the browser
and never transmitted; no charge is made. With `PAYMENTS_MODE=mercadopago` the
card fields disappear and the buyer pays on Mercado Pago — see the section below.

## Structure

```
index.html              shell, fonts, meta
server.mjs              static storefront + payments API
server/
  config.js             dotenv loading and validation
  http.js               JSON bodies, errors, routing, rate limiting
  orders.js             file-backed order store (atomic writes, status precedence)
  catalog.js            product store: validation, slugs, seed, persistence
  stats.js              KPIs, daily series, top products, customer aggregation
  analytics.js          anonymous daily funnel counters
  rates.js              Binance P2P USD→ARS provider (median, cache, fallback)
  images.js             image measuring (PNG/JPEG/WebP) and uploads
  auth.js               admin session cookie, constant-time compare, CSRF
  admin.js              /api/admin/* routes
  mercadopago.js        REST client + webhook signature verification
  api.js                /api/config, /api/products, /api/checkout, webhooks, orders
public/
  media/                product shots, hero photo and the cursor mark
  brand/                logo, mono logo, ADS mark, isotipo and app icon (SVG)
src/
  main.js               router bootstrap and page mounting
  app-state.js          sound effects + preference that survive navigation
  styles.css            the whole design system (ported from the reference)
  brand.css             ADS STORE palette, type scale and red CTAs
  data/
    shop.js             store config: wordmark, tax, shipping, countries
    catalog.js          fetches / caches the catalogue from the API
    pricing.js          shared pricing (browser + server), USD → ARS
  lib/
    dom.js              h()/replace() element helpers
    format.js           money, totals, card formatting, Luhn, expiry
    store.js            cart, orders, preferences, subscriptions
    api.js              client for the payments API
  ui/
    brand.js            logo components (brandMark / brandIcon)
    sound.js            Web Audio FX
    router.js           history router
  gallery/
    layout.js           pure layout + ring transform + progress math
    wall.js             the wall: grid, RAF loop, drag/wheel/hover, cursor
    overlay.js          FLIP product zoom + buy panel
  ui/
    chrome.js           header, footer, toast, cursor
    bag.js              white slide-over bag
  pages/
    home.js             composition, keyboard, URL sync
    checkout.js         form, validation, ARS totals, payment mode
    result.js           payment result with status polling
    order.js            local receipt (demo mode)
    admin.js            admin dashboard: login, product table, editor drawer
docs/
  reverse-engineering.md  how the reference was taken apart
  pagos-mercadopago.md    credentials, test cards, webhooks, go-live
  admin.md                the catalogue panel
  screens/                reference/clone/diff screenshots
ref/                      raw evidence: captured DOM, bundle slices, assets
scripts/                  capture/extract/diff helpers + payments tests
```

## Fidelity notes

Measured with the same browser build, viewport 1440×900, one frame mid-wall:

| State | Changed pixels | Mean Δ | Residual |
| --- | --- | --- | --- |
| Wall | 0.430% | 1.27 | Framer badge + editor pencil only |
| Product zoom | 0.442% | 1.35 | Framer badge + editor pencil only |

Two details are deliberately different from the reference:

1. The product panel animates to its centred position. The reference's
   `sm-in` keyframes end at `transform: none`, which cancels the panel's own
   `translateY(-50%)`; the clone keeps the panel centred instead of reproducing
   that bug.
2. Framer's floating editor button and "Made in Framer" badge are omitted.

## Deploying

**Demo mode** is pure static files: any host works, with an SPA fallback so
`/checkout`, `/checkout/resultado`, `/p/:slug` and `/order/:id` serve `index.html`:

- Netlify: `/* /index.html 200`
- Vercel: rewrite all paths to `/index.html`
- nginx: `try_files $uri $uri/ /index.html;`
- GitHub Pages: copy `index.html` to `404.html`

**With payments** you need a Node host (Fly, Railway, Render, a VPS, Docker…)
because `/api/*` must reach Mercado Pago and receive the webhook. Requirements:

- a public **HTTPS** origin (`PAYMENTS_PUBLIC_URL`), and an SPA fallback for the
  non-`/api` routes,
- a writable path for `ORDERS_FILE` (swap the JSON store for Postgres when you
  outgrow one box),
- secrets injected as env vars, not committed.

Health check: `GET /api/config` returns `{"mode":"mercadopago", …}` without
leaking the token.

## Accessibility

The wall is a group of buttons (`View <name>, <price>`), reachable by Tab; the
bag and product panel manage focus; every toggle exposes `aria-pressed`; the
toast is an `aria-live` status; `prefers-reduced-motion` disables the drift,
spring and FLIP animations rather than merely shortening them.

## Credits

Product photography, copy, prices and the background plate are the reference
site's own assets, kept local so the store has no third-party runtime calls.
Typeface: Inter Tight (Google Fonts).
