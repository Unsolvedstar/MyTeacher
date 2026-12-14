// HTTP API and static files for My Teacher.
//
// Two ways to store data:
//   createApp({ dataDir })   JSON files on this computer, no sign-in (the default)
//   createApp({ supabase })  Supabase, with email sign-in (the online version)
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore, normState, normCard, normToc, newId, localDate, stateRev, MODULE_ID, ITEM_ID, PDF_BLOCK, MAX_PDF } from './store.js';
import { AuthError } from './supabase.js';
import { authRoutes, endSession } from './auth.js';
import { snippet } from './search.js';
import { tutorAnswer, writeQuiz, writeCards, friendlyError, aiStatus } from './ai.js';
import { textbookQuiz, textbookCards, textbookAnswer } from './offline.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const MAX_BOOK_PAGES = 20000;

export function createApp({ dataDir, supabase } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Locally Express serves the page; on Vercel the public folder is served
  // directly and this line is skipped.
  app.use(express.static(path.join(ROOT, 'public')));

  const json = express.json({ limit: '30mb' });
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

  if (supabase) {
    authRoutes(app, supabase, { json, wrap, bad });
  } else if (dataDir) {
    const store = createStore(dataDir);
    app.use('/api', (req, res, next) => {
      req.store = store;
      next();
    });
  } else {
    app.use('/api', (req, res) => bad(res, 'My Teacher has nowhere to keep data. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (see README).', 500));
  }

  async function getModule(store, id) {
    if (!MODULE_ID.test(String(id))) return null;
    return (await store.getState()).modules.find((m) => m.id === id) || null;
  }
  const moduleBooks = async (store, moduleId) => (await store.getBooks()).filter((b) => b.moduleId === moduleId);

  // A run of consecutive pages from a random spot in a random book of the module.
  async function randomPages(store, moduleId, k) {
    const books = await moduleBooks(store, moduleId);
    if (!books.length) return [];
    const b = books[Math.floor(Math.random() * books.length)];
    const long = (p) => p.text.length > 300;
    const start = 1 + Math.floor(b.pages * 0.05 + Math.random() * b.pages * 0.85);
    let out = (await store.getPages(b, start, start + k * 3)).filter(long);
    // Near the end of the book: carry on from the start.
    if (out.length < k) out = out.concat((await store.getPages(b, 1, k * 3)).filter(long));
    return out.slice(0, k);
  }

  // Pages to study from: a page range the student just read, matches for the
  // topic, or a random section. Each page is {bookId, title, page, text}.
  async function studyPages(store, moduleId, topic, k, range) {
    if (range) {
      const b = (await moduleBooks(store, moduleId)).find((x) => x.id === range.bookId);
      if (b) {
        const out = (await store.getPages(b, range.from, range.to)).filter((p) => p.text.length > 200).slice(0, k);
        if (out.length) return out;
      }
    }
    return topic ? store.findPages(moduleId, topic, k) : randomPages(store, moduleId, k);
  }
  // {bookId, from, to} from a request, or null.
  function rangeOf(body) {
    const from = Number(body?.from), to = Number(body?.to);
    if (!ITEM_ID.test(String(body?.bookId)) || !Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) return null;
    return { bookId: String(body.bookId), from, to: Math.min(to, from + 40) };
  }

  const passages = (picks, len = 2000) => picks.map((p) => `[${p.title}, p. ${p.page}]\n${p.text.slice(0, len)}`).join('\n\n---\n\n');
  const sourcesOf = (picks) => picks.map((p) => `${p.title} p. ${p.page}`);

  // ---------- state ----------
  app.get('/api/bootstrap', wrap(async (req, res) => {
    const store = req.store;
    const [state, books, cards] = await Promise.all([store.getState(), store.getBooks(), store.getCards()]);
    res.json({ state, rev: stateRev(state), books, cards, ai: await aiStatus({ fresh: true }), online: store.kind === 'supabase', user: req.user?.email || null });
  }));

  app.get('/api/ai', wrap(async (req, res) => res.json(await aiStatus({ fresh: true }))));

  // The page sends {state, rev}: rev is the version its changes started from.
  // If the state changed since (on another device, or while this one was
  // offline), nothing is saved: the answer is 409 with the current state and
  // version, and the page merges its changes into that and sends it again.
  // A state sent on its own (an older page) is saved as it is.
  app.put('/api/state', json, wrap(async (req, res) => {
    const body = req.body || {};
    const sent = Array.isArray(body.modules) ? { state: body } : body;
    if (!Array.isArray(sent.state?.modules)) return bad(res, 'Send the state as {state, rev}.');
    if (typeof sent.rev === 'string') {
      const cur = await req.store.getState();
      const rev = stateRev(cur);
      if (rev !== sent.rev) return res.status(409).json({ error: 'Your study data changed on another device.', state: cur, rev });
    }
    const state = normState(sent.state);
    await req.store.saveState(state);
    res.json({ ok: true, rev: stateRev(state) });
  }));

  // Remove everything that belongs to a module (cards, books, chat).
  app.delete('/api/modules/:id/data', wrap(async (req, res) => {
    const id = req.params.id;
    if (!MODULE_ID.test(id)) return bad(res, 'Bad module id.');
    await req.store.deleteModuleData(id);
    res.json({ ok: true });
  }));

  // ---------- flashcards ----------
  app.put('/api/cards/:id', json, wrap(async (req, res) => {
    const card = normCard({ ...req.body, id: req.params.id });
    if (!card) return bad(res, 'That card is missing a front, a back or a module.');
    await req.store.upsertCards([card]);
    res.json({ card });
  }));

  app.delete('/api/cards/:id', wrap(async (req, res) => {
    if (!ITEM_ID.test(req.params.id)) return bad(res, 'Bad card id.');
    await req.store.deleteCard(req.params.id);
    res.json({ ok: true });
  }));

  // source: "ai" (local model) or "book" (built from textbook sentences, no AI).
  app.post('/api/cards/generate', json, wrap(async (req, res) => {
    const store = req.store;
    const m = await getModule(store, req.body?.moduleId);
    if (!m) return bad(res, 'Unknown module.', 404);
    const topic = String(req.body.topic || '').slice(0, 200).trim();
    const hasBooks = (await moduleBooks(store, m.id)).length > 0;
    let made, note;
    if (req.body.source === 'ai') {
      try {
        made = await writeCards({ moduleName: m.name, topic, passages: passages(await studyPages(store, m.id, topic, 3)) });
      } catch (err) {
        if (!hasBooks) return res.status(502).json({ error: friendlyError(err) });
        note = `${friendlyError(err)} These cards were built from your textbook instead.`;
      }
    }
    if (!made) {
      if (!hasBooks) return bad(res, 'Add a textbook in the Textbooks tab first: cards are built from its text.');
      made = textbookCards(await store.moduleStats(m.id), await studyPages(store, m.id, topic, 12), 10);
      if (!made.length) return bad(res, 'Couldn’t find enough clear sentences there. Try another topic, or leave it blank.');
    }
    const cards = made
      .map((c) => normCard({ id: newId(), moduleId: m.id, q: c.q, a: c.a, due: localDate(), iv: 0, ease: 2.5, reps: 0 }))
      .filter(Boolean);
    await store.upsertCards(cards);
    res.json({ cards, note });
  }));

  // ---------- quiz ----------
  app.post('/api/quiz', json, wrap(async (req, res) => {
    const store = req.store;
    const m = await getModule(store, req.body?.moduleId);
    if (!m) return bad(res, 'Unknown module.', 404);
    const topic = String(req.body.topic || '').slice(0, 200).trim();
    const n = [5, 8, 12].includes(Number(req.body.n)) ? Number(req.body.n) : 5;
    const hasBooks = (await moduleBooks(store, m.id)).length > 0;
    const range = rangeOf(req.body);
    let note;
    if (req.body.source === 'ai') {
      try {
        return res.json({ questions: await writeQuiz({ moduleName: m.name, topic, n, passages: passages(await studyPages(store, m.id, topic, 4, range)) }) });
      } catch (err) {
        if (!hasBooks) return res.status(502).json({ error: friendlyError(err) });
        note = `${friendlyError(err)} This quiz was built from your textbook instead.`;
      }
    }
    if (!hasBooks) return bad(res, 'Add a textbook in the Textbooks tab first: questions are built from its text.');
    const questions = textbookQuiz(await store.moduleStats(m.id), await studyPages(store, m.id, topic, 15, range), n);
    if (!questions.length) return bad(res, 'Couldn’t find enough clear sentences there. Try another topic, or leave it blank.');
    res.json({ questions, note });
  }));

  // ---------- textbooks ----------
  // The browser reads the PDF itself and sends the text in batches of pages:
  //   POST /api/books {moduleId, title, pages}    -> {book}, hidden until finished
  //   POST /api/books/:id/pages {from, pages: []} once per batch
  //   POST /api/books/:id/finish                  -> {book}
  // Batches keep each request small enough for Vercel (4.5 MB at most).
  app.post('/api/books', json, wrap(async (req, res) => {
    const m = await getModule(req.store, req.body?.moduleId);
    if (!m) return bad(res, 'Unknown module.', 404);
    const pages = Number(req.body.pages);
    if (!Number.isInteger(pages) || pages < 1 || pages > MAX_BOOK_PAGES) return bad(res, `A book can have 1 to ${MAX_BOOK_PAGES} pages.`);
    const title =
      String(req.body.title || '')
        .replace(/\.pdf$/i, '')
        .replace(/_+/g, ' ')
        .trim()
        .slice(0, 90) || 'Textbook';
    const book = { id: newId(), moduleId: m.id, title, pages, added: localDate() };
    await req.store.createBook(book);
    res.json({ book });
  }));

  async function pendingBook(req, res) {
    if (!ITEM_ID.test(req.params.id)) return bad(res, 'Bad book id.');
    const book = await req.store.getBook(req.params.id);
    if (!book || book.ready !== false) return bad(res, 'That upload has finished or was cancelled. Add the book again.', 409);
    return book;
  }

  app.post('/api/books/:id/pages', express.json({ limit: '4mb' }), wrap(async (req, res) => {
    const book = await pendingBook(req, res);
    if (!book) return;
    const from = Number(req.body?.from);
    const pages = req.body?.pages;
    if (!Number.isInteger(from) || from < 1 || !Array.isArray(pages) || !pages.length || pages.length > 1000 || from + pages.length - 1 > book.pages || pages.some((p) => typeof p !== 'string'))
      return bad(res, 'Those pages don’t fit this book.');
    await req.store.addPages(book.id, from, pages);
    res.json({ ok: true });
  }));

  app.post('/api/books/:id/finish', wrap(async (req, res) => {
    const book = await pendingBook(req, res);
    if (!book) return;
    res.json({ book: await req.store.finishBook(book.id) });
  }));

  app.delete('/api/books/:id', wrap(async (req, res) => {
    if (!ITEM_ID.test(req.params.id)) return bad(res, 'Bad book id.');
    await req.store.deleteBook(req.params.id);
    res.json({ ok: true });
  }));

  // ---------- the reader ----------
  // A finished book of this user, or null after sending an error.
  async function readyBook(req, res) {
    if (!ITEM_ID.test(req.params.id)) return bad(res, 'Bad book id.');
    const book = await req.store.getBook(req.params.id);
    if (!book || book.ready === false) return bad(res, 'That book is gone. Refresh the page.', 404);
    return book;
  }

  // The text of a few pages, for reading a book that has no PDF attached.
  app.get('/api/books/:id/text', wrap(async (req, res) => {
    const book = await readyBook(req, res);
    if (!book) return;
    const from = Math.max(1, Math.min(book.pages, Number(req.query.from) || 1));
    const to = Math.max(from, Math.min(book.pages, Number(req.query.to) || from, from + 9));
    res.json({ pages: (await req.store.getPages(book, from, to)).map((p) => ({ page: p.page, text: p.text })) });
  }));

  // The PDF of a book is uploaded in blocks of PDF_BLOCK bytes (each request
  // stays well under Vercel's 4.5 MB limit), then read back block by block:
  //   POST /api/books/:id/pdf {size}            -> {v, bs}: a new upload version
  //   PUT  /api/books/:id/pdf/:v/:i             one block (application/octet-stream)
  //   POST /api/books/:id/pdf/:v/finish {size, toc} -> {book}, once every block is in
  //   GET  /api/books/:id/pdf/:v/:i             one block, for the reader
  const blockOf = (req) => {
    const i = Number(req.params.i);
    return ITEM_ID.test(req.params.id) && ITEM_ID.test(req.params.v) && Number.isInteger(i) && i >= 0 && i < Math.ceil(MAX_PDF / PDF_BLOCK) ? i : -1;
  };
  const sizeOf = (body) => {
    const n = Number(body?.size);
    return Number.isInteger(n) && n >= 1 && n <= MAX_PDF ? n : 0;
  };

  app.post('/api/books/:id/pdf', json, wrap(async (req, res) => {
    const book = await readyBook(req, res);
    if (!book) return;
    if (!sizeOf(req.body)) return bad(res, `A PDF can be up to ${MAX_PDF / 1024 / 1024} MB.`);
    res.json({ v: newId(), bs: PDF_BLOCK });
  }));

  app.put('/api/books/:id/pdf/:v/:i', express.raw({ type: 'application/octet-stream', limit: PDF_BLOCK + 1024 }), wrap(async (req, res) => {
    const i = blockOf(req);
    if (i < 0) return bad(res, 'Bad block.');
    if (!Buffer.isBuffer(req.body) || !req.body.length || req.body.length > PDF_BLOCK) return bad(res, 'Send the block as application/octet-stream.');
    await req.store.putBlock(req.params.id, req.params.v, i, req.body);
    res.json({ ok: true });
  }));

  app.get('/api/books/:id/pdf/:v/:i', wrap(async (req, res) => {
    const i = blockOf(req);
    if (i < 0) return bad(res, 'Bad block.');
    const bytes = await req.store.getBlock(req.params.id, req.params.v, i);
    if (!bytes) return bad(res, 'That part of the PDF is missing. Attach the PDF again in the Textbooks tab.', 404);
    // A block never changes (a new upload gets a new version), so the browser can keep it.
    res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, max-age=31536000, immutable' });
    res.send(bytes);
  }));

  app.post('/api/books/:id/pdf/:v/finish', json, wrap(async (req, res) => {
    const book = await readyBook(req, res);
    if (!book) return;
    const size = sizeOf(req.body);
    if (!size || !ITEM_ID.test(req.params.v)) return bad(res, 'Bad upload.');
    const n = Math.ceil(size / PDF_BLOCK);
    const sizes = await req.store.blockSizes(book.id, req.params.v);
    const want = (i) => (i < n - 1 ? PDF_BLOCK : size - (n - 1) * PDF_BLOCK);
    for (let i = 0; i < n; i++) if (sizes[i] !== want(i)) return bad(res, 'Part of the PDF didn’t arrive. Attach it again.', 409);
    const done = await req.store.setBookMeta(book.id, { pdf: { size, bs: PDF_BLOCK, v: req.params.v }, toc: normToc(req.body.toc, book.pages) });
    await req.store.dropBlocks(book.id, req.params.v).catch(() => {}); // an earlier upload of this book
    res.json({ book: done });
  }));

  app.get('/api/search', wrap(async (req, res) => {
    const m = await getModule(req.store, req.query.moduleId);
    if (!m) return bad(res, 'Unknown module.', 404);
    const q = String(req.query.q || '').slice(0, 200);
    const hits = await req.store.findPages(m.id, q, 8);
    res.json({ hits: hits.map((h) => ({ bookId: h.bookId, title: h.title, page: h.page, text: snippet(h.text, q) })) });
  }));

  // ---------- tutor ----------
  app.get('/api/chat/:id', wrap(async (req, res) => {
    if (!MODULE_ID.test(req.params.id)) return bad(res, 'Bad module id.');
    res.json({ chat: await req.store.getChat(req.params.id) });
  }));

  app.delete('/api/chat/:id', wrap(async (req, res) => {
    if (!MODULE_ID.test(req.params.id)) return bad(res, 'Bad module id.');
    await req.store.deleteChat(req.params.id);
    res.json({ ok: true });
  }));

  // Streams JSON lines: {type:'sources'}, then {type:'text', text} deltas,
  // then {type:'done'} or {type:'error'}.
  app.post('/api/tutor', json, wrap(async (req, res) => {
    const store = req.store;
    const m = await getModule(store, req.body?.moduleId);
    if (!m) return bad(res, 'Unknown module.', 404);
    const question = String(req.body.question || '').trim().slice(0, 8000);
    let image = null;
    if (req.body.image) {
      const { mediaType, data } = req.body.image;
      if (!IMAGE_TYPES.includes(mediaType) || typeof data !== 'string') return bad(res, 'Use a JPEG, PNG, GIF or WebP image.');
      image = { mediaType, data };
    }
    if (!question && !image) return bad(res, 'Type a question first.');

    const chat = await store.getChat(m.id);
    const status = await aiStatus();
    res.setHeader('Content-Type', 'application/x-ndjson');
    res.setHeader('Cache-Control', 'no-cache');
    const send = (o) => res.write(JSON.stringify(o) + '\n');
    const ctl = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) ctl.abort();
    });

    const asked = question || 'Please help me with the problem in this photo.';
    const save = (text, sources, note) => {
      chat.push({ role: 'user', text: asked, img: Boolean(image), at: Date.now() });
      if (text) chat.push({ role: 'assistant', text, sources, note, at: Date.now() });
      return store.saveChat(m.id, chat.slice(-40));
    };
    try {
      if (!status.available) {
        // Textbook mode: quote the best-matching pages instead of an AI answer.
        send({ type: 'sources', sources: [] });
        const hits = (await store.findPages(m.id, question, 3)).map((h) => ({ title: h.title, page: h.page, text: snippet(h.text, question, 700) }));
        const text = textbookAnswer(hits, status.reason);
        send({ type: 'text', text });
        await save(text, []);
        send({ type: 'done' });
        return res.end();
      }
      const prevQ = [...chat].reverse().find((t) => t.role === 'user')?.text || '';
      let picks = await store.findPages(m.id, `${question} ${prevQ.slice(0, 300)}`, 4);
      // Asked from the reader: the page on screen comes first.
      const at = req.body.at;
      if (at && ITEM_ID.test(String(at.bookId)) && Number.isInteger(at.page)) {
        const b = (await moduleBooks(store, m.id)).find((x) => x.id === at.bookId);
        const [pg] = b ? await store.getPages(b, at.page, at.page) : [];
        if (pg) picks = [pg, ...picks.filter((p) => !(p.bookId === pg.bookId && p.page === pg.page))].slice(0, 4);
      }
      const sources = sourcesOf(picks);
      send({ type: 'sources', sources });
      try {
        const r = await tutorAnswer({
          moduleName: m.name,
          history: chat.slice(-8),
          question: asked,
          passages: passages(picks),
          image,
          signal: ctl.signal,
          onText: (t) => send({ type: 'text', text: t }),
        });
        const note = r.truncated ? 'The answer was cut short. Ask “continue” for the rest.' : undefined;
        await save(r.text, sources, note);
        send({ type: 'done', note });
      } catch (err) {
        await save(err.partial, sources, err.partial ? 'Interrupted.' : undefined).catch(() => {});
        if (!ctl.signal.aborted) send({ type: 'error', message: friendlyError(err) });
      }
    } catch (err) {
      if (err instanceof AuthError) endSession(req, res);
      send({ type: 'error', message: err instanceof AuthError ? 'Please sign in again.' : err.message });
    }
    res.end();
  }));

  app.use('/api', (req, res) => bad(res, 'Not found.', 404));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return res.end();
    if (err instanceof AuthError) {
      endSession(req, res);
      return res.status(401).json({ error: err.message, login: true });
    }
    if (err.type === 'entity.too.large') return bad(res, 'That is too much to send at once.', 413);
    if (err.forStudent) return bad(res, err.message, 503);
    console.error(err);
    bad(res, 'Something went wrong on the server.', 500);
  });

  return app;
}
