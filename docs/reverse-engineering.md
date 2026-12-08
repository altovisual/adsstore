# How the reference was taken apart

Target: <https://communicative-sheets-094090.framer.app/> — a Framer site whose
whole gallery is one custom code component (`Solemate`, node `o_wSQby8K`).

All captures below come from REA (Playwright-based browser scenario capture) at
1440×900 unless stated otherwise; evidence IDs are the ones returned by the
tool run.

## 1. Capture the live page

`capture_browser_scenario` (launch Chrome, wait, capture DOM + accessibility +
screenshot + network):

- evidence `ev_2aa92e4ade1d5e7c90f921580577fabc73e5838cc45313aff39c61a41555e9f1`
- 346 unique URLs: 325 scripts, 3 stylesheets, 8 images, 2 fonts.

The captured DOM already contained the component's own inline styles, which
revealed the entire visual model (perspective, ring transforms, easings) and the
product data (names, prices, images, the `Bag`, the toast, the checkout button).

## 2. Read the component's source

The page's React bundle (`shared-lib.B4ZBmHcN.mjs`, 114 KB) ships with an empty
source map, so the component was reconstructed from the minified module itself
(`ref/js/`, formatted slices in `ref/component.part*.js`).

Recovered constants:

```js
storageKey 'solemate-bag'            // bag key, reused by the clone
easings    'cubic-bezier(.16,1,.3,1)' and 'cubic-bezier(.65,0,.2,1)'
props      visible 4, rowCount 2, autoplay true, autoSpeed 40,
           bgMotion 'Drift', bgSpeed 40, bgDim .3, accent rgb(255,107,31),
           background rgb(5,5,5), fontFamily 'Inter Tight',
           checkoutUrl 'https://alimusa.co', currency '$'
```

Recovered layout:

```js
narrow        = width < 760
rows          = rowCount === 1 ? 1 : 2
visibleCols   = narrow ? 2 : (width < 1100 ? min(3, visible) : visible)
totalCells    = count * repeat           // enough cells to fill the ring +2
columns       = max(1, ceil(totalCells / rows))
shownCols     = min(columns, visibleCols)
padX          = narrow ? 16 : 48
colW          = (width - padX * 2) / shownCols
headerH       = narrow ? 70 : 88
footerH       = narrow ? 70 : 84
cellH         = min((height - headerH - footerH) / rows, colW * 0.78)
gridTop       = headerH + max(0, (height - headerH - footerH - cellH * rows) / 2)
maxScroll     = max(0, (columns - shownCols) * colW)
loop          = columns >= shownCols + 2
trackW        = columns * colW
```

Recovered ring transform:

```js
offset  = padX + column * colW + colW / 2 - x - width / 2
if (loop) offset = ((offset + trackW / 2) % trackW + trackW) % trackW - trackW / 2
ratio   = offset / (width / 2)
rotateY = clamp(-ratio * 16, -40, 40)
z       = -(abs(ratio) ** 1.6) * colW * 0.55
opacity = abs(ratio) > 0.92 ? clamp(1 - (abs(ratio) - 0.92) * 3.2, 0, 1) : 1
```

Recovered motion and interaction:

```js
// spring
k = 120; damping = 2 * sqrt(120); two substeps of (1/60)/2
// auto-orbit
x += autoSpeed * dt * direction     // resets 4s after the last interaction
// wheel
target += delta * 1.1; setTimeout(() => snap(target), 160)
// snap
target = round(x / colW) * colW
```

Recovered audio (synthesised, no files):

| event | tones (Hz) | gain peak |
| --- | --- | --- |
| hover | 880 | 0.025 |
| open | 330 → 660 | 0.07 |
| click | 520 | 0.07 |
| add | 523.25, 659.25, 783.99 | 0.07 |

Recovered detail overlay geometry:

```js
// desktop
span = width - 420 - padX
w = min(span * 0.88, 980); h = w / aspect
if (h > height * 0.56) { h = height * 0.56; w = h * aspect }
x = padX + (span - w) / 2; y = (height - h) / 2 + 10
// mobile
w = width * 0.9; h = w / aspect
x = (width - w) / 2; y = max(90, height * 0.3 - h / 2)
```

## 3. Probe the states that a static page cannot show

`capture_browser_scenario` with click sequences produced the states the initial
load does not render:

- product zoom on the reference — `ev_efb8f6fb352d8050fc263a8b519ba0d2dc89562dbed4a453e6b9aa59abb9f0e5`
  (this is where Framer's `sm-in` keyframes were caught cancelling the panel's
  `translateY(-50%)`)
- the clone in the same state — `ev_fc8f8a06b77b9b60d6d6b7af0a535e44c570a891a71dea108bf589cbe7a0a1da`
- clone checkout flow — `ev_6a51165e82e65638f9f35fa9723f8e7e9c102dac295f937f88884d9c07d768ea`
- clone order placed (storage shows `solemate-orders` written and the bag
  cleared) — `ev_de93e25c28a59b98ce53516dc5c836786ec7b1c94ca85531255daa63eded04c6`
- clone mobile wall / sheet / drawer — `ev_b074254cb708964b4f1a39a47716c8ae34403aede7d5b5ffb6f3c803e761a737`,
  `ev_a3e2245ee751446a55fd6ef601f5ca194b52dfbf26cc38d5ae77369b05d41933`,
  `ev_f8a680b67ef85477e1e72a067f461d1523d7a9aafc16451bb9b2153a4a7058bc`

## 4. Compare pixels, not impressions

`scripts/png-diff.mjs` decodes both PNGs (8-bit, all filters) and reports the
share of changed pixels, the mean/max channel delta and the hot 120px cells, plus
a heat-map PNG.

```bash
node scripts/png-diff.mjs docs/screens/reference-wall.png docs/screens/clone-wall.png /tmp/diff.png
```

Wall: 0.430% changed, mean Δ 1.27, hot cells confined to Framer's badge
(bottom-right) and editor pencil (right edge).

Product view: 0.442% changed, mean Δ 1.35, same residual.

Removing three `will-change` hints was what took the wall from 1.762% to 0.430%:
they pushed the cards onto composited layers, so the reference's 3D
rasterisation and the clone's no longer agreed.

### Deliberate differences

These are on purpose and break the pixel comparison by design:

| Change | Why |
| --- | --- |
| Hero background is the client's crew photo (`/media/hero-crew.jpg`) instead of the reference's planet | Requested. The image is dimmed to `brightness(0.72)` with a radial vignette so the cards and prices still lead. Revert with `BG_IMAGE = '/media/space-earth.jpg'` in `src/pages/home.js`. |
| Peso prices under every dollar price | Requested: the store charges in ARS through Mercado Pago. |
| Pointer is the chrome logo (`/media/cursor-chrome.png`) instead of the reference white dot | Requested. Same element and states (follow, grow on a card, shrink while dragging); only the artwork changed. |
| Product panel stays centred | The reference drifts it off-centre at some scroll offsets, which reads as a bug. |
| Framer badge and editor pencil are not reproduced | They are Framer's own UI, not the store. |

## 5. Keep the evidence

- `ref/dom.html` — captured DOM (the component's inline styles intact)
- `ref/body.pretty.html` — readable body markup
- `ref/a11y.txt` — accessibility tree of the initial state
- `ref/js/` — the reference's bundle and page modules
- `ref/component.part*.js` — formatted slices of the `Solemate` component
- `ref/assets.json` — every URL the page requested
- `scripts/` — the capture extraction, DOM analysis and PNG diff helpers

One incidental observation: the reference logs three recoverable React hydration
errors (#425, #418, #422) on load; the clone has no console output.
