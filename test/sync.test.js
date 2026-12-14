// Offline use: merging this device's changes with changes made elsewhere,
// laying unsent changes over server data, and the server's version check.
// Run with: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mergeState, applyOps, same } from '../public/sync.js';
import { stateRev, normState, freshState } from '../lib/store.js';
import { createApp } from '../lib/app.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const BASE = {
  v: 1,
  modules: [
    { id: 'math1a', name: 'Mathematics 1A', year: 1, status: 'now' },
    { id: 'stats', name: 'Statistics', year: 2, status: 'todo' },
  ],
  log: { '2026-12-13': 30 },
  mins: { math1a: 100 },
  dates: [{ id: 'date01', moduleId: 'math1a', label: 'Exam', date: '2027-01-20' }],
  week: [45, 45, 45, 45, 30, 120, 60],
  pace: 4,
  read: { math1a: { book: 'book01', page: 10 } },
  plan: { date: '2026-12-14', tasks: [{ key: 'read:math1a', kind: 'read', mid: 'math1a', text: 'Read', min: 30, done: false }, { key: 'cards:math1a', kind: 'cards', mid: 'math1a', text: 'Cards', min: 10, done: false }] },
  prac: { topics: { chain: { n: 10, ok: 7, last: 'yyn' } }, day: '2026-12-14', dayN: 3 },
  chap: {},
  order: {},
};
// A copy of BASE changed by fn.
const edit = (fn) => { const s = clone(BASE); fn(s); return s; };

test('same() ignores the order of object keys', () => {
  assert.ok(same({ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 }));
  assert.ok(!same({ a: 1 }, { a: 2 }));
  assert.ok(!same([1, 2], [2, 1]));
  assert.ok(same({ a: 1, b: undefined }, { a: 1 }));
});

test('a change on one side only is kept', () => {
  const local = edit((s) => { s.pace = 6; });
  const remote = edit((s) => { s.week[5] = 90; });
  const m = mergeState(BASE, local, remote);
  assert.equal(m.pace, 6);
  assert.equal(m.week[5], 90);
  assert.deepEqual(mergeState(BASE, local, BASE), local);
  assert.deepEqual(mergeState(BASE, BASE, remote), remote);
});

test('study minutes logged on both devices are added together', () => {
  // Offline on the phone: 20 more minutes today, 25 on a new day, 20 for maths.
  const local = edit((s) => { s.log['2026-12-13'] += 20; s.log['2026-12-14'] = 25; s.mins.math1a += 20; });
  // Meanwhile on the laptop: 15 more minutes the same day, 40 on the new day, 30 for statistics.
  const remote = edit((s) => { s.log['2026-12-13'] += 15; s.log['2026-12-14'] = 40; s.mins.stats = 30; });
  const m = mergeState(BASE, local, remote);
  assert.deepEqual(m.log, { '2026-12-13': 65, '2026-12-14': 65 });
  assert.deepEqual(m.mins, { math1a: 120, stats: 30 });
});

test('maths practice counts from both devices are added; today’s count starts again on a new day', () => {
  const local = edit((s) => { s.prac.topics.chain.n += 4; s.prac.topics.chain.ok += 3; s.prac.dayN += 4; });
  const remote = edit((s) => { s.prac.topics.chain.n += 2; s.prac.topics.chain.ok += 2; s.prac.dayN += 2; s.prac.topics.limits = { n: 5, ok: 5, last: 'yyyyy' }; });
  const m = mergeState(BASE, local, remote);
  assert.equal(m.prac.topics.chain.n, 16);
  assert.equal(m.prac.topics.chain.ok, 12);
  assert.deepEqual(m.prac.topics.limits, { n: 5, ok: 5, last: 'yyyyy' });
  assert.equal(m.prac.dayN, 9);
  assert.equal(m.prac.day, '2026-12-14');

  // The laptop practised on a later day: that day's count wins.
  const later = edit((s) => { s.prac.day = '2026-12-15'; s.prac.dayN = 2; s.prac.topics.chain.n += 2; });
  const m2 = mergeState(BASE, local, later);
  assert.equal(m2.prac.day, '2026-12-15');
  assert.equal(m2.prac.dayN, 2);
  assert.equal(m2.prac.topics.chain.n, 16);
});

test('lists with ids merge item by item: additions and removals from both sides are kept', () => {
  // Phone: marks maths passed, removes the exam date, adds a module.
  const local = edit((s) => {
    s.modules[0].status = 'done';
    s.modules.push({ id: 'cloud', name: 'Cloud Computing', year: 3, status: 'todo' });
    s.dates = [];
  });
  // Laptop: renames statistics, adds a test date.
  const remote = edit((s) => {
    s.modules[1].name = 'Introduction to Statistics';
    s.dates.push({ id: 'date02', moduleId: 'stats', label: 'Test', date: '2027-01-05' });
  });
  const m = mergeState(BASE, local, remote);
  assert.deepEqual(m.modules.map((x) => [x.id, x.name, x.status]), [
    ['math1a', 'Mathematics 1A', 'done'],
    ['stats', 'Introduction to Statistics', 'todo'],
    ['cloud', 'Cloud Computing', 'todo'],
  ]);
  assert.deepEqual(m.dates.map((d) => d.id), ['date02']);
});

test('today’s plan: tasks ticked on either device stay ticked; a newer day’s plan replaces an older one', () => {
  const local = edit((s) => { s.plan.tasks[0].done = true; });
  const remote = edit((s) => { s.plan.tasks[1].done = true; });
  const m = mergeState(BASE, local, remote);
  assert.deepEqual(m.plan.tasks.map((t) => t.done), [true, true]);

  const tomorrow = edit((s) => { s.plan = { date: '2026-12-15', tasks: [{ key: 'quiz:stats', kind: 'quiz', mid: 'stats', text: 'Quiz', min: 15, done: false }] }; });
  assert.equal(mergeState(BASE, local, tomorrow).plan.date, '2026-12-15');
  assert.equal(mergeState(BASE, tomorrow, local).plan.date, '2026-12-15');
});

test('a setting changed differently on both devices: this device’s choice wins', () => {
  const m = mergeState(BASE, edit((s) => { s.pace = 6; s.week = [60, 60, 60, 60, 60, 60, 60]; }), edit((s) => { s.pace = 2; s.week[0] = 0; }));
  assert.equal(m.pace, 6);
  assert.deepEqual(m.week, [60, 60, 60, 60, 60, 60, 60]);
});

test('the merged state is still a valid state', () => {
  const local = edit((s) => { s.log['2026-12-14'] = 25; s.modules[0].status = 'done'; });
  const remote = edit((s) => { s.mins.stats = 30; s.dates.push({ id: 'date02', moduleId: 'stats', label: 'Test', date: '2027-01-05' }); });
  const m = mergeState(BASE, local, remote);
  assert.deepEqual(normState(m), m);
});

test('unsent card and book changes are laid over fresh server data', () => {
  const server = {
    books: [{ id: 'b1', moduleId: 'math1a' }, { id: 'b2', moduleId: 'stats' }, { id: 'b3', moduleId: 'stats' }],
    cards: [{ id: 'c1', moduleId: 'math1a', q: 'old' }, { id: 'c2', moduleId: 'math1a', q: 'x' }, { id: 'c3', moduleId: 'stats', q: 'y' }],
  };
  const ops = [
    { method: 'PUT', url: '/api/cards/c1', body: { id: 'c1', moduleId: 'math1a', q: 'reviewed' } },
    { method: 'PUT', url: '/api/cards/c9', body: { id: 'c9', moduleId: 'math1a', q: 'new' } },
    { method: 'DELETE', url: '/api/cards/c2' },
    { method: 'DELETE', url: '/api/books/b1' },
    { method: 'DELETE', url: '/api/modules/stats/data' },
    { method: 'DELETE', url: '/api/chat/math1a' },
  ];
  const out = applyOps(server, ops);
  assert.deepEqual(out.cards.map((c) => [c.id, c.q]), [['c1', 'reviewed'], ['c9', 'new']]);
  assert.deepEqual(out.books, []);
  assert.equal(server.cards.length, 3); // the server data itself is untouched
});

test('the state version ignores key order (Postgres reorders keys) and changes with the content', () => {
  const s = freshState();
  const reordered = JSON.parse(JSON.stringify(s, Object.keys(s).sort()));
  assert.equal(stateRev(s), stateRev({ ...reordered, ...s }));
  assert.equal(stateRev(normState(JSON.parse(JSON.stringify(s)))), stateRev(s));
  assert.notEqual(stateRev({ ...s, pace: 5 }), stateRev(s));
});

// ---------- the server ----------
let server, base, dataDir;
const req = (method, url, body) => fetch(base + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'my-teacher-sync-'));
  await new Promise((r) => { server = createApp({ dataDir }).listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server?.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('a save from an outdated version is refused with the current state, so the page can merge', async () => {
  const d = await (await req('GET', '/api/bootstrap')).json();
  assert.equal(typeof d.rev, 'string');

  // The laptop saves first.
  const laptop = clone(d.state);
  laptop.log['2026-12-14'] = 40;
  let r = await req('PUT', '/api/state', { state: laptop, rev: d.rev });
  assert.equal(r.status, 200);
  const { rev: rev2 } = await r.json();
  assert.notEqual(rev2, d.rev);

  // The phone saves changes it made from the older version: refused, with the laptop's state.
  const phone = clone(d.state);
  phone.log['2026-12-14'] = 25;
  r = await req('PUT', '/api/state', { state: phone, rev: d.rev });
  assert.equal(r.status, 409);
  const conflict = await r.json();
  assert.equal(conflict.rev, rev2);
  assert.equal(conflict.state.log['2026-12-14'], 40);

  // It merges and sends again from the current version: accepted, nothing lost.
  const merged = mergeState(d.state, phone, conflict.state);
  r = await req('PUT', '/api/state', { state: merged, rev: conflict.rev });
  assert.equal(r.status, 200);
  const now = await (await req('GET', '/api/bootstrap')).json();
  assert.equal(now.state.log['2026-12-14'], 65);
  assert.equal(now.rev, (await r.json()).rev);
});

test('older pages that send the state on its own still save; a request without a state is refused', async () => {
  const d = await (await req('GET', '/api/bootstrap')).json();
  d.state.pace = 7;
  assert.equal((await req('PUT', '/api/state', d.state)).status, 200);
  assert.equal((await (await req('GET', '/api/bootstrap')).json()).state.pace, 7);
  assert.equal((await req('PUT', '/api/state', { rev: 'x' })).status, 400);
  assert.equal((await (await req('GET', '/api/bootstrap')).json()).state.modules.length, 19); // nothing was reset
});
