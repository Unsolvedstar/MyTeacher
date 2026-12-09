// Copy the browser libraries the page needs from node_modules into
// public/vendor, so they are served as plain files (Vercel only serves the
// public folder). Runs after every npm install.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NM = path.join(ROOT, 'node_modules');
const OUT = path.join(ROOT, 'public', 'vendor');

const COPY = [
  ['katex/dist/katex.min.js', 'katex/katex.min.js'],
  ['katex/dist/katex.min.css', 'katex/katex.min.css'],
  ['katex/dist/contrib/auto-render.min.js', 'katex/contrib/auto-render.min.js'],
  ['katex/dist/fonts', 'katex/fonts'],
  ['mathjs/lib/browser/math.js', 'mathjs/math.js'],
  ['pdfjs-dist/build/pdf.min.mjs', 'pdfjs/pdf.min.mjs'],
  ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.min.mjs'],
  ['pdf-lib/dist/pdf-lib.esm.min.js', 'pdf-lib/pdf-lib.esm.min.js'],
];

await fs.rm(OUT, { recursive: true, force: true });
for (const [from, to] of COPY) {
  await fs.mkdir(path.dirname(path.join(OUT, to)), { recursive: true });
  await fs.cp(path.join(NM, from), path.join(OUT, to), { recursive: true });
}
console.log('Copied browser libraries to public/vendor.');
