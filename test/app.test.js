// End-to-end test of the server against a fake Ollama, and with no AI at all.
// Run with: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const calls = [];
let mock, mockUrl, server, base, dataDir;

// A tiny but valid PDF with one line of text per page.
function makePdf(pageTexts) {
  const objs = [];
  const kids = pageTexts.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pageTexts.length} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  pageTexts.forEach((t, i) => {
    // Wrap into short lines: pdf.js skips text that runs off the page.
    const rows = t.match(/.{1,70}(\s|$)/g).map((r) => `(${r.trim()}) Tj 0 -14 Td`).join(' ');
    const stream = `BT /F1 12 Tf 72 720 Td ${rows} ET`;
    objs[4 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`;
    objs[5 + i * 2] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let out = '%PDF-1.4\n';
  const offsets = [];
  for (let i = 1; i < objs.length; i++) {
    offsets[i] = Buffer.byteLength(out);
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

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

// Fake Ollama: model list, capabilities, streaming chat and JSON chat.
function startMock() {
  return new Promise((resolve) => {
    mock = http.createServer(async (req, res) => {
      let body = '';
      for await (const c of req) body += c;
      const json = body ? JSON.parse(body) : {};
      calls.push({ url: req.url, body: json });
      if (req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ models: [{ name: 'nomic-embed-text:latest' }, { name: 'llama3.2:latest' }] }));
      }
      if (req.url === '/api/show') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ capabilities: ['completion'] }));
      }
      if (json.stream) {
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        for (const piece of ['<think>hmm</think>', 'The chain rule ', 'multiplies derivatives ', '[p. 3].'])
          res.write(JSON.stringify({ message: { role: 'assistant', content: piece }, done: false }) + '\n');
        res.write(JSON.stringify({ message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop' }) + '\n');
        return res.end();
      }
      const prompt = JSON.stringify(json.messages);
      const out = prompt.includes('multiple-choice')
        ? { questions: [{ q: 'What does the chain rule differentiate?', options: ['Composite functions', 'Sums', 'Constants', 'Integrals'], answer: 0, why: 'It handles f(g(x)).', page: 3 }] }
        : { cards: [{ q: 'Chain rule?', a: "f'(g(x))g'(x)" }, { q: 'Limit?', a: 'The value approached.' }] };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify(out) }, done: true }));
    });
    mock.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${mock.address().port}`));
  });
}

const req = async (method, url, body, headers = {}) => {
  const isBuf = Buffer.isBuffer(body);
  const res = await fetch(base + url, {
    method,
    headers: body ? { 'Content-Type': isBuf ? 'application/pdf' : 'application/json', ...headers } : headers,
    body: body ? (isBuf ? body : JSON.stringify(body)) : undefined,
  });
  return res;
};
const lines = async (res) => (await res.text()).trim().split('\n').map((l) => JSON.parse(l));

before(async () => {
  mockUrl = await startMock();
  process.env.OLLAMA_URL = mockUrl;
  delete process.env.OLLAMA_MODEL;
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'my-teacher-test-'));
  const { createApp } = await import('../lib/app.js');
  await new Promise((r) => { server = createApp({ dataDir }).listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.close();
  mock?.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('serves the page and starts with the seeded module list', async () => {
  assert.match(await (await req('GET', '/')).text(), /My Teacher/);
  assert.equal((await req('GET', '/vendor/katex/katex.min.js')).status, 200);
  assert.equal((await req('GET', '/vendor/mathjs/math.js')).status, 200);
  assert.equal((await req('GET', '/practice.js')).status, 200);
  const d = await (await req('GET', '/api/bootstrap')).json();
  assert.equal(d.state.modules.length, 19);
  assert.equal(d.state.modules[0].id, 'math1a');
  assert.equal(d.ai.available, true);
  assert.equal(d.ai.model, 'llama3.2:latest'); // embedding models are skipped
  assert.equal(d.ai.vision, false);
});

test('saves state and drops invalid fields', async () => {
  const d = await (await req('GET', '/api/bootstrap')).json();
  d.state.log['2026-12-07'] = 45;
  d.state.log['not-a-date'] = 5;
  d.state.modules.push({ id: '../evil', name: 'x', year: 2 });
  assert.equal((await req('PUT', '/api/state', d.state)).status, 200);
  const again = await (await req('GET', '/api/bootstrap')).json();
  assert.equal(again.state.log['2026-12-07'], 45);
  assert.equal(again.state.log['not-a-date'], undefined);
  assert.equal(again.state.modules.length, 19);
  assert.deepEqual(again.state.week, [45, 45, 45, 45, 30, 120, 60]);

  // Plan settings: dates, week, pace, reading position, today's plan, practice scores.
  Object.assign(again.state, {
    dates: [{ id: 'abc123', moduleId: 'math1a', label: 'Exam', date: '2027-01-20' }, { id: 'abc124', moduleId: 'nope', label: 'Test', date: '2027-01-02' }, { id: 'abc125', moduleId: 'stats', label: 'Test', date: 'soon' }],
    week: [60, 60, 60, 60, 0, 999, -5],
    pace: 99,
    read: { math1a: { book: 'abcdef', page: 12 }, nope: { book: 'abcdef', page: 1 } },
    plan: { date: '2026-12-07', tasks: [{ key: 'read:math1a', kind: 'read', mid: 'math1a', text: 'Read', min: 30, done: true, book: 'abcdef', from: 1, to: 8 }, { key: 'x', kind: 'hack', mid: 'math1a', text: 'x', min: 1 }] },
    prac: { topics: { chain: { n: 4, ok: 9 }, 'bad key': { n: 1, ok: 1 } }, day: '2026-12-07', dayN: 3 },
  });
  assert.equal((await req('PUT', '/api/state', again.state)).status, 200);
  const st = (await (await req('GET', '/api/bootstrap')).json()).state;
  assert.deepEqual(st.dates, [{ id: 'abc123', moduleId: 'math1a', label: 'Exam', date: '2027-01-20' }]);
  assert.deepEqual(st.week, [60, 60, 60, 60, 0, 600, 0]);
  assert.equal(st.pace, 30);
  assert.deepEqual(st.read, { math1a: { book: 'abcdef', page: 12 } });
  assert.deepEqual(st.plan.tasks.map((t) => t.kind), ['read']);
  assert.equal(st.plan.tasks[0].done, true);
  assert.deepEqual(st.prac.topics, { chain: { n: 4, ok: 4, last: '' } });
});

let bookId;
test('adds a textbook in batches of pages and searches it', async () => {
  // The browser reads the PDF with pdf.js; the server copy of pdf.js reads it the same way.
  const { extractPages } = await import('../lib/pdf.js');
  const pages = await extractPages(makePdf(PAGES));
  assert.equal(pages.length, 4);
  assert.match(pages[2], /chain rule/);

  const { book } = await (await req('POST', '/api/books', { moduleId: 'math1a', title: 'Calculus_Notes.pdf', pages: 4 })).json();
  assert.equal(book.title, 'Calculus Notes');
  bookId = book.id;
  assert.equal((await req('POST', `/api/books/${bookId}/pages`, { from: 1, pages: pages.slice(0, 2) })).status, 200);
  // Hidden until it is finished.
  assert.equal((await (await req('GET', '/api/bootstrap')).json()).books.length, 0);
  assert.equal((await req('POST', `/api/books/${bookId}/pages`, { from: 4, pages: pages.slice(2) })).status, 400); // past the last page
  assert.equal((await req('POST', `/api/books/${bookId}/pages`, { from: 3, pages: pages.slice(2) })).status, 200);
  const done = await (await req('POST', `/api/books/${bookId}/finish`)).json();
  assert.equal(done.book.pages, 4);
  assert.equal((await req('POST', `/api/books/${bookId}/finish`)).status, 409);
  assert.deepEqual((await (await req('GET', '/api/bootstrap')).json()).books.map((b) => b.title), ['Calculus Notes']);

  const { hits } = await (await req('GET', '/api/search?moduleId=math1a&q=chain%20rule')).json();
  assert.equal(hits[0].page, 3);
  assert.equal(hits[0].title, 'Calculus Notes');
  assert.equal((await req('POST', '/api/books', { moduleId: 'math1a', title: 'x', pages: 0 })).status, 400);
  assert.equal((await req('GET', '/vendor/pdfjs/pdf.min.mjs')).status, 200);
});

test('the reader: a PDF is kept in blocks with its table of contents, and pages can be read as text', async () => {
  const BS = 512 * 1024;
  const pdf = Buffer.alloc(BS * 2 + 1000);
  for (let i = 0; i < pdf.length; i++) pdf[i] = (i * 7) % 251;
  const { v, bs } = await (await req('POST', `/api/books/${bookId}/pdf`, { size: pdf.length })).json();
  assert.equal(bs, BS);
  assert.equal((await req('POST', `/api/books/${bookId}/pdf`, { size: 0 })).status, 400);
  const put = (i, ver = v, bytes = pdf) => req('PUT', `/api/books/${bookId}/pdf/${ver}/${i}`, bytes.subarray(i * BS, (i + 1) * BS), { 'Content-Type': 'application/octet-stream' });
  for (const i of [0, 1]) assert.equal((await put(i)).status, 200);
  // Not every block has arrived yet.
  const toc = [{ t: 'Chapter 1 Functions', p: 1, d: 0 }, { t: 'Chapter 3 Derivatives', p: 3, d: 0 }, { t: 'Beyond the end', p: 99, d: 0 }, { t: '', p: 2, d: 0 }];
  assert.equal((await req('POST', `/api/books/${bookId}/pdf/${v}/finish`, { size: pdf.length, toc })).status, 409);
  assert.equal((await put(2)).status, 200);
  assert.equal((await put(9999)).status, 400);
  const { book } = await (await req('POST', `/api/books/${bookId}/pdf/${v}/finish`, { size: pdf.length, toc })).json();
  assert.deepEqual(book.pdf, { size: pdf.length, bs: BS, v });
  assert.deepEqual(book.toc.map((x) => x.p), [1, 3]); // entries past the last page or without a title are dropped
  const res = await req('GET', `/api/books/${bookId}/pdf/${v}/1`);
  assert.match(res.headers.get('cache-control'), /immutable/);
  assert.ok(Buffer.from(await res.arrayBuffer()).equals(pdf.subarray(BS, 2 * BS)));
  assert.deepEqual((await (await req('GET', '/api/bootstrap')).json()).books[0].toc, book.toc);

  // Attaching again replaces the earlier upload.
  const small = Buffer.from('%PDF-1.4 small');
  const v2 = (await (await req('POST', `/api/books/${bookId}/pdf`, { size: small.length })).json()).v;
  assert.equal((await put(0, v2, small)).status, 200);
  assert.equal((await req('POST', `/api/books/${bookId}/pdf/${v2}/finish`, { size: small.length, toc })).status, 200);
  assert.equal((await req('GET', `/api/books/${bookId}/pdf/${v}/0`)).status, 404);
  assert.equal((await (await req('GET', `/api/books/${bookId}/pdf/${v2}/0`)).text()), '%PDF-1.4 small');

  // Text of a few pages, for books without a PDF.
  const { pages } = await (await req('GET', `/api/books/${bookId}/text?from=2&to=3`)).json();
  assert.deepEqual(pages.map((p) => p.page), [2, 3]);
  assert.match(pages[1].text, /chain rule/);
  assert.equal((await req('GET', '/api/books/zzzzzz/text')).status, 404);

  // Chapters in the plan and the reading order are kept in the state, checked.
  const st = (await (await req('GET', '/api/bootstrap')).json()).state;
  st.chap = { [bookId]: [1, 3, 3, 'x', -2], '../x': [1] };
  st.order = { math1a: [bookId, 'bad id!'], nope: [bookId] };
  assert.equal((await req('PUT', '/api/state', st)).status, 200);
  const st2 = (await (await req('GET', '/api/bootstrap')).json()).state;
  assert.deepEqual(st2.chap, { [bookId]: [1, 3] });
  assert.deepEqual(st2.order, { math1a: [bookId] });
});

test('tutor: asked from the reader, the page on screen goes to the AI first', async () => {
  calls.length = 0;
  await lines(await req('POST', '/api/tutor', { moduleId: 'math1a', question: 'Explain this page', at: { bookId, page: 4 } }));
  const sent = JSON.stringify(calls.find((c) => c.body.stream).body.messages.at(-1).content);
  assert.match(sent, /Calculus Notes, p\. 4\]\\nChapter 4 Integrals/);
  await req('DELETE', '/api/chat/math1a');
});

test('tutor streams a local AI answer grounded in the textbook and saves the chat', async () => {
  calls.length = 0;
  const evs = await lines(await req('POST', '/api/tutor', { moduleId: 'math1a', question: 'Explain the chain rule' }));
  assert.equal(evs[0].type, 'sources');
  assert.ok(evs[0].sources.some((s) => s.includes('p. 3')));
  assert.equal(evs.filter((e) => e.type === 'text').map((e) => e.text).join(''), 'The chain rule multiplies derivatives [p. 3].');
  assert.equal(evs.at(-1).type, 'done');

  const call = calls.find((c) => c.url === '/api/chat');
  assert.equal(call.body.model, 'llama3.2:latest');
  assert.equal(call.body.messages[0].role, 'system');
  assert.match(call.body.messages[0].content, /Mathematics 1A/);
  assert.match(call.body.messages.at(-1).content, /Chapter 3 Derivatives/);

  const { chat } = await (await req('GET', '/api/chat/math1a')).json();
  assert.equal(chat.length, 2);
  assert.equal(chat[1].text, 'The chain rule multiplies derivatives [p. 3].');

  // A follow-up sends the earlier turns back.
  calls.length = 0;
  await lines(await req('POST', '/api/tutor', { moduleId: 'math1a', question: 'And for sin(x^2)?' }));
  const msgs = calls.find((c) => c.url === '/api/chat').body.messages;
  assert.deepEqual(msgs.map((m) => m.role), ['system', 'user', 'assistant', 'user']);
});

test('writes a quiz with the local AI using a JSON schema', async () => {
  calls.length = 0;
  const { questions } = await (await req('POST', '/api/quiz', { moduleId: 'math1a', topic: 'chain rule', n: 5, source: 'ai' })).json();
  assert.equal(questions.length, 1);
  assert.equal(questions[0].options[questions[0].answer], 'Composite functions');
  assert.equal(calls.find((c) => c.url === '/api/chat').body.format.type, 'object');
});

test('textbook mode works with no AI at all', async () => {
  process.env.OLLAMA_URL = 'http://127.0.0.1:9'; // nothing listens here
  try {
    const st = await (await req('GET', '/api/ai')).json();
    assert.equal(st.available, false);
    assert.equal(st.reason, 'not-running');

    const evs = await lines(await req('POST', '/api/tutor', { moduleId: 'math1a', question: 'What is the chain rule?' }));
    const text = evs.filter((e) => e.type === 'text').map((e) => e.text).join('');
    assert.match(text, /Calculus Notes, p\. 3/);
    assert.match(text, /chain rule/);
    assert.equal(evs.at(-1).type, 'done');

    const quiz = await (await req('POST', '/api/quiz', { moduleId: 'math1a', topic: '', n: 5, source: 'book' })).json();
    assert.ok(quiz.questions.length >= 2, JSON.stringify(quiz));
    for (const q of quiz.questions) {
      assert.match(q.q, /_____/);
      assert.equal(q.options.length, 4);
      assert.equal(new Set(q.options).size, 4);
      // The right option fills the blank to give back the book's sentence.
      const sentence = q.why.slice(q.why.indexOf('“') + 1, -1).toLowerCase();
      assert.ok(sentence.includes(q.options[q.answer]), JSON.stringify(q));
    }

    // A quiz on the pages just read only uses those pages.
    const ranged = await (await req('POST', '/api/quiz', { moduleId: 'math1a', n: 5, source: 'book', bookId, from: 2, to: 3 })).json();
    assert.ok(ranged.questions.length >= 1, JSON.stringify(ranged));
    for (const q of ranged.questions) assert.ok([2, 3].includes(q.page), JSON.stringify(q));

    // Asking the AI while it is off falls back to the textbook, with a note.
    const viaAi = await (await req('POST', '/api/quiz', { moduleId: 'math1a', topic: 'derivative', n: 5, source: 'ai' })).json();
    assert.ok(viaAi.questions.length >= 1);
    assert.match(viaAi.note, /textbook instead/);

    const { cards } = await (await req('POST', '/api/cards/generate', { moduleId: 'math1a', topic: '', source: 'book' })).json();
    assert.ok(cards.length >= 3, JSON.stringify(cards));
    assert.ok(cards.some((c) => /^What (is|are) /.test(c.q)), 'expected definition cards');
    await Promise.all(cards.map((c) => req('DELETE', '/api/cards/' + c.id)));
  } finally {
    process.env.OLLAMA_URL = mockUrl;
  }
});

test('writes and stores flashcards, then removes module data', async () => {
  const { cards } = await (await req('POST', '/api/cards/generate', { moduleId: 'math1a', topic: '', source: 'ai' })).json();
  assert.equal(cards.length, 2);
  const mine = { id: 'abcd1234', moduleId: 'math1a', q: 'Q', a: 'A', due: '2026-12-07' };
  assert.equal((await req('PUT', '/api/cards/abcd1234', mine)).status, 200);
  let d = await (await req('GET', '/api/bootstrap')).json();
  assert.equal(d.cards.length, 3);
  assert.equal((await req('DELETE', '/api/modules/math1a/data')).status, 200);
  d = await (await req('GET', '/api/bootstrap')).json();
  assert.equal(d.cards.length, 0);
  assert.equal(d.books.length, 0);
  await assert.rejects(fs.access(path.join(dataDir, 'books', `${bookId}.json`)));
  await assert.rejects(fs.access(path.join(dataDir, 'files', bookId))); // the PDF blocks too
});

test('rejects bad input', async () => {
  assert.equal((await req('POST', '/api/tutor', { moduleId: 'nope', question: 'x' })).status, 404);
  assert.equal((await req('GET', '/api/chat/..%2F..%2Fetc')).status, 400);
  assert.equal((await req('PUT', '/api/cards/abcd9999', { moduleId: 'math1a', q: '', a: 'x' })).status, 400);
});

test('repairs LaTeX backslashes that JSON turned into control characters', async () => {
  const { repairLatex } = await import('../lib/ai.js');
  // What a small model sends: "\\lim" escaped properly, but "\to", "\frac",
  // "\neq" and "\beta" with single backslashes, which JSON reads as control characters.
  const parsed = JSON.parse(String.raw`{"a":"$\\lim_{x \to a} \frac{1}{x} \neq \beta$ line one\nline two"}`);
  assert.equal(parsed.a.includes('\t'), true);
  assert.equal(repairLatex(parsed).a, String.raw`$\lim_{x \to a} \frac{1}{x} \neq \beta$ line one` + '\nline two');
});
