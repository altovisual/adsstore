import { clamp } from '../lib/dom.js';

/**
 * Gallery layout math.
 *
 * Every number below is the reference storefront's own layout model: the wall is
 * a ring of `columns` cards in 3D space, each card holding `rows` pairs, and the
 * camera scroll is a single scalar `x`.
 */

/** @typedef {ReturnType<typeof computeLayout>} Layout */

/**
 * @param {{ width: number, height: number, count: number, visible: number, rowCount: 1|2, autoplay: boolean, chromeTop?: number, tall?: boolean, compact?: boolean, cellRatio?: number }} input
 */
export function computeLayout({
  width,
  height,
  count,
  visible,
  rowCount,
  autoplay,
  chromeTop = 0,
  tall = false,
  compact = false,
  cellRatio = 0.78,
}) {
  const narrow = width < 760;
  const rows = rowCount === 1 ? 1 : 2;
  const visibleCols = narrow ? 2 : width < 1100 ? Math.min(3, Math.max(1, visible)) : Math.max(1, visible);

  // Enough cells to always fill the ring, with two spare columns for the loop.
  const minCells = (visibleCols + 2) * rows;
  const repeat =
    autoplay && count > 0 && Math.ceil(count / rows) < visibleCols + 2 ? Math.ceil(minCells / count) : 1;
  const totalCells = count * repeat;
  const columns = Math.max(1, Math.ceil(totalCells / rows));
  const shownCols = Math.min(columns, visibleCols);

  const padX = narrow ? 16 : 48;
  const colW = (width - padX * 2) / shownCols;
  // `compact` es para muros embebidos en una sección (destacados): no hay
  // header ni footer propios, así que no hay que reservarles alto.
  const headerH = compact ? 0 : narrow ? 70 : 88;
  const footerH = compact ? 0 : narrow ? 70 : 84;
  const cellCap = colW * cellRatio;
  // `chromeTop` reserva la barra de secciones (u otra franja fija) para que las
  // tarjetas no arranquen debajo de ella.
  const topInset = headerH + chromeTop;
  // Una prenda (imagen casi cuadrada) se escala desde la repisa y se desborda
  // hacia arriba; con dos filas eso la mete sobre los textos de la fila anterior.
  // Cuando hay prendas se agrega aire entre filas para que no se pisen.
  const baseCellH = Math.min((height - topInset - footerH) / rows, cellCap);
  const rowGap = tall && rows > 1 ? Math.round(baseCellH * 0.2) : 0;
  const cellH = Math.min((height - topInset - footerH - rowGap * (rows - 1)) / rows, cellCap);
  const gridTop =
    topInset + Math.max(0, (height - topInset - footerH - cellH * rows - rowGap * (rows - 1)) / 2);

  const maxScroll = Math.max(0, (columns - shownCols) * colW);
  const loop = columns >= shownCols + 2;
  const trackW = columns * colW;

  return {
    width,
    height,
    narrow,
    rows,
    visibleCols,
    totalCells,
    columns,
    shownCols,
    padX,
    colW,
    headerH,
    topInset,
    rowGap,
    footerH,
    cellH,
    gridTop,
    maxScroll,
    loop,
    trackW,
  };
}

/**
 * Which product sits in a given cell. Cells run down a column first, then across.
 * @param {number} cell @param {number} columns @param {number} rows @param {number} count
 */
export function productIndexForCell(cell, columns, rows, count) {
  if (!count) return 0;
  return ((cell % columns) * rows + Math.floor(cell / columns)) % count;
}

/**
 * Place one card on the ring: screen offset, depth, rotation and edge fade.
 * @param {number} column @param {number} x @param {Layout} layout
 */
export function columnTransform(column, x, layout) {
  const { padX, colW, width, loop, trackW } = layout;
  let offset = padX + column * colW + colW / 2 - x - width / 2;
  if (loop) {
    offset = (((offset + trackW / 2) % trackW) + trackW) % trackW - trackW / 2;
  }
  const ratio = offset / (width / 2);
  const rotate = clamp(-ratio * 16, -40, 40);
  const depth = -(Math.abs(ratio) ** 1.6) * colW * 0.55;
  const opacity = Math.abs(ratio) > 0.92 ? clamp(1 - (Math.abs(ratio) - 0.92) * 3.2, 0, 1) : 1;

  return {
    transform: `translate3d(${offset.toFixed(1)}px, 0px, ${depth.toFixed(1)}px) rotateY(${rotate.toFixed(2)}deg)`,
    opacity,
    offset,
  };
}

/**
 * Scroll progress for the footer rule.
 * @param {number} x @param {Layout} layout
 */
export function progressFor(x, layout) {
  const { loop, trackW, shownCols, colW, maxScroll, columns } = layout;
  const span = Math.max(1, trackW - shownCols * colW);
  let progress;
  if (loop) {
    progress = clamp((((x % trackW) + trackW) % trackW) / span, 0, 1);
  } else {
    progress = maxScroll > 0 ? clamp(x / maxScroll, 0, 1) : 0;
  }
  const width = (shownCols / columns) * 100;
  const travel = width > 0 ? (100 / width) * progress * (100 - width) : 0;
  return { width: `${width}%`, transform: `translateX(${travel.toFixed(2)}%)`, progress };
}

/** Horizontal scroll that puts a column in the middle of the viewport. @param {number} column @param {Layout} layout */
export function centerForColumn(column, layout) {
  return layout.padX + column * layout.colW + layout.colW / 2 - layout.width / 2;
}
