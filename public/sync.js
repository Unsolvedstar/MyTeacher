// Offline use, browser side (app.js loads this).
// - localStore(): the data last loaded, kept on this device in IndexedDB, so
//   the app opens with no connection, plus changes waiting to be sent.
// - mergeState(): this device's changes combined with changes made elsewhere
//   since (another device, or this one while offline), so neither is lost.
// - applyOps(): changes still waiting to be sent, laid over fresh server data.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const keysOf = (o) => Object.keys(o).filter((k) => o[k] !== undefined);

// Deep equality that ignores the order of object keys.
export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isObj(a) && isObj(b)) {
    const ka = keysOf(a);
    return ka.length === keysOf(b).length && ka.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
  }
  return false;
}

// Totals that each device adds to: when both added, both additions count.
const ADD = [/^log\.[^.]+$/, /^mins\.[^.]+$/, /^prac\.topics\.[^.]+\.(n|ok)$/];

// base: the state both sides started from; local: this device's; remote: the server's now.
export function mergeState(base, local, remote) {
  return merge(base, local, remote, '');
}

function merge(b, l, r, path) {
  if (same(l, r)) return l;
  if (same(l, b)) return r; // only the other side changed it
  if (same(r, b)) return l; // only this device changed it
  // Both changed it.
  if (typeof l === 'number' && typeof r === 'number' && ADD.some((re) => re.test(path))) return l + r - (typeof b === 'number' ? b : 0);
  // Today's plan: the newer day's plan, never a mix of two days.
  if (path === 'plan' && isObj(l) && isObj(r) && l.date !== r.date) return l.date > r.date ? l : r;
  if (isObj(l) && isObj(r)) {
    const bo = isObj(b) ? b : {}, out = {};
    for (const k of new Set([...keysOf(l), ...keysOf(r)])) {
      const v = merge(bo[k], l[k], r[k], path ? `${path}.${k}` : k);
      if (v !== undefined) out[k] = v;
    }
    // Maths problems done today: a count that starts again each day.
    if (path === 'prac') {
      if (l.day !== r.day) Object.assign(out, l.day > r.day ? { day: l.day, dayN: l.dayN } : { day: r.day, dayN: r.dayN });
      else out.dayN = (l.dayN || 0) + (r.dayN || 0) - (bo.day === l.day ? bo.dayN || 0 : 0);
    }
    return out;
  }
  // Lists of things with an id (modules, test dates, plan tasks): item by item.
  const key = Array.isArray(l) && Array.isArray(r) && listKey([...l, ...r, ...(Array.isArray(b) ? b : [])]);
  if (key) return mergeList(b, l, r, path, key);
  return l; // a setting both changed: this device's choice wins
}

function listKey(items) {
  for (const k of ['id', 'key']) if (items.length && items.every((x) => isObj(x) && typeof x[k] === 'string')) return k;
  return null;
}
function mergeList(b, l, r, path, key) {
  const byKey = (a) => new Map((Array.isArray(a) ? a : []).map((x) => [x[key], x]));
  const B = byKey(b), L = byKey(l), R = byKey(r), out = [];
  // This device's order, then what the other side added.
  for (const k of new Set([...L.keys(), ...R.keys()])) {
    const v = merge(B.get(k), L.get(k), R.get(k), `${path}[]`);
    if (v !== undefined) out.push(v);
  }
  return out;
}

// Server data with the changes still waiting to be sent laid over it.
// ops: [{method, url, body}], oldest first.
export function applyOps({ books, cards }, ops) {
  books = [...books];
  cards = [...cards];
  for (const o of ops) {
    let m;
    if ((m = o.url.match(/^\/api\/cards\/([^/]+)$/))) {
      const i = cards.findIndex((c) => c.id === m[1]);
      if (o.method === 'DELETE') { if (i >= 0) cards.splice(i, 1); }
      else if (i >= 0) cards[i] = o.body;
      else cards.push(o.body);
    } else if ((m = o.url.match(/^\/api\/books\/([^/]+)$/)) && o.method === 'DELETE') {
      books = books.filter((x) => x.id !== m[1]);
    } else if ((m = o.url.match(/^\/api\/modules\/([^/]+)\/data$/))) {
      cards = cards.filter((c) => c.moduleId !== m[1]);
      books = books.filter((x) => x.moduleId !== m[1]);
    }
  }
  return { books, cards };
}

// A key-value store in IndexedDB. Each call rejects where IndexedDB is
// missing or blocked (some private windows); callers carry on without it.
export function localStore(name = 'my-teacher') {
  let db = null;
  const open = () =>
    (db ??= new Promise((ok, no) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    }));
  const run = (mode, fn) =>
    open().then(
      (d) =>
        new Promise((ok, no) => {
          const tx = d.transaction('kv', mode), req = fn(tx.objectStore('kv'));
          tx.oncomplete = () => ok(req.result);
          tx.onerror = tx.onabort = () => no(tx.error);
        }),
    );
  return {
    get: (k) => run('readonly', (s) => s.get(k)),
    set: (k, v) => run('readwrite', (s) => s.put(v, k)),
    // Every key that starts with prefix.
    delPrefix: (prefix) => run('readwrite', (s) => s.delete(IDBKeyRange.bound(prefix, prefix + '￿'))),
    clear: () => run('readwrite', (s) => s.clear()),
  };
}
