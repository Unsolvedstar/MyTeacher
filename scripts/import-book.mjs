// Add a textbook to My Teacher from files on this computer.
//
//   node scripts/import-book.mjs --module math1a --title "Calculus Volume 1" book.pdf
//
// Several files become one book, in the order given. Supported:
//   .pdf            one app page per PDF page
//   .epub           the chapters in reading order
//   .ipynb          Jupyter notebooks (text and code cells)
//   .rst            reStructuredText; ".. toctree::" entries are followed
//   .md .txt .html  plain text or web pages
// Text that isn't from a PDF is split into "pages" of about 2,500 characters,
// so page numbers for those books are section numbers within the app.
//
// Options: --replace removes this module's existing books with the same title
// first, and --data <folder> uses another data folder (default: ./data).
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createStore, newId, localDate, MODULE_ID } from '../lib/store.js';
import { extractPages } from '../lib/pdf.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const o = { files: [], replace: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--module') o.module = argv[++i];
    else if (a === '--title') o.title = argv[++i];
    else if (a === '--data') o.data = argv[++i];
    else if (a === '--replace') o.replace = true;
    else o.files.push(a);
  }
  return o;
}

/* ---------- text helpers ---------- */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
export function htmlToText(html) {
  return html
    .replace(/<(script|style|head|nav)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/tr|\/pre|\/blockquote|\/section|\/figcaption)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m))
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function rstToText(src) {
  return src
    .replace(/^(\s*)\.\. (admonition|note|tip|warning|important|sidebar|topic)::\s*(.*)$/gm, (_, sp, kind, title) => `${sp}${title || kind[0].toUpperCase() + kind.slice(1)}:`)
    .replace(/^(\s*)\.\. (code-block|code|literalinclude)::.*$/gm, '$1')
    .split('\n')
    .filter((l) => !/^\s*\.\. (image|figure|_|toctree|raw|only|include|\|)/.test(l) && !/^\s+:(\w|-)+:/.test(l) && !/^([=\-~^"'`#*+])\1{2,}\s*$/.test(l) && !/^\|\s*$/.test(l))
    .join('\n')
    .replace(/:(\w+):`([^`<]*?)\s*(<[^>]*>)?`/g, '$2') // :ref:`text <target>` -> text
    .replace(/`([^`<]+?)\s*<[^>]+>`_+/g, '$1') // `link <url>`_ -> link
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Split long text into pages of about `size` characters at paragraph breaks.
export function chunk(text, size = 2500) {
  const out = [];
  let cur = '';
  for (const para of text.split(/\n\s*\n/)) {
    if (cur && cur.length + para.length > size) { out.push(cur.trim()); cur = ''; }
    if (para.length > size * 1.6) {
      for (let i = 0; i < para.length; i += size) out.push(para.slice(i, i + size));
      continue;
    }
    cur += para + '\n\n';
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/* ---------- a small ZIP reader, for EPUB files ---------- */
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a ZIP/EPUB file.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged ZIP directory.');
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    files.set(name, () => (method === 0 ? raw : zlib.inflateRawSync(raw)));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

function epubPages(buf) {
  const zip = readZip(buf);
  const get = (name) => zip.get(name)?.().toString('utf8');
  const container = get('META-INF/container.xml') || '';
  const opfPath = /full-path="([^"]+)"/.exec(container)?.[1];
  if (!opfPath) throw new Error('EPUB has no package file.');
  const opf = get(opfPath), base = path.posix.dirname(opfPath);
  const items = new Map([...opf.matchAll(/<item\b[^>]*>/g)].map((m) => [/id="([^"]+)"/.exec(m[0])?.[1], /href="([^"]+)"/.exec(m[0])?.[1]]));
  const spine = [...opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)].map((m) => items.get(m[1])).filter(Boolean);
  const text = spine.map((href) => htmlToText(get(path.posix.join(base === '.' ? '' : base, decodeURIComponent(href))) || '')).filter((t) => t.length > 80);
  return text.flatMap((t) => chunk(t));
}

function notebookText(json) {
  const nb = JSON.parse(json);
  return (nb.cells || [])
    .map((c) => {
      const src = Array.isArray(c.source) ? c.source.join('') : String(c.source || '');
      if (c.cell_type === 'markdown') return src.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '');
      if (c.cell_type === 'code') return src.trim() ? '```python\n' + src + '\n```' : '';
      return '';
    })
    .filter(Boolean)
    .join('\n\n');
}

// Follow ".. toctree::" entries so a whole Sphinx book comes in reading order.
async function rstWithToc(file, seen = new Set()) {
  if (seen.has(file)) return '';
  seen.add(file);
  const src = await fs.readFile(file, 'utf8');
  const parts = [rstToText(src)];
  for (const m of src.matchAll(/\.\. toctree::[^\n]*\n((?:[ \t]+[^\n]*\n|\s*\n)+)/g)) {
    for (const line of m[1].split('\n')) {
      const entry = line.trim();
      if (!entry || entry.startsWith(':')) continue;
      const target = path.join(path.dirname(file), entry.endsWith('.rst') ? entry : entry + '.rst');
      try { parts.push(await rstWithToc(target, seen)); } catch { /* missing entry: skip */ }
    }
  }
  return parts.join('\n\n');
}

async function pagesOf(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.pdf') return extractPages(await fs.readFile(file));
  if (ext === '.epub') return epubPages(await fs.readFile(file));
  if (ext === '.ipynb') return chunk(notebookText(await fs.readFile(file, 'utf8')));
  if (ext === '.rst') return chunk(await rstWithToc(file));
  if (ext === '.html' || ext === '.htm' || ext === '.xhtml') return chunk(htmlToText(await fs.readFile(file, 'utf8')));
  if (ext === '.md' || ext === '.txt') return chunk(await fs.readFile(file, 'utf8'));
  throw new Error(`Don't know how to read ${ext} files: ${file}`);
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (!o.module || !o.title || !o.files.length) {
    console.log('Usage: node scripts/import-book.mjs --module <module id> --title "<book title>" [--replace] file...');
    process.exit(1);
  }
  if (!MODULE_ID.test(o.module)) throw new Error('Bad module id: ' + o.module);
  const store = createStore(path.resolve(o.data || path.join(ROOT, 'data')));
  const state = await store.getState();
  const mod = state.modules.find((m) => m.id === o.module);
  if (!mod) throw new Error(`No module "${o.module}". Modules: ${state.modules.map((m) => m.id).join(', ')}`);

  const pages = [];
  for (const f of o.files) {
    const p = await pagesOf(f);
    pages.push(...p.map(String));
    process.stdout.write(`  ${path.basename(f)}: ${p.length} pages\n`);
  }
  const chars = pages.reduce((a, p) => a + p.length, 0);
  if (chars < 500) throw new Error('Almost no text found. Is it a scanned book?');
  if (o.replace) {
    const gone = (await store.getBooks()).filter((b) => b.moduleId === o.module && b.title === o.title);
    for (const b of gone) await store.deleteBook(b.id);
    if (gone.length) console.log(`  replaced ${gone.length} earlier cop${gone.length === 1 ? 'y' : 'ies'}`);
  }
  const book = { id: newId(), moduleId: o.module, title: o.title.slice(0, 90), pages: pages.length, added: localDate() };
  await store.addBook(book, pages);
  console.log(`Added “${book.title}” to ${mod.name}: ${pages.length} pages, ${Math.round(chars / 1000)}k characters.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error('Error:', e.message); process.exit(1); });
}
