import { readFileSync, writeFileSync } from "node:fs";
import { inflateSync, deflateSync } from "node:zlib";
import { pathToFileURL } from "node:url";

/** Minimal PNG decode/encode (8-bit RGB/RGBA, all filters) for screenshot diffs. */

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readChunks(buffer) {
  if (!buffer.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a png");
  let offset = 8;
  const chunks = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    chunks.push({ type, data });
    offset += 12 + length;
    if (type === "IEND") break;
  }
  return chunks;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePng(buffer) {
  const chunks = readChunks(buffer);
  const ihdr = chunks.find((c) => c.type === "IHDR");
  const width = ihdr.data.readUInt32BE(0);
  const height = ihdr.data.readUInt32BE(4);
  const bitDepth = ihdr.data[8];
  const colorType = ihdr.data[9];
  const interlace = ihdr.data[12];
  if (bitDepth !== 8 || interlace !== 0) throw new Error(`unsupported png (depth ${bitDepth}, interlace ${interlace})`);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : 0;
  if (!channels) throw new Error(`unsupported color type ${colorType}`);

  const data = inflateSync(Buffer.concat(chunks.filter((c) => c.type === "IDAT").map((c) => c.data)));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);

  let pos = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = data[pos++];
    const line = data.subarray(pos, pos + stride);
    pos += stride;
    const out = pixels.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? pixels.subarray((y - 1) * stride, y * stride) : null;

    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? out[x - channels] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= channels ? prev[x - channels] : 0;
      let value = line[x];
      if (filter === 0) {
        /* none */
      } else if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += (a + b) >> 1;
      else if (filter === 4) value += paeth(a, b, c);
      else throw new Error(`bad filter ${filter}`);
      out[x] = value & 0xff;
    }
  }

  return { width, height, channels, pixels };
}

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

export function encodePng({ width, height, channels, pixels }) {
  const colorType = channels === 4 ? 6 : 2;
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Compare two screenshots and optionally write a heat-map PNG.
 * @param {Buffer} aBuffer @param {Buffer} bBuffer @param {string} [outPath] @param {string} [label]
 */
export function diffScreenshots(aBuffer, bBuffer, outPath, label) {
  const a = decodePng(aBuffer);
  const b = decodePng(bBuffer);
  if (a.width !== b.width || a.height !== b.height) {
    return { ok: false, message: `size mismatch: ${a.width}x${a.height} vs ${b.width}x${b.height}` };
  }

  const width = a.width;
  const height = a.height;
  const diff = Buffer.alloc(width * height * 3);
  let changed = 0;
  let totalDelta = 0;
  let maxDelta = 0;
  const boxes = new Map();

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const ia = (y * width + x) * a.channels;
      const ib = (y * width + x) * b.channels;
      const dr = Math.abs(a.pixels[ia] - b.pixels[ib]);
      const dg = Math.abs(a.pixels[ia + 1] - b.pixels[ib + 1]);
      const db = Math.abs(a.pixels[ia + 2] - b.pixels[ib + 2]);
      const delta = dr + dg + db;
      totalDelta += delta;
      maxDelta = Math.max(maxDelta, dr, dg, db);
      const io = (y * width + x) * 3;
      if (delta > 24) {
        changed += 1;
        diff[io] = 255;
        diff[io + 1] = 40;
        diff[io + 2] = 0;
        const key = `${Math.floor(x / 120)},${Math.floor(y / 120)}`;
        boxes.set(key, (boxes.get(key) ?? 0) + 1);
      } else {
        const lum = Math.round((a.pixels[ia] + a.pixels[ia + 1] + a.pixels[ia + 2]) / 9);
        diff[io] = lum;
        diff[io + 1] = lum;
        diff[io + 2] = lum;
      }
    }
  }

  if (outPath) writeFileSync(outPath, encodePng({ width, height, channels: 3, pixels: diff }));

  return {
    ok: true,
    label,
    width,
    height,
    changed,
    ratio: changed / (width * height),
    meanDelta: totalDelta / (width * height * 3),
    maxDelta,
    boxes: [...boxes.entries()].sort((p, q) => q[1] - p[1]).slice(0, 8),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [, , aPath, bPath, outPath, label] = process.argv;
  const result = diffScreenshots(readFileSync(aPath), readFileSync(bPath), outPath, label);
  if (!result.ok) {
    console.log(result.message);
    process.exit(1);
  }
  console.log(`${result.label ?? ""} ${result.width}x${result.height}`);
  console.log(`changed pixels: ${result.changed} / ${result.width * result.height} (${(result.ratio * 100).toFixed(3)}%)`);
  console.log(`mean channel delta: ${result.meanDelta.toFixed(3)}`);
  console.log(`max channel delta: ${result.maxDelta}`);
  console.log("hot regions (120px cells, x*120,y*120):");
  for (const [key, count] of result.boxes) {
    const [cx, cy] = key.split(",").map(Number);
    console.log(`  (${cx * 120},${cy * 120}) → ${count} px`);
  }
}
