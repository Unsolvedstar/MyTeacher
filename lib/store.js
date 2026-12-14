// Storage. Locally everything lives as JSON under the data folder:
//   state.json          modules, study log, minutes per module, plan
//   cards.json          all flashcards
//   books.json          textbook metadata
//   books/<id>.json     extracted text of one textbook, one string per PDF page
//   files/<id>/<v>/<i>  the PDF itself, in blocks of PDF_BLOCK bytes (v: upload version)
//   chats/<module>.json tutor conversation for one module
// Online (on Vercel), lib/supabase.js keeps the same things in Supabase.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildIndex, search } from './search.js';

export const MODULE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const ITEM_ID = /^[a-z0-9]{4,32}$/;
export const STATUSES = ['todo', 'now', 'done'];
export const newId = () => crypto.randomBytes(6).toString('hex');
// A book's PDF is kept in blocks, so a reader only downloads the parts it needs.
export const PDF_BLOCK = 512 * 1024;
export const MAX_PDF = 200 * 1024 * 1024;

export function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// The remaining modules as listed in an AI chat; not confirmed against an
// academic record. The user can edit this list in the app.
export const SEED = [
  [1, 'math1a', 'Mathematics 1A', 'now'],
  [2, 'stats', 'Introduction to Statistics and Probability'],
  [2, 'dsa-py', 'Data Structures and Algorithms in Python'],
  [2, 'scicomp', 'Scientific Computing in Python'],
  [2, 'ml', 'Machine Learning Algorithms'],
  [2, 'dbms', 'Database Management Systems'],
  [2, 'db-design', 'Database System Design, Implementation and Management'],
  [2, 'sad', 'Systems Analysis and Design'],
  [2, 'itpm', 'IT Project Management'],
  [2, 'server', 'Internet Server Management'],
  [2, 'netsec', 'Network Security'],
  [3, 'cloud', 'Cloud Computing'],
  [3, 'os', 'Operating Systems'],
  [3, 'oosad', 'Object-Oriented Systems Analysis and Design'],
  [3, 'webdev', 'Web Development and e-Commerce'],
  [3, 'project', 'Project: Data Science'],
  [3, 'ind40', 'Industry 4.0'],
  [3, 'logistics', 'Logistics and Supply Chain Management'],
  [3, 'softskills', 'Soft Skills for IT Professionals'],
];

export const freshState = () =>
  normState({
    v: 1,
    modules: SEED.map(([year, id, name, status]) => ({ id, name, year, status: status || 'todo' })),
    log: {},
    mins: {},
  });

// A short fingerprint of a state, to tell whether it changed since a device
// last loaded it. Object keys are sorted first: Postgres reorders them.
const canon = (v) =>
  Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`
  : JSON.stringify(v ?? null);
export const stateRev = (s) => crypto.createHash('sha256').update(canon(s)).digest('base64url').slice(0, 16);

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const numMap = (o, keyOk) => {
  const out = {};
  if (o && typeof o === 'object') {
    for (const [k, v] of Object.entries(o)) {
      const n = Math.round(Number(v));
      if (keyOk(k) && Number.isFinite(n) && n > 0) out[k] = Math.min(n, 100000);
    }
  }
  return out;
};

export function normState(s) {
  if (!s || !Array.isArray(s.modules)) return freshState();
  const seen = new Set();
  const modules = [];
  for (const m of s.modules) {
    if (!m || !MODULE_ID.test(String(m.id)) || seen.has(m.id)) continue;
    const name = String(m.name ?? '').trim().slice(0, 120);
    if (!name) continue;
    seen.add(m.id);
    modules.push({
      id: String(m.id),
      name,
      year: [1, 2, 3].includes(Number(m.year)) ? Number(m.year) : 2,
      status: STATUSES.includes(m.status) ? m.status : 'todo',
    });
  }
  const ids = new Set(modules.map((m) => m.id));
  return {
    v: 1,
    modules,
    log: numMap(s.log, (k) => DATE.test(k)),
    mins: numMap(s.mins, (k) => MODULE_ID.test(k)),
    ...normPlanning(s, ids),
  };
}

// Study plan settings: test and exam dates, minutes per weekday, reading pace,
// reading position per module, today's plan and maths practice results.
const int = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const TASK_KINDS = ['cards', 'read', 'quiz', 'practice', 'book', 'tutor'];
export const DEFAULT_WEEK = [45, 45, 45, 45, 30, 120, 60];

function normPlanning(s, ids) {
  const dates = (Array.isArray(s.dates) ? s.dates : [])
    .filter((d) => d && ITEM_ID.test(String(d.id)) && ids.has(d.moduleId) && DATE.test(String(d.date)))
    .slice(0, 200)
    .map((d) => ({ id: String(d.id), moduleId: d.moduleId, label: str(d.label, 60) || 'Exam', date: String(d.date) }));
  const week = Array.isArray(s.week) && s.week.length === 7 ? s.week.map((v) => int(v, 0, 600, 0)) : [...DEFAULT_WEEK];
  const read = {};
  for (const [mid, r] of Object.entries(s.read && typeof s.read === 'object' ? s.read : {})) {
    if (ids.has(mid) && r && ITEM_ID.test(String(r.book))) read[mid] = { book: String(r.book), page: int(r.page, 1, 100000, 1) };
  }
  let plan = null;
  if (s.plan && DATE.test(String(s.plan.date)) && Array.isArray(s.plan.tasks)) {
    plan = {
      date: String(s.plan.date),
      tasks: s.plan.tasks
        .filter((t) => t && TASK_KINDS.includes(t.kind) && ids.has(t.mid) && str(t.key, 160) && str(t.text, 200))
        .slice(0, 30)
        .map((t) => {
          const o = { key: str(t.key, 160), kind: t.kind, mid: t.mid, text: str(t.text, 200), min: int(t.min, 0, 600, 0), done: t.done === true };
          if (t.book != null && ITEM_ID.test(String(t.book))) o.book = String(t.book);
          if (t.from != null) o.from = int(t.from, 1, 100000, 1);
          if (t.to != null) o.to = int(t.to, 1, 100000, 1);
          if (t.topic != null && /^[a-z]{2,20}$/.test(String(t.topic))) o.topic = String(t.topic);
          return o;
        }),
    };
  }
  const topics = {};
  for (const [k, v] of Object.entries(s.prac?.topics && typeof s.prac.topics === 'object' ? s.prac.topics : {})) {
    if (/^[a-z]{2,20}$/.test(k) && v) {
      const n = int(v.n, 0, 1e6, 0);
      topics[k] = { n, ok: int(v.ok, 0, n, 0), last: /^[yn]{0,10}$/.test(String(v.last ?? '')) ? String(v.last ?? '') : '' };
    }
  }
  const prac = { topics, day: DATE.test(String(s.prac?.day)) ? String(s.prac.day) : '', dayN: int(s.prac?.dayN, 0, 10000, 0) };
  // Chapters in the plan, per book (first page of each), and the reading order of each module's books.
  const chap = {};
  for (const [bid, v] of Object.entries(obj(s.chap)).slice(0, 300)) {
    if (ITEM_ID.test(bid) && Array.isArray(v)) chap[bid] = [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 100000))].slice(0, 500);
  }
  const order = {};
  for (const [mid, v] of Object.entries(obj(s.order))) {
    if (ids.has(mid) && Array.isArray(v)) order[mid] = [...new Set(v.map(String).filter((x) => ITEM_ID.test(x)))].slice(0, 50);
  }
  return { dates, week, pace: int(s.pace, 1, 30, 4), read, plan, prac, chap, order };
}
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// A PDF's table of contents as sent by the browser: [{t, p, d}] with a title,
// a page in the book and a depth (0 = chapter, 1 = section).
export function normToc(toc, pages) {
  if (!Array.isArray(toc)) return [];
  return toc
    .slice(0, 2000)
    .map((x) => ({ t: str(x?.t, 160).replace(/\s+/g, ' '), p: Number(x?.p), d: Number(x?.d) }))
    .filter((x) => x.t && Number.isInteger(x.p) && x.p >= 1 && x.p <= pages && [0, 1, 2].includes(x.d));
}
// {size, bs, v}: the PDF's size in bytes, its block size and upload version.
export function normPdf(pdf) {
  const size = Number(pdf?.size), bs = Number(pdf?.bs);
  if (!Number.isInteger(size) || size < 1 || size > MAX_PDF || bs !== PDF_BLOCK || !ITEM_ID.test(String(pdf?.v))) return null;
  return { size, bs, v: String(pdf.v) };
}

export function normCard(c) {
  if (!c || !ITEM_ID.test(String(c.id)) || !MODULE_ID.test(String(c.moduleId))) return null;
  const q = String(c.q ?? '').trim().slice(0, 2000);
  const a = String(c.a ?? '').trim().slice(0, 4000);
  if (!q || !a) return null;
  const num = (v, d, lo, hi) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
  return {
    id: String(c.id),
    moduleId: String(c.moduleId),
    q,
    a,
    due: DATE.test(String(c.due)) ? String(c.due) : localDate(),
    iv: Math.round(num(c.iv, 0, 0, 3650)),
    ease: num(c.ease, 2.5, 1.3, 5),
    reps: Math.round(num(c.reps, 0, 0, 10000)),
  };
}

// Text that is safe to store: Postgres can't hold NUL characters, and a page
// over 60,000 characters is almost certainly junk from a broken PDF.
export const cleanPage = (p) => String(p ?? '').replace(/\u0000/g, '').slice(0, 60000);

// Both stores (files here, Supabase in supabase.js) offer the same methods:
//   getState saveState | getCards upsertCards deleteCard
//   getBooks createBook addPages finishBook addBook deleteBook setBookMeta
//   putBlock getBlock blockSizes dropBlocks: a book's PDF, in blocks
//   getChat saveChat deleteChat | deleteModuleData
//   findPages(moduleId, query, k) -> [{bookId, title, page, text, s}]
//   getPages(book, from, to)      -> [{bookId, title, page, text}], pages from..to
//   moduleStats(moduleId)         -> {N, df}: page count and word document frequencies
export function createStore(dir) {
  const file = (name) => path.join(dir, name);
  const queues = new Map();
  const indexes = new Map(); // book id -> search index, built on first use
  // Run writes to the same file one after another so they never interleave.
  const serial = (key, fn) => {
    const run = (queues.get(key) || Promise.resolve()).then(fn, fn);
    queues.set(key, run.catch(() => {}));
    return run;
  };

  async function read(name, fallback) {
    try {
      return JSON.parse(await fs.readFile(file(name), 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return fallback;
      throw e;
    }
  }

  async function write(name, value) {
    const target = file(name);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const body = JSON.stringify(value);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, body);
    try {
      await fs.rename(tmp, target);
    } catch (e) {
      // Windows can refuse a rename while another program (antivirus, backup)
      // has the file open; fall back to writing in place.
      if (e.code !== 'EPERM' && e.code !== 'EBUSY' && e.code !== 'EACCES') throw e;
      await fs.writeFile(target, body);
      await fs.rm(tmp, { force: true });
    }
  }

  const remove = (name) => fs.rm(file(name), { force: true });
  const allBooks = () => read('books.json', []);
  const readyBooks = async () => (await allBooks()).filter((b) => b.ready !== false);

  async function bookIndex(book) {
    if (indexes.has(book.id)) return indexes.get(book.id);
    const data = await read(`books/${book.id}.json`, null);
    if (!data || !Array.isArray(data.pages)) return null;
    const ix = buildIndex(data.pages.map(String));
    indexes.set(book.id, ix);
    return ix;
  }
  async function moduleIndexes(moduleId) {
    const out = [];
    for (const b of (await readyBooks()).filter((x) => x.moduleId === moduleId)) {
      const ix = await bookIndex(b);
      if (ix) out.push({ b, ix });
    }
    return out;
  }

  const removeBooks = (pred) =>
    serial('books', async () => {
      const all = await allBooks();
      const gone = all.filter(pred);
      if (!gone.length) return [];
      await write('books.json', all.filter((b) => !pred(b)));
      for (const b of gone) {
        indexes.delete(b.id);
        await remove(`books/${b.id}.json`);
        await fs.rm(file(`files/${b.id}`), { recursive: true, force: true });
      }
      return gone;
    });
  const removeCards = (pred) =>
    serial('cards', async () => {
      const all = await read('cards.json', []);
      const keep = all.filter((c) => !pred(c));
      if (keep.length !== all.length) await write('cards.json', keep);
      return all.length - keep.length;
    });

  const store = {
    kind: 'files',
    async getState() {
      return normState(await read('state.json', null));
    },
    saveState: (s) => serial('state', () => write('state.json', s)),

    getCards: () => read('cards.json', []),
    upsertCards: (cards) =>
      serial('cards', async () => {
        const all = await read('cards.json', []);
        for (const c of cards) {
          const i = all.findIndex((x) => x.id === c.id);
          if (i < 0) all.push(c);
          else all[i] = c;
        }
        await write('cards.json', all);
      }),
    deleteCard: (id) => removeCards((c) => c.id === id),

    async getBooks() {
      return (await readyBooks()).map(({ ready, ...b }) => b);
    },
    async getBook(id) {
      return (await allBooks()).find((b) => b.id === id) || null;
    },
    // A book arrives in parts: createBook, then addPages for each batch, then
    // finishBook. Until it is finished it is hidden from every other method.
    createBook: (meta) =>
      serial('books', async () => {
        await write(`books/${meta.id}.json`, { title: meta.title, pages: [] });
        const all = await allBooks();
        all.push({ ...meta, ready: false });
        await write('books.json', all);
      }),
    addPages: (bookId, from, pages) =>
      serial(`book:${bookId}`, async () => {
        const data = await read(`books/${bookId}.json`, null);
        if (!data) throw new Error('That book is gone.');
        pages.forEach((p, i) => (data.pages[from - 1 + i] = cleanPage(p)));
        await write(`books/${bookId}.json`, data);
      }),
    finishBook: (bookId) =>
      serial('books', async () => {
        const all = await allBooks();
        const b = all.find((x) => x.id === bookId);
        if (!b) throw new Error('That book is gone.');
        const data = await read(`books/${bookId}.json`, { pages: [] });
        data.pages = Array.from({ length: data.pages.length }, (_, i) => data.pages[i] ?? '');
        await write(`books/${bookId}.json`, data);
        delete b.ready;
        b.pages = data.pages.length;
        await write('books.json', all);
        indexes.delete(bookId);
        return b;
      }),
    async addBook(meta, pages) {
      await store.createBook(meta);
      await store.addPages(meta.id, 1, pages);
      return store.finishBook(meta.id);
    },
    deleteBook: (id) => removeBooks((b) => b.id === id),
    // Save the table of contents and/or the PDF details of a finished book.
    setBookMeta: (id, patch) =>
      serial('books', async () => {
        const all = await allBooks();
        const b = all.find((x) => x.id === id && x.ready !== false);
        if (!b) throw new Error('That book is gone.');
        for (const k of ['toc', 'pdf']) if (k in patch) { if (patch[k] == null) delete b[k]; else b[k] = patch[k]; }
        await write('books.json', all);
        return b;
      }),

    async putBlock(bookId, v, i, bytes) {
      const target = file(`files/${bookId}/${v}/${i}`);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, bytes);
    },
    async getBlock(bookId, v, i) {
      try {
        return await fs.readFile(file(`files/${bookId}/${v}/${i}`));
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
    },
    // Size of each uploaded block of one version, by block number.
    async blockSizes(bookId, v) {
      const dir = file(`files/${bookId}/${v}`);
      const out = [];
      for (const name of await fs.readdir(dir).catch(() => [])) if (/^\d+$/.test(name)) out[Number(name)] = (await fs.stat(path.join(dir, name))).size;
      return out;
    },
    // Remove every uploaded version of a book's PDF except `keep`.
    async dropBlocks(bookId, keep) {
      for (const v of await fs.readdir(file(`files/${bookId}`)).catch(() => [])) if (v !== keep) await fs.rm(file(`files/${bookId}/${v}`), { recursive: true, force: true });
    },

    getChat: (mid) => read(`chats/${mid}.json`, []),
    saveChat: (mid, chat) => serial(`chat:${mid}`, () => write(`chats/${mid}.json`, chat)),
    deleteChat: (mid) => serial(`chat:${mid}`, () => remove(`chats/${mid}.json`)),

    async deleteModuleData(mid) {
      await removeCards((c) => c.moduleId === mid);
      await removeBooks((b) => b.moduleId === mid);
      await store.deleteChat(mid);
    },

    async findPages(moduleId, query, k) {
      const hits = [];
      for (const { b, ix } of await moduleIndexes(moduleId))
        for (const h of search(ix, query, k)) hits.push({ bookId: b.id, title: b.title, page: h.i + 1, text: ix.pages[h.i], s: h.s });
      return hits.sort((x, y) => y.s - x.s).slice(0, k);
    },
    async getPages(book, from, to) {
      const ix = await bookIndex(book);
      if (!ix) return [];
      const out = [];
      for (let p = Math.max(1, from); p <= Math.min(to, ix.pages.length); p++) out.push({ bookId: book.id, title: book.title, page: p, text: ix.pages[p - 1] });
      return out;
    },
    async moduleStats(moduleId) {
      let N = 0;
      const df = new Map();
      for (const { ix } of await moduleIndexes(moduleId)) {
        N += ix.pages.length;
        for (const [w, n] of ix.df) df.set(w, (df.get(w) || 0) + n);
      }
      return { N, df };
    },
  };
  return store;
}
