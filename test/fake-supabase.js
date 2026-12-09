// A fake Supabase for tests: the Auth endpoints (sign in, refresh, sign out),
// an in-memory stand-in for the database's REST API (PostgREST) and for
// Storage's private "books" bucket, enough for what My Teacher uses. Not a
// test file itself.
import http from 'node:http';

export const seen = []; // database requests: {method, path, auth, apikey}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}.sig`;
export const USER = { id: '11111111-1111-1111-1111-111111111111', email: 'me@example.com' };
export const session = (expIn, tag) => ({
  access_token: jwt({ sub: USER.id, email: USER.email, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + expIn, tag }),
  refresh_token: 'refresh-' + tag,
  token_type: 'bearer',
  expires_in: expIn,
  expires_at: Math.floor(Date.now() / 1000) + expIn,
  user: { id: USER.id, email: USER.email, aud: 'authenticated', role: 'authenticated' },
});
export const opts = { loginExp: 3600, oldBooks: false }; // seconds until a new sign-in's access token runs out; oldBooks: no toc and pdf columns

// A small in-memory stand-in for PostgREST: the query syntax the app uses
// (select, eq/gte/lte filters, order, limit/offset, upsert, PATCH, DELETE).
const KEYS = { app_state: ['user_id'], cards: ['user_id', 'id'], books: ['user_id', 'id'], book_pages: ['user_id', 'book_id', 'page'], chats: ['user_id', 'module_id'] };
export const tables = Object.fromEntries(Object.keys(KEYS).map((t) => [t, []]));
function rest(method, url, body, prefer, uid, send) {
  const name = url.pathname.slice('/rest/v1/'.length);
  if (name === 'rpc/search_pages') {
    const words = body.p_query.toLowerCase().match(/[a-z]{3,}/g) || [];
    const ready = new Map(tables.books.filter((b) => b.user_id === uid && b.ready && b.module_id === body.p_module).map((b) => [b.id, b]));
    const hits = tables.book_pages
      .filter((p) => p.user_id === uid && ready.has(p.book_id))
      .map((p) => ({ book_id: p.book_id, title: ready.get(p.book_id).title, page: p.page, body: p.body, score: words.filter((w) => p.body.toLowerCase().includes(w)).length }))
      .filter((h) => h.score > 0)
      .sort((a, b) => b.score - a.score || a.page - b.page);
    return send(200, hits.slice(0, body.p_k));
  }
  const rows = tables[name];
  if (!rows) return send(404, { code: 'PGRST205', message: `Could not find the table 'public.${name}'` });
  const q = url.searchParams;
  // An older database, from before the toc and pdf columns were added.
  if (opts.oldBooks && name === 'books' && /\b(toc|pdf)\b/.test(`${q.get('select')} ${JSON.stringify(body ?? '')}`)) return send(400, { code: '42703', message: 'column books.toc does not exist' });
  const filters = [...q.entries()].filter(([k]) => !['select', 'order', 'limit', 'offset'].includes(k));
  const match = (r) => r.user_id === uid && filters.every(([k, v]) => {
    const [op, ...rest] = v.split('.');
    const want = rest.join('.');
    const have = r[k];
    if (op === 'eq') return String(have) === want;
    if (op === 'gte') return Number(have) >= Number(want);
    if (op === 'lte') return Number(have) <= Number(want);
    throw new Error('unknown filter ' + v);
  });
  const pick = (r) => (q.get('select') && q.get('select') !== '*' ? Object.fromEntries(q.get('select').split(',').map((c) => [c, r[c]])) : r);
  if (method === 'GET') {
    let out = rows.filter(match);
    for (const col of (q.get('order') || '').split(',').filter(Boolean).reverse()) out.sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0));
    const off = Number(q.get('offset') || 0);
    out = out.slice(off, q.has('limit') ? off + Math.min(1000, Number(q.get('limit'))) : off + 1000);
    return send(200, out.map(pick));
  }
  if (method === 'POST') {
    for (const r of [].concat(body)) {
      if (r.user_id !== uid) return send(403, { code: '42501', message: 'new row violates row-level security policy' });
      const i = rows.findIndex((x) => KEYS[name].every((k) => x[k] === r[k]));
      if (i >= 0 && !prefer.includes('resolution=merge-duplicates')) return send(409, { code: '23505', message: 'duplicate key' });
      if (i >= 0) rows[i] = { ...rows[i], ...r };
      else rows.push({ ...r });
    }
    return send(201, null);
  }
  if (method === 'PATCH') {
    const hit = rows.filter(match);
    for (const r of hit) Object.assign(r, body);
    return send(200, prefer.includes('return=representation') ? hit.map(pick) : null);
  }
  if (method === 'DELETE') {
    const gone = rows.filter(match);
    rows.splice(0, rows.length, ...rows.filter((r) => !gone.includes(r)));
    if (name === 'books') { const keep = tables.book_pages.filter((p) => !gone.some((b) => b.id === p.book_id && b.user_id === p.user_id)); tables.book_pages.splice(0, tables.book_pages.length, ...keep); }
    return send(204, null);
  }
  send(405, {});
}

// Storage: path -> Buffer. Like the real bucket's rule, a user may only touch
// files under a folder named after their user id.
export const files = new Map();
function storage(method, url, raw, uid, send) {
  const sendBytes = (b) => send(200, null, b);
  const own = (p) => p.split('/')[0] === uid;
  let m;
  if ((m = url.pathname.match(/^\/storage\/v1\/object\/list\/books$/)) && method === 'POST') {
    const { prefix, limit = 100, offset = 0 } = JSON.parse(raw.toString() || '{}');
    if (!own(prefix)) return send(200, []);
    const names = new Map();
    for (const [p, b] of files) {
      if (!p.startsWith(prefix + '/')) continue;
      const rest = p.slice(prefix.length + 1), name = rest.split('/')[0];
      names.set(name, rest.includes('/') ? { name, id: null, metadata: null } : { name, id: 'x' + name, metadata: { size: b.length } });
    }
    return send(200, [...names.values()].sort((a, b) => (a.name < b.name ? -1 : 1)).slice(offset, offset + limit));
  }
  if (url.pathname === '/storage/v1/object/books' && method === 'DELETE') {
    const { prefixes } = JSON.parse(raw.toString() || '{}');
    const gone = prefixes.filter((p) => own(p) && files.delete(p));
    return send(200, gone.map((name) => ({ name })));
  }
  if ((m = url.pathname.match(/^\/storage\/v1\/object\/books\/(.+)$/))) {
    const p = decodeURIComponent(m[1]);
    if (!own(p)) return send(400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
    if (method === 'POST') { files.set(p, Buffer.from(raw)); return send(200, { Key: 'books/' + p }); }
    if (method === 'GET') return files.has(p) ? sendBytes(files.get(p)) : send(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
  }
  send(404, { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' });
}

export function startFakeSupabase() {
  const fake = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks), body = raw.toString('utf8');
    const send = (code, o, bytes) => {
      if (bytes) { res.writeHead(code, { 'Content-Type': 'application/octet-stream' }); return res.end(bytes); }
      res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o));
    };
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/auth/v1/token') {
      const b = JSON.parse(body || '{}');
      if (url.searchParams.get('grant_type') === 'password') {
        if (b.password !== 'right') return send(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' });
        return send(200, session(opts.loginExp, 'login'));
      }
      if (b.refresh_token === 'refresh-login') return send(200, session(3600, 'refreshed'));
      return send(400, { code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
    }
    if (url.pathname === '/auth/v1/logout') return send(204, {});
    if (url.pathname.startsWith('/rest/v1/')) {
      const auth = req.headers.authorization || '';
      seen.push({ method: req.method, path: url.pathname, auth, apikey: req.headers.apikey });
      const claims = JSON.parse(Buffer.from(auth.split('.')[1] || '', 'base64url').toString() || '{}');
      if (claims.tag === 'revoked') return send(401, { code: 'PGRST303', message: 'JWT expired' });
      return rest(req.method, url, body ? JSON.parse(body) : undefined, req.headers.prefer || '', claims.sub, send);
    }
    if (url.pathname.startsWith('/storage/v1/')) {
      const auth = req.headers.authorization || '';
      seen.push({ method: req.method, path: url.pathname, auth, apikey: req.headers.apikey });
      const claims = JSON.parse(Buffer.from(auth.split('.')[1] || '', 'base64url').toString() || '{}');
      return storage(req.method, url, raw, claims.sub, send);
    }
    send(404, {});
  });
  return new Promise((r) => fake.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${fake.address().port}`, server: fake })));
}
