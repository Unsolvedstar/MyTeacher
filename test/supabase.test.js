// The online version: sign-in and the whole study flow against a fake
// Supabase (test/fake-supabase.js). Checks that every API call needs a
// signed-in user, that the tokens stay in HttpOnly cookies, that an expired
// token is refreshed, and that the database is queried as that user. The real
// database rules are in supabase/schema.sql.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startFakeSupabase, seen, tables, files, USER, session, opts } from './fake-supabase.js';

let fake, app, base;

const cookiesOf = (res) => res.headers.getSetCookie();
const jar = (setCookies) => setCookies.map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ');
const call = (method, url, { body, cookie } = {}) =>
  fetch(base + url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });

let fakeUrl;
before(async () => {
  process.env.OLLAMA_URL = 'http://127.0.0.1:9'; // no AI here: textbook mode, and never the real Ollama
  ({ url: fakeUrl, server: fake } = await startFakeSupabase());
  const url = fakeUrl;
  const { createApp } = await import('../lib/app.js');
  const { supabaseConfig } = await import('../lib/supabase.js');
  const cfg = supabaseConfig({ SUPABASE_URL: url + '/', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' });
  await new Promise((r) => { app = createApp({ supabase: cfg }).listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${app.address().port}`;
});
after(() => {
  app?.closeAllConnections();
  app?.close();
  fake?.closeAllConnections();
  fake?.close();
});

test('online: the page loads, but the API needs a sign-in', async () => {
  assert.equal((await call('GET', '/')).status, 200);
  for (const [m, u] of [['GET', '/api/bootstrap'], ['PUT', '/api/state'], ['GET', '/api/chat/math1a'], ['POST', '/api/books'], ['GET', '/api/nothing']]) {
    const res = await call(m, u, m === 'GET' ? {} : { body: {} });
    assert.equal(res.status, 401, `${m} ${u}`);
    assert.equal((await res.json()).login, true);
  }
  assert.equal(seen.length, 0);
});

test('online: a wrong password is refused with a plain message', async () => {
  const res = await call('POST', '/api/login', { body: { email: USER.email, password: 'wrong' } });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Wrong email address or password.');
  assert.deepEqual(cookiesOf(res), []);
  assert.equal((await call('POST', '/api/login', { body: { email: '', password: '' } })).status, 400);
});

test('online: signing in keeps the tokens in HttpOnly cookies and queries as that user', async () => {
  const res = await call('POST', '/api/login', { body: { email: USER.email, password: 'right' } });
  assert.equal(res.status, 200);
  const set = cookiesOf(res);
  assert.equal(set.length, 2);
  for (const c of set) assert.match(c, /HttpOnly/i) && assert.match(c, /SameSite=Lax/i);
  const body = JSON.stringify(await res.json());
  assert.doesNotMatch(body, /refresh-|eyJ/); // no token in the response body

  seen.length = 0;
  const d = await (await call('GET', '/api/bootstrap', { cookie: jar(set) })).json();
  assert.equal(d.online, true);
  assert.equal(d.user, USER.email);
  assert.equal(d.state.modules.length, 19); // nothing saved yet: the starting list
  assert.equal(d.ai.available !== undefined, true);
  assert.ok(seen.length >= 3);
  for (const r of seen) {
    assert.match(r.auth, /^Bearer eyJ/);
    assert.equal(r.apikey, 'sb_publishable_test');
  }
  assert.deepEqual([...new Set(seen.map((r) => r.path))].sort(), ['/rest/v1/app_state', '/rest/v1/books', '/rest/v1/cards']);
});

test('online: an expired access token is swapped using the refresh token', async () => {
  opts.loginExp = 30; // runs out in 30 seconds, so the next request refreshes it
  const set = cookiesOf(await call('POST', '/api/login', { body: { email: USER.email, password: 'right' } }));
  opts.loginExp = 3600;
  seen.length = 0;
  const res = await call('GET', '/api/chat/math1a', { cookie: jar(set) });
  assert.equal(res.status, 200);
  const renewed = cookiesOf(res);
  assert.ok(renewed.some((c) => c.startsWith('mt_rt=refresh-refreshed')));
  const claims = JSON.parse(Buffer.from(seen[0].auth.split('.')[1], 'base64url').toString());
  assert.equal(claims.tag, 'refreshed');

  // A refresh token Supabase no longer accepts means signing in again.
  const gone = await call('GET', '/api/bootstrap', { cookie: 'mt_rt=refresh-unknown' });
  assert.equal(gone.status, 401);
});

test('online: a token the database rejects signs the user out', async () => {
  const revoked = session(3600, 'revoked');
  const res = await call('GET', '/api/bootstrap', { cookie: `mt_at=${revoked.access_token}; mt_rt=x` });
  assert.equal(res.status, 401);
  assert.equal((await res.json()).login, true);
  assert.ok(cookiesOf(res).every((c) => /Expires=Thu, 01 Jan 1970/.test(c)));

  const out = await call('POST', '/api/logout', { cookie: `mt_at=${revoked.access_token}` });
  assert.equal(out.status, 200);
  assert.ok(cookiesOf(out).every((c) => /Expires=Thu, 01 Jan 1970/.test(c)));
});

// The same four pages the local tests use.
const PAGES = [
  'Chapter 1 Functions. A function is a rule that assigns each input exactly one output. The domain of a function is the set of allowed inputs. ' +
    'The graph of a function shows every input with its output. A function can be described by a formula, a table or a graph. ' +
    'Many functions in calculus are continuous, which means their graph has no breaks.',
  'Chapter 2 Limits. A limit describes the value a function approaches as the input approaches a point. ' +
    'Continuity at a point requires the limit to equal the value of the function there. When direct substitution gives zero over zero, factorise and cancel first. ' +
    'The derivative is defined using a limit of difference quotients.',
  'Chapter 3 Derivatives. The derivative measures the instantaneous rate of change of a function. ' +
    'The chain rule says the derivative of a composite function is the outer derivative times the inner derivative. ' +
    'The gradient of the tangent line equals the derivative at that point. A composite function is a function applied to the output of another.',
  'Chapter 4 Integrals. An integral adds up infinitely many small pieces to find an area. The integral of a rate of change gives the total change. ' +
    'Continuity on an interval guarantees that the integral exists. The domain matters when a function has a vertical asymptote. ' +
    'The tangent and the gradient connect derivatives with geometry.',
];

test('online: a whole study session works against the database', async () => {
  const cookie = jar(cookiesOf(await call('POST', '/api/login', { body: { email: USER.email, password: 'right' } })));
  const j = async (m, u, body) => {
    const res = await call(m, u, { body, cookie });
    const text = await res.text();
    assert.ok(res.ok, `${m} ${u}: ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  };
  // Progress is saved and comes back.
  const d = await j('GET', '/api/bootstrap');
  d.state.log['2026-12-07'] = 30;
  await j('PUT', '/api/state', d.state);
  await j('PUT', '/api/state', d.state); // a second save updates the same row
  assert.equal(tables.app_state.length, 1);
  assert.equal((await j('GET', '/api/bootstrap')).state.log['2026-12-07'], 30);

  // A book arrives in two batches and is hidden until finished.
  const { book } = await j('POST', '/api/books', { moduleId: 'math1a', title: 'Calc_Notes.pdf', pages: 4 });
  await j('POST', `/api/books/${book.id}/pages`, { from: 1, pages: PAGES.slice(0, 3) });
  assert.equal((await j('GET', '/api/bootstrap')).books.length, 0);
  await j('POST', `/api/books/${book.id}/pages`, { from: 4, pages: PAGES.slice(3) });
  const done = (await j('POST', `/api/books/${book.id}/finish`)).book;
  assert.deepEqual(done, { id: book.id, moduleId: 'math1a', title: 'Calc Notes', pages: 4, added: book.added });
  const stored = tables.books.find((b) => b.id === book.id);
  assert.equal(stored.df.derivative, 2);
  assert.equal(stored.df.integral, 1);
  assert.equal((await j('GET', '/api/bootstrap')).books.length, 1);

  const { hits } = await j('GET', '/api/search?moduleId=math1a&q=chain%20rule');
  assert.equal(hits[0].page, 3);
  assert.match(hits[0].text, /chain rule/);

  const quiz = await j('POST', '/api/quiz', { moduleId: 'math1a', n: 5, source: 'book', bookId: book.id, from: 2, to: 3 });
  assert.ok(quiz.questions.length >= 1, JSON.stringify(quiz));
  for (const q of quiz.questions) assert.ok([2, 3].includes(q.page));
  const random = await j('POST', '/api/quiz', { moduleId: 'math1a', n: 5, source: 'book' });
  assert.ok(random.questions.length >= 1, JSON.stringify(random));

  const { cards } = await j('POST', '/api/cards/generate', { moduleId: 'math1a', topic: 'derivative', source: 'book' });
  assert.ok(cards.length >= 1);
  await j('PUT', `/api/cards/${cards[0].id}`, { ...cards[0], iv: 3, reps: 1 });
  const back = (await j('GET', '/api/bootstrap')).cards.find((c) => c.id === cards[0].id);
  assert.equal(back.iv, 3);
  await j('DELETE', `/api/cards/${cards[0].id}`);

  const evs = (await (await call('POST', '/api/tutor', { body: { moduleId: 'math1a', question: 'What is the chain rule?' }, cookie })).text()).trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(evs.at(-1).type, 'done', JSON.stringify(evs));
  assert.match(evs.find((e) => e.type === 'text').text, /Calc Notes, p\. 3/);
  assert.equal((await j('GET', '/api/chat/math1a')).chat.length, 2);

  // The reader: the PDF goes to Storage in blocks, under the user's own folder.
  const BS = 512 * 1024;
  const pdf = Buffer.alloc(BS + 10, 7);
  const { v } = await j('POST', `/api/books/${book.id}/pdf`, { size: pdf.length });
  const putBlock = (i, ver = v, bytes = pdf) => fetch(`${base}/api/books/${book.id}/pdf/${ver}/${i}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', Cookie: cookie }, body: bytes.subarray(i * BS, (i + 1) * BS) });
  assert.equal((await putBlock(0)).status, 200);
  assert.equal((await call('POST', `/api/books/${book.id}/pdf/${v}/finish`, { body: { size: pdf.length }, cookie })).status, 409);
  assert.equal((await putBlock(1)).status, 200);
  const toc = [{ t: 'Chapter 1', p: 1, d: 0 }, { t: 'Chapter 2', p: 2, d: 0 }];
  const withPdf = (await j('POST', `/api/books/${book.id}/pdf/${v}/finish`, { size: pdf.length, toc })).book;
  assert.deepEqual(withPdf.pdf, { size: pdf.length, bs: BS, v });
  assert.deepEqual([...files.keys()].sort(), [`${USER.id}/${book.id}/${v}/0`, `${USER.id}/${book.id}/${v}/1`]);
  assert.deepEqual((await j('GET', '/api/bootstrap')).books[0].toc, toc);
  const block = await call('GET', `/api/books/${book.id}/pdf/${v}/1`, { cookie });
  assert.ok(Buffer.from(await block.arrayBuffer()).equals(pdf.subarray(BS)));
  assert.equal((await call('GET', `/api/books/${book.id}/pdf/${v}/7`, { cookie })).status, 404);
  assert.equal((await call('GET', `/api/books/${book.id}/pdf/${v}/0`)).status, 401); // signed out
  // A new upload replaces the old blocks.
  const v2 = (await j('POST', `/api/books/${book.id}/pdf`, { size: 5 })).v;
  assert.equal((await putBlock(0, v2, Buffer.from('%PDF!'))).status, 200);
  await j('POST', `/api/books/${book.id}/pdf/${v2}/finish`, { size: 5, toc });
  assert.deepEqual([...files.keys()], [`${USER.id}/${book.id}/${v2}/0`]);
  assert.equal((await j('GET', `/api/books/${book.id}/text?from=3&to=3`)).pages[0].page, 3);

  // Before the database update (no toc and pdf columns) the app still works,
  // and attaching a PDF says what to do.
  opts.oldBooks = true;
  try {
    assert.equal((await j('GET', '/api/bootstrap')).books.length, 1);
    const v3 = (await j('POST', `/api/books/${book.id}/pdf`, { size: 5 })).v;
    await putBlock(0, v3, Buffer.from('%PDF!'));
    const res = await call('POST', `/api/books/${book.id}/pdf/${v3}/finish`, { body: { size: 5, toc }, cookie });
    assert.match((await res.json()).error, /run supabase\/schema\.sql again/);
  } finally {
    opts.oldBooks = false;
  }

  // Removing the module's data takes its book, pages, cards and chat.
  await j('DELETE', '/api/modules/math1a/data');
  assert.equal(files.size, 0); // and the PDF
  assert.equal(tables.books.length, 0);
  assert.equal(tables.book_pages.length, 0);
  assert.equal(tables.chats.length, 0);
  assert.equal(tables.cards.filter((c) => c.module_id === 'math1a').length, 0);
});

test('online: the push script copies local data into the database', async () => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createStore, newId } = await import('../lib/store.js');
  const { restClient, createSupabaseStore } = await import('../lib/supabase.js');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mt-push-'));
  try {
    const local = createStore(dir);
    await local.addBook({ id: newId(), moduleId: 'os', title: 'OSTEP', pages: 4, added: '2026-12-07' }, PAGES);
    await local.upsertCards([{ id: 'card0001', moduleId: 'os', q: 'Q', a: 'A', due: '2026-12-07', iv: 0, ease: 2.5, reps: 0 }]);
    const env = { ...process.env, SUPABASE_URL: fakeUrl, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', MT_PASSWORD: 'right' };
    const run = (await import('node:util')).promisify((await import('node:child_process')).execFile);
    const { stdout } = await run(process.execPath, ['scripts/push-to-supabase.mjs', '--email', USER.email, '--data', dir], { env });
    assert.match(stdout, /OSTEP \(4 pages\)… done/);
    assert.match(stdout, /Flashcards: 1 copied/);
    const again = await run(process.execPath, ['scripts/push-to-supabase.mjs', '--email', USER.email, '--data', dir], { env });
    assert.match(again.stdout, /OSTEP: already online/);
    const online = createSupabaseStore(restClient({ url: fakeUrl, key: 'k' }, session(3600, 'x').access_token), USER.id);
    const [b] = (await online.getBooks()).filter((x) => x.title === 'OSTEP');
    assert.equal(b.pages, 4);
    assert.equal((await online.getPages(b, 2, 3)).length, 2);
    assert.equal((await online.findPages('os', 'integral area', 3))[0].page, 4);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
