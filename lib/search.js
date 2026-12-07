// BM25 keyword search over textbook pages. Each PDF page is one searchable unit,
// so results and citations point at real page numbers.
const STOP = new Set(
  ('the a an and or of to in is are be for on with as by that this it from at was were which can its into than then ' +
    'these those their has have had not but if we you they he she i do does use used using such may also each one two ' +
    'will would there what when where how all any our')
    .split(' '),
);

export const toks = (s) =>
  (String(s).toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length > 1 && !STOP.has(w));

export function buildIndex(pages) {
  const tf = [];
  const df = new Map();
  let total = 0;
  for (const p of pages) {
    const m = new Map();
    const t = toks(p);
    total += t.length;
    for (const w of t) m.set(w, (m.get(w) || 0) + 1);
    tf.push({ m, len: t.length });
    for (const w of m.keys()) df.set(w, (df.get(w) || 0) + 1);
  }
  return { pages, tf, df, avg: total / Math.max(1, pages.length) || 1 };
}

export function search(ix, query, k) {
  const qs = [...new Set(toks(query))];
  const N = ix.pages.length;
  const scored = [];
  ix.tf.forEach((d, i) => {
    let s = 0;
    for (const w of qs) {
      const f = d.m.get(w);
      if (!f) continue;
      const n = ix.df.get(w);
      s += (Math.log(1 + (N - n + 0.5) / (n + 0.5)) * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * d.len) / ix.avg));
    }
    if (s > 0) scored.push({ s, i });
  });
  return scored.sort((a, b) => b.s - a.s).slice(0, k);
}

// A short excerpt of a page around the first query word it contains.
export function snippet(page, query, width = 400) {
  const lo = page.toLowerCase();
  let at = Infinity;
  for (const t of toks(query)) {
    const k = lo.indexOf(t);
    if (k >= 0 && k < at) at = k;
  }
  if (at === Infinity) at = 0;
  const start = Math.max(0, at - 140);
  return (start > 0 ? '…' : '') + page.slice(start, start + width) + (start + width < page.length ? '…' : '');
}
