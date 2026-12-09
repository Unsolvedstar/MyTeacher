// The "Today" plan: what to study today, sized to the minutes the student has
// that day, weighted towards the module with the nearest test or exam.
// Pure functions, used by the browser (public/app.js) and by the tests.
import { TOPICS, topicName, nextTopic, rng } from './practice.js';

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DEFAULT_WEEK = [45, 45, 45, 45, 30, 120, 60];
export const DEFAULT_PACE = 4; // minutes per textbook page
export const REVISION_DAYS = 3; // study days kept free for revision before a date

export const isMaths = (m) => m.id === 'math1a' || /\b(math|maths|mathematics|calculus)\b/i.test(m.name);

const parse = (ds) => { const [y, m, d] = ds.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fmt = (dt) => dt.toISOString().slice(0, 10);
export const addDays = (ds, n) => { const d = parse(ds); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
export const weekday = (ds) => (parse(ds).getUTCDay() + 6) % 7; // Monday = 0

const minutesOn = (week, ds) => week[weekday(ds)] ?? 0;

/** Upcoming dates, soonest first: [{...date, days}] */
export function upcoming(state, today) {
  return (state.dates || [])
    .filter((d) => d.date >= today && state.modules.some((m) => m.id === d.moduleId))
    .map((d) => ({ ...d, days: daysBetween(today, d.date) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/* ---------- chapters ---------- */
// Front and back matter: left out of the plan unless the student ticks it.
const MATTER = /^(cover|title( page)?|half title|blank page|copyright|(brief |detailed |table of )?contents|preface|foreword|dedication|acknowledg|accessibility|about (the|this)|index|answer key|answers|solutions|bibliography|references|further reading|glossary|appendix|appendices|colophon|licen[cs]e|list of|credits|errata|versioning)\b/i;
const FRONT = /^(contents|table of contents|brief contents|preface|foreword)\b/i; // everything before these is front matter
const BACK = /^(appendix|appendices|answer key|index|bibliography|references|glossary|about the authors?)\b/i; // everything from these on is back matter
const bare = (t) => t.replace(/^[\d.\s]+/, '');

/**
 * The chapters of a book, from the table of contents in its PDF:
 * [{t, from, to, matter}], in page order. Empty when the book has none.
 * book.toc is [{t, p, d}]: title, PDF page and depth (0 = chapter, 1 = section).
 */
export function chaptersOf(book) {
  const toc = (Array.isArray(book?.toc) ? book.toc : []).filter((x) => x.p >= 1 && x.p <= book.pages);
  const top = toc.filter((x) => x.d === 0);
  const picks = [];
  toc.forEach((x, i) => {
    if (x.d !== 0) return;
    const kids = [];
    for (let j = i + 1; j < toc.length && toc[j].d > 0; j++) if (toc[j].d === 1) kids.push(toc[j]);
    const next = top[top.indexOf(x) + 1]?.p ?? book.pages + 1;
    // A part ("Part 1 – Learning the Shell"), or one entry holding most of the
    // book, or only a couple of entries: the chapters are the entries inside.
    if (kids.length && (/^part\b/i.test(x.t) || (kids.length >= 2 && (next - x.p > book.pages * 0.4 || top.length < 3)))) picks.push(...kids);
    else picks.push(x);
  });
  const list = [];
  for (const x of picks.sort((a, b) => a.p - b.p)) {
    // Two entries on one page (a chapter and its author's name): keep the first.
    if (!list.length || list[list.length - 1].from !== x.p) list.push({ t: x.t, from: x.p });
  }
  const front = list.findLastIndex((c) => FRONT.test(bare(c.t)));
  const back = list.findIndex((c, i) => i > front && BACK.test(bare(c.t)));
  return list.map((c, i) => ({
    ...c,
    to: (list[i + 1]?.from ?? book.pages + 1) - 1,
    matter: i < front || (back >= 0 && i >= back) || MATTER.test(bare(c.t)),
  }));
}

// Chapters with `on`: whether the plan covers them. Until the student picks,
// everything but the front and back matter is in.
export function pickedChapters(state, book) {
  const sel = state.chap?.[book.id];
  return chaptersOf(book).map((c) => ({ ...c, on: Array.isArray(sel) ? sel.includes(c.from) : !c.matter }));
}

// The page ranges of a book the plan covers, in order: [[from, to], ...].
export function planRanges(state, book) {
  const ch = pickedChapters(state, book);
  if (!ch.length) return [[1, book.pages]];
  const out = [];
  for (const c of ch.filter((x) => x.on)) {
    const last = out[out.length - 1];
    if (last && last[1] + 1 === c.from) last[1] = c.to;
    else out.push([c.from, c.to]);
  }
  return out;
}

// A module's books in reading order: the order the student set, then the rest.
export function moduleBooks(state, books, mid) {
  const bs = books.filter((b) => b.moduleId === mid);
  const order = state.order?.[mid] || [];
  const rank = (b) => (order.includes(b.id) ? order.indexOf(b.id) : order.length + bs.indexOf(b));
  return [...bs].sort((a, b) => rank(a) - rank(b));
}

// The section a page is in ("2.2 The Limit of a Function"), or ''. A section
// without a number of its own ("Introduction") gets its chapter's name too.
export function sectionAt(book, page) {
  let hit = null, chapter = null;
  for (const x of Array.isArray(book?.toc) ? book.toc : []) {
    if (x.p > page) continue;
    if (!hit || x.p >= hit.p) hit = x;
    if (x.d === 0 && (!chapter || x.p >= chapter.p)) chapter = x;
  }
  if (!hit || MATTER.test(bare(hit.t))) return '';
  return hit.d > 0 && chapter && !/^\d/.test(hit.t) ? `${chapter.t}: ${hit.t}` : hit.t;
}

/**
 * Where the student is reading in a module: {book, page, range, end}.
 * Pages outside the chosen chapters are skipped, and once a book is done the
 * next book in the module follows. end: true when every book is read.
 */
export function readingPos(state, books, mid) {
  const bs = moduleBooks(state, books, mid);
  if (!bs.length) return null;
  const pos = state.read?.[mid];
  let i = Math.max(0, bs.findIndex((b) => b.id === pos?.book));
  let page = bs[i].id === pos?.book ? Math.max(1, Math.round(pos.page) || 1) : 1;
  for (; i < bs.length; i++, page = 1) {
    const r = planRanges(state, bs[i]).find(([, to]) => to >= page);
    if (r) return { book: bs[i], page: Math.max(page, r[0]), range: r, end: false };
  }
  const last = bs[bs.length - 1];
  return { book: last, page: last.pages + 1, range: null, end: true };
}

// Pages the plan still has to cover in a module, from the reading position on.
export function pagesLeft(state, books, mid) {
  const pos = readingPos(state, books, mid);
  if (!pos || pos.end) return 0;
  const bs = moduleBooks(state, books, mid);
  let left = 0;
  for (const b of bs.slice(bs.indexOf(pos.book))) {
    for (const [from, to] of planRanges(state, b)) {
      const a = b === pos.book ? Math.max(from, pos.page) : from;
      if (to >= a) left += to - a + 1;
    }
  }
  return left;
}

// End a reading task at the end of a section when one ends within 2 pages.
function snapToSection(book, from, to, max) {
  let best = to, bestD = Infinity;
  for (const x of Array.isArray(book.toc) ? book.toc : []) {
    const end = x.p - 1, d = Math.abs(end - to);
    if (end > from && end <= max && d <= 2 && d < bestD) { best = end; bestD = d; }
  }
  return best;
}

// Study days from today up to (not including) a date.
export function studyDays(week, today, date) {
  let n = 0;
  for (let d = today; d < date; d = addDays(d, 1)) if (minutesOn(week, d) > 0) n++;
  return n;
}

/**
 * Build today's tasks.
 *   state: {modules, dates, week, pace, read, prac, chap, order}
 *     chap: {bookId: [first page of each chapter in the plan]}, order: {moduleId: [bookId]}
 *   dueCount(moduleId): flashcards due today
 *   keep: tasks already done today; they stay, and their time is used up.
 * Returns [{key, kind, mid, text, min, done?, book?, from?, to?, topic?}]
 *   kind: cards | read | quiz | practice | book | tutor
 */
export function planTasks({ state, books, dueCount, today, keep = [] }) {
  const week = state.week || DEFAULT_WEEK;
  const pace = state.pace || DEFAULT_PACE;
  const tasks = keep.filter((t) => t.done);
  const has = (key) => tasks.some((t) => t.key === key);
  let budget = minutesOn(week, today) - tasks.reduce((a, t) => a + t.min, 0);
  if (minutesOn(week, today) <= 0) return tasks;

  // 1. Flashcards that are due, in any module: short and they keep memory fresh.
  for (const m of state.modules) {
    const n = dueCount(m.id);
    if (!n || has(`cards:${m.id}`) || tasks.some((t) => t.kind === 'cards' && t.mid === m.id)) continue;
    const min = Math.min(20, Math.max(2, Math.ceil(n * 0.5)));
    tasks.push({ key: `cards:${m.id}`, kind: 'cards', mid: m.id, text: `Review ${n} flashcard${n === 1 ? '' : 's'}`, min });
    budget -= min;
  }

  // 2. The modules being studied now, nearest test or exam first.
  const next = upcoming(state, today);
  const score = (m) => {
    const d = next.find((x) => x.moduleId === m.id);
    return d ? 100 / (d.days + 3) : 1;
  };
  const active = state.modules.filter((m) => m.status === 'now').sort((a, b) => score(b) - score(a));
  if (!active.length || budget < 10) return tasks;
  const shares = active.length > 1 && budget >= 60 ? [Math.round(budget * 0.65), budget - Math.round(budget * 0.65)] : [budget];

  active.slice(0, shares.length).forEach((m, i) => {
    let share = shares[i];
    if (share < 10 || tasks.some((t) => t.mid === m.id && t.kind !== 'cards')) return;
    if (isMaths(m) && share >= 25) {
      const topic = nextTopic(state.prac?.topics, rng(parse(today).getTime() / 86400000));
      tasks.push({ key: `practice:${m.id}`, kind: 'practice', mid: m.id, topic, text: `Maths practice (10 problems): ${topicName(topic)}`, min: 15 });
      share -= 15;
    }
    const pos = readingPos(state, books, m.id);
    if (!pos) {
      tasks.push({ key: `book:${m.id}`, kind: 'book', mid: m.id, text: 'Add this module’s textbook (PDF)', min: 5 });
      if (share - 5 >= 10) tasks.push({ key: `tutor:${m.id}`, kind: 'tutor', mid: m.id, text: 'Ask the tutor to teach you the first topic', min: share - 5 });
      return;
    }
    const { book, page, range, end } = pos;
    if (end) {
      const n = moduleBooks(state, books, m.id).length;
      tasks.push({ key: `quiz:${m.id}:end`, kind: 'quiz', mid: m.id, text: n > 1 ? `Revision quiz on your ${n} books` : `Revision quiz on ${book.title}`, min: share });
      return;
    }
    const readMin = share >= 30 ? share - 10 : share;
    const to = snapToSection(book, page, Math.min(range[1], page + Math.max(2, Math.round(readMin / pace)) - 1), range[1]);
    const where = sectionAt(book, page).slice(0, 80);
    const text = where ? `Read ${where} (${book.title}, p. ${page}–${to})` : `Read ${book.title}, p. ${page}–${to}`;
    tasks.push({ key: `read:${m.id}:${book.id}:${page}`, kind: 'read', mid: m.id, book: book.id, from: page, to, text, min: readMin });
    if (share >= 30) tasks.push({ key: `quiz:${m.id}:${book.id}:${page}`, kind: 'quiz', mid: m.id, book: book.id, from: page, to, text: `Quiz yourself on p. ${page}–${to}`, min: 10 });
  });
  return tasks;
}

/**
 * Honest pace notes for each module being studied that has a book and a date:
 * how many pages a study day it takes to finish the book with revision days to spare.
 */
export function paceNotes({ state, books, today }) {
  const week = state.week || DEFAULT_WEEK;
  const pace = state.pace || DEFAULT_PACE;
  const out = [];
  for (const m of state.modules.filter((x) => x.status === 'now')) {
    const d = upcoming(state, today).find((x) => x.moduleId === m.id);
    const pos = readingPos(state, books, m.id);
    if (!d || !pos) continue;
    const bs = moduleBooks(state, books, m.id);
    const left = pagesLeft(state, books, m.id);
    const days = studyDays(week, today, d.date);
    const readDays = Math.max(1, days - REVISION_DAYS);
    const perDay = Math.ceil(left / readDays);
    const usual = Math.max(...week);
    const byChapter = bs.some((b) => chaptersOf(b).length);
    const what = byChapter ? 'in the chapters in your plan' : bs.length > 1 ? `in your ${bs.length} books` : `of ${pos.book.title}`;
    out.push({
      mid: m.id,
      left,
      days,
      perDay,
      minutes: perDay * pace,
      tight: perDay * pace > usual,
      text: left
        ? `${m.name}: ${left} page${left === 1 ? '' : 's'} ${what} left and ${days} study day${days === 1 ? '' : 's'} before ${d.label} on ${d.date}. To finish with ${REVISION_DAYS} days left for revision, read about ${perDay} page${perDay === 1 ? '' : 's'} a study day (about ${perDay * pace} min).`
        : `${m.name}: you have read ${byChapter ? 'all the chapters in your plan' : bs.length > 1 ? 'all your books' : `all of ${pos.book.title}`}. Use the days before ${d.label} for quizzes and flashcards.`,
    });
  }
  return out;
}

export { TOPICS };
