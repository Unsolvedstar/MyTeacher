// Online storage in Supabase (used when SUPABASE_URL is set, e.g. on Vercel).
// It has the same methods as the file store in store.js. Every query runs as
// the signed-in user, so Postgres row level security (supabase/schema.sql)
// keeps each user's data to themselves; the server never holds a master key.
//
// It talks to Supabase's REST endpoints with plain fetch: the database through
// PostgREST (/rest/v1), sign-in through Supabase Auth (/auth/v1) and the
// textbook PDFs through Supabase Storage (/storage/v1, the private "books" bucket).
import { normState, cleanPage } from './store.js';
import { toks } from './search.js';

export function supabaseConfig(env = process.env) {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
  return url && key ? { url: url.replace(/\/+$/, ''), key } : null;
}

export class AuthError extends Error {}
// An error whose message is meant for the student, so the server passes it on.
const shown = (message) => Object.assign(new Error(message), { forStudent: true });

const UNREACHABLE =
  'Can’t reach your Supabase database. Free projects pause after a week without use: open supabase.com, choose the project and press Restore, then try again.';
const NEEDS_UPDATE = 'Your online database needs a small update for chapters and the reader: run supabase/schema.sql again (see “Updating the database” in the README).';

// The claims inside a Supabase access token. Only used to read the expiry
// time, user id and email; Supabase itself checks the signature on every query.
export function tokenClaims(token) {
  try {
    return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')) || {};
  } catch {
    return {};
  }
}

/* ---------- sign-in ---------- */
// {ok, status, data, message}; data is a session on success.
async function authCall(cfg, path, body, token) {
  let res;
  try {
    res = await fetch(`${cfg.url}/auth/v1/${path}`, {
      method: 'POST',
      headers: { apikey: cfg.key, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return { ok: false, status: 0, data: {}, message: UNREACHABLE };
  }
  const data = await res.json().catch(() => ({}));
  const ok = res.ok && (path === 'logout' || Boolean(data.access_token && data.refresh_token));
  return { ok, status: res.status, data, message: ok ? '' : res.status >= 500 ? UNREACHABLE : data.msg || data.message || data.error_description || data.error || `Sign-in error ${res.status}` };
}
export const signInWithPassword = (cfg, email, password) => authCall(cfg, 'token?grant_type=password', { email, password });
export const refreshSession = (cfg, refreshToken) => authCall(cfg, 'token?grant_type=refresh_token', { refresh_token: refreshToken });
export const signOut = (cfg, token) => authCall(cfg, 'logout', {}, token);

/* ---------- database ---------- */
// A small PostgREST client acting as the user whose access token is given.
// params: an object or a list of [name, value] pairs, e.g. {id: 'eq.abc'}.
export function restClient(cfg, token) {
  async function call(method, path, { params, body, prefer } = {}) {
    const qs = params ? new URLSearchParams(params).toString() : '';
    let res;
    try {
      res = await fetch(`${cfg.url}/rest/v1/${path}${qs ? '?' + qs : ''}`, {
        method,
        headers: {
          apikey: cfg.key,
          Authorization: `Bearer ${token}`,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(prefer ? { Prefer: prefer } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(25000),
      });
    } catch {
      throw shown(UNREACHABLE);
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // Not JSON: keep null, the status code says what happened.
    }
    if (res.ok) return data;
    if (res.status === 401 || /^PGRST30/.test(String(data?.code))) throw new AuthError('Please sign in again.');
    if (res.status >= 500 && !data?.code) throw shown(UNREACHABLE);
    const hint = data?.code === '42P01' || data?.code === 'PGRST205' || data?.code === 'PGRST202' ? ' Did you run supabase/schema.sql?' : '';
    throw Object.assign(new Error(`Database error: ${data?.message || res.status}.${hint}`), { code: data?.code });
  }
  // Supabase Storage. Returns {status, ok, body}: a Buffer for files, else parsed JSON.
  async function storage(method, path, { body, json, headers = {} } = {}) {
    let res;
    try {
      res = await fetch(`${cfg.url}/storage/v1/${path}`, {
        method,
        headers: { apikey: cfg.key, Authorization: `Bearer ${token}`, ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: json !== undefined ? JSON.stringify(json) : body,
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      throw shown(UNREACHABLE);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const isJson = /json/.test(res.headers.get('content-type') || '');
    let out = buf;
    if (isJson || !res.ok) {
      try {
        out = JSON.parse(buf.toString('utf8') || 'null');
      } catch {
        out = null;
      }
    }
    if (res.status === 401 || /invalidjwt/i.test(String(out?.error))) throw new AuthError('Please sign in again.');
    const missing = res.status === 404 || String(out?.statusCode) === '404';
    if (!res.ok && missing && /bucket/i.test(String(out?.message || out?.error))) throw shown(NEEDS_UPDATE);
    if (!res.ok && !missing) throw res.status >= 500 ? shown(UNREACHABLE) : new Error(`Storage error: ${out?.message || out?.error || res.status}.`);
    return { status: res.status, ok: res.ok, missing, body: out };
  }
  return {
    storage,
    select: (table, params) => call('GET', table, { params }),
    insert: (table, rows) => call('POST', table, { body: rows, prefer: 'return=minimal' }),
    upsert: (table, rows) => call('POST', table, { body: rows, prefer: 'resolution=merge-duplicates,return=minimal' }),
    update: (table, params, patch) => call('PATCH', table, { params, body: patch, prefer: 'return=representation' }),
    remove: (table, params) => call('DELETE', table, { params, prefer: 'return=minimal' }),
    rpc: (fn, args) => call('POST', `rpc/${fn}`, { body: args }),
  };
}

// Every row of a query, 1,000 at a time (Supabase returns at most 1,000 per request).
async function allRows(db, table, params) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const rows = await db.select(table, { ...params, limit: 1000, offset });
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

const eq = (v) => `eq.${v}`;
const cardRow = (uid, c) => ({ user_id: uid, id: c.id, module_id: c.moduleId, q: c.q, a: c.a, due: c.due, iv: c.iv, ease: c.ease, reps: c.reps });
const cardOf = (r) => ({ id: r.id, moduleId: r.module_id, q: r.q, a: r.a, due: r.due, iv: r.iv, ease: r.ease, reps: r.reps });
const BOOK_COLS = 'id,module_id,title,pages,added';
const META_COLS = ',toc,pdf'; // added later: chapters and the reader (see schema.sql)
const bookOf = (r) => {
  const b = { id: r.id, moduleId: r.module_id, title: r.title, pages: r.pages, added: r.added };
  if (Array.isArray(r.toc) && r.toc.length) b.toc = r.toc;
  if (r.pdf) b.pdf = r.pdf;
  return b;
};
const BUCKET = 'books';

// Word document frequencies for a book, kept small: textbook-mode quizzes only
// look at plain words of five letters or more.
export function bookDf(pages) {
  const df = {};
  for (const p of pages) for (const w of new Set(toks(p))) if (w.length >= 5 && /^[a-z]+$/.test(w)) df[w] = (df[w] || 0) + 1;
  return df;
}

export function createSupabaseStore(db, uid) {
  const BATCH = 100; // pages per insert
  // Before the database update (schema.sql) the books table has no toc and
  // pdf columns: read without them, so the rest of the app keeps working.
  let oldTable = false;
  async function selectBooks(params, extra = '') {
    if (!oldTable) {
      try {
        return await db.select('books', { ...params, select: BOOK_COLS + META_COLS + extra });
      } catch (e) {
        if (e.code !== '42703') throw e;
        oldTable = true;
      }
    }
    return db.select('books', { ...params, select: BOOK_COLS + extra });
  }
  const folder = (bookId, v) => `${uid}/${bookId}${v ? '/' + v : ''}`;
  // Every object in a folder of the bucket: [{name, size}]; sub-folders have size null.
  async function list(prefix) {
    const out = [];
    for (let offset = 0; ; offset += 1000) {
      const { body } = await db.storage('POST', `object/list/${BUCKET}`, { json: { prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } } });
      const rows = Array.isArray(body) ? body : [];
      out.push(...rows.map((r) => ({ name: r.name, size: r.id ? Number(r.metadata?.size ?? r.metadata?.contentLength ?? 0) : null })));
      if (rows.length < 1000) return out;
    }
  }
  async function removePaths(paths) {
    for (let i = 0; i < paths.length; i += 1000) await db.storage('DELETE', `object/${BUCKET}`, { json: { prefixes: paths.slice(i, i + 1000) } });
  }
  // All blocks of a book's PDF, every version, except `keep`.
  async function dropBlocks(bookId, keep) {
    for (const v of await list(folder(bookId))) {
      if (v.name === keep) continue;
      if (v.size != null) { await removePaths([`${folder(bookId)}/${v.name}`]); continue; }
      const files = await list(folder(bookId, v.name));
      await removePaths(files.map((f) => `${folder(bookId, v.name)}/${f.name}`));
    }
  }

  const store = {
    kind: 'supabase',
    async getState() {
      const [row] = await db.select('app_state', { select: 'state' });
      return normState(row?.state ?? null);
    },
    async saveState(s) {
      await db.upsert('app_state', { user_id: uid, state: s, updated_at: new Date().toISOString() });
    },

    async getCards() {
      return (await allRows(db, 'cards', { select: '*', order: 'id' })).map(cardOf);
    },
    async upsertCards(cards) {
      if (cards.length) await db.upsert('cards', cards.map((c) => cardRow(uid, c)));
    },
    async deleteCard(id) {
      await db.remove('cards', { id: eq(id) });
    },

    async getBooks() {
      return (await selectBooks({ ready: 'eq.true', order: 'added,title' })).map(bookOf);
    },
    async getBook(id) {
      const [r] = await selectBooks({ id: eq(id) }, ',ready');
      return r ? { ...bookOf(r), ready: r.ready } : null;
    },
    async setBookMeta(id, patch) {
      const row = {};
      for (const k of ['toc', 'pdf']) if (k in patch) row[k] = patch[k] ?? null;
      let r;
      try {
        [r] = await db.update('books', { id: eq(id), ready: 'eq.true', select: BOOK_COLS + META_COLS }, row);
      } catch (e) {
        if (e.code === '42703' || e.code === 'PGRST204') throw shown(NEEDS_UPDATE);
        throw e;
      }
      if (!r) throw new Error('That book is gone.');
      return bookOf(r);
    },

    async putBlock(bookId, v, i, bytes) {
      await db.storage('POST', `object/${BUCKET}/${folder(bookId, v)}/${i}`, { body: bytes, headers: { 'Content-Type': 'application/octet-stream', 'x-upsert': 'true', 'cache-control': 'max-age=31536000' } });
    },
    async getBlock(bookId, v, i) {
      const r = await db.storage('GET', `object/${BUCKET}/${folder(bookId, v)}/${i}`);
      return r.missing || !Buffer.isBuffer(r.body) ? null : r.body;
    },
    async blockSizes(bookId, v) {
      const out = [];
      for (const f of await list(folder(bookId, v))) if (/^\d+$/.test(f.name) && f.size != null) out[Number(f.name)] = f.size;
      return out;
    },
    dropBlocks,
    async createBook(meta) {
      await db.insert('books', { user_id: uid, id: meta.id, module_id: meta.moduleId, title: meta.title, pages: meta.pages, added: meta.added, ready: false });
    },
    async addPages(bookId, from, pages) {
      for (let i = 0; i < pages.length; i += BATCH) {
        await db.upsert('book_pages', pages.slice(i, i + BATCH).map((p, j) => ({ user_id: uid, book_id: bookId, page: from + i + j, body: cleanPage(p) })));
      }
    },
    // df can be passed in when the pages are already at hand; otherwise the
    // pages are read back to count words.
    async finishBook(bookId, df) {
      const rows = await allRows(db, 'book_pages', { select: df ? 'page' : 'page,body', book_id: eq(bookId), order: 'page' });
      const pages = rows.length ? rows[rows.length - 1].page : 0;
      const [r] = await db.update('books', { id: eq(bookId), select: BOOK_COLS }, { ready: true, pages, df: df || bookDf(rows.map((x) => x.body)) });
      if (!r) throw new Error('That book is gone.');
      return bookOf(r);
    },
    async addBook(meta, pages) {
      await store.createBook({ ...meta, pages: pages.length });
      await store.addPages(meta.id, 1, pages);
      return store.finishBook(meta.id, bookDf(pages));
    },
    async deleteBook(id) {
      await db.remove('books', { id: eq(id) });
      await dropBlocks(id, null).catch(() => {}); // a missing bucket (no PDFs yet) is fine
    },

    async getChat(mid) {
      const [row] = await db.select('chats', { select: 'chat', module_id: eq(mid) });
      return Array.isArray(row?.chat) ? row.chat : [];
    },
    async saveChat(mid, chat) {
      await db.upsert('chats', { user_id: uid, module_id: mid, chat });
    },
    async deleteChat(mid) {
      await db.remove('chats', { module_id: eq(mid) });
    },

    async deleteModuleData(mid) {
      await db.remove('cards', { module_id: eq(mid) });
      const gone = await db.select('books', { select: 'id', module_id: eq(mid) });
      await db.remove('books', { module_id: eq(mid) });
      for (const b of gone) await dropBlocks(b.id, null).catch(() => {});
      await store.deleteChat(mid);
    },

    async findPages(moduleId, query, k) {
      if (!toks(query).length) return [];
      const rows = await db.rpc('search_pages', { p_module: moduleId, p_query: String(query).slice(0, 2000), p_k: k });
      return rows.map((r) => ({ bookId: r.book_id, title: r.title, page: r.page, text: r.body, s: r.score }));
    },
    async getPages(book, from, to) {
      const rows = await db.select('book_pages', [
        ['select', 'page,body'],
        ['book_id', eq(book.id)],
        ['page', `gte.${from}`],
        ['page', `lte.${to}`],
        ['order', 'page'],
      ]);
      return rows.map((r) => ({ bookId: book.id, title: book.title, page: r.page, text: r.body }));
    },
    async moduleStats(moduleId) {
      const rows = await db.select('books', { select: 'pages,df', module_id: eq(moduleId), ready: 'eq.true' });
      let N = 0;
      const df = new Map();
      for (const r of rows) {
        N += r.pages;
        for (const [w, n] of Object.entries(r.df || {})) df.set(w, (df.get(w) || 0) + n);
      }
      return { N, df };
    },
  };
  return store;
}
