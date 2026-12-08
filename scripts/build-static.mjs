import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Arma `dist/` con el front-end estático para Vercel (y para cualquier hosting
 * que solo sirva archivos):
 *
 *   index.html        → dist/index.html
 *   public/*          → dist/*            (media, brand, favicon)
 *   src/*             → dist/src/*        (módulos ES y CSS)
 *
 * El servidor local (`node server.mjs`) no usa `dist/`: sirve el repo directo.
 */

const root = process.cwd();
const out = join(root, 'dist');
const copies = [
  ['index.html', 'index.html'],
  ['public', '.'],
  ['src', 'src'],
];

/** @param {string} from @param {string} to */
function copy(from, to) {
  const source = join(root, from);
  if (!existsSync(source)) {
    console.warn(`  ! no existe ${from}, se omite`);
    return;
  }
  const target = join(out, to);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true, dereference: true });
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

for (const [from, to] of copies) copy(from, to);

console.log(`  dist listo en ${out}`);
