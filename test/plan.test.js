// The daily study plan: sized to the day's minutes, nearest exam first,
// finished tasks kept, and honest pace notes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTasks, paceNotes, studyDays, weekday, addDays, daysBetween, upcoming, isMaths, chaptersOf, planRanges, readingPos, pagesLeft, moduleBooks, sectionAt } from '../public/plan.js';

const MON = '2026-12-07'; // a Monday
const book = (id, moduleId, pages, title = 'Book ' + id) => ({ id, moduleId, pages, title });
const base = (over = {}) => ({
  modules: [
    { id: 'math1a', name: 'Mathematics 1A', year: 1, status: 'now' },
    { id: 'stats', name: 'Introduction to Statistics and Probability', year: 2, status: 'now' },
    { id: 'os', name: 'Operating Systems', year: 3, status: 'todo' },
  ],
  dates: [],
  week: [45, 45, 45, 45, 30, 120, 60],
  pace: 4,
  read: {},
  prac: { topics: {} },
  ...over,
});
const none = () => 0;
const total = (tasks) => tasks.reduce((a, t) => a + t.min, 0);

test('plan: dates and weekdays', () => {
  assert.equal(weekday(MON), 0);
  assert.equal(weekday('2026-12-13'), 6);
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(daysBetween(MON, '2027-01-06'), 30);
  // Mon 7 to Mon 14 December: 7 days, all with study time.
  assert.equal(studyDays([45, 45, 45, 45, 30, 120, 60], MON, '2026-12-14'), 7);
  assert.equal(studyDays([45, 45, 45, 45, 0, 0, 0], MON, '2026-12-14'), 4);
  assert.ok(isMaths({ id: 'x', name: 'Calculus II' }));
  assert.ok(!isMaths({ id: 'os', name: 'Operating Systems' }));
});

test('plan: fits the day, with flashcards, maths practice, reading and a quiz', () => {
  const books = [book('b1', 'math1a', 300, 'Calculus')];
  const st = base({ week: [60, 45, 45, 45, 30, 120, 60], modules: base().modules.filter((m) => m.id !== 'stats'), read: { math1a: { book: 'b1', page: 41 } } });
  const tasks = planTasks({ state: st, books, dueCount: (id) => (id === 'os' ? 6 : 0), today: MON });
  assert.deepEqual(tasks.map((t) => t.kind), ['cards', 'practice', 'read', 'quiz']);
  assert.ok(total(tasks) <= 60, JSON.stringify(tasks));
  // With only 45 minutes there is no time left for a quiz after reading.
  const short = planTasks({ state: { ...st, week: base().week }, books, dueCount: (id) => (id === 'os' ? 6 : 0), today: MON });
  assert.deepEqual(short.map((t) => t.kind), ['cards', 'practice', 'read']);
  const read = tasks.find((t) => t.kind === 'read');
  assert.equal(read.from, 41);
  assert.equal(read.to, 41 + Math.round(read.min / 4) - 1);
  assert.match(read.text, /Calculus, p\. 41–/);
  const quiz = tasks.find((t) => t.kind === 'quiz');
  assert.deepEqual([quiz.book, quiz.from, quiz.to], ['b1', read.from, read.to]);
});

test('plan: the module with the nearest exam comes first and gets more time', () => {
  const books = [book('b1', 'math1a', 300), book('b2', 'stats', 400)];
  const sat = '2026-12-12'; // 120 minutes
  const st = base({ dates: [{ id: 'd1', moduleId: 'stats', label: 'Test', date: '2026-12-15' }, { id: 'd2', moduleId: 'math1a', label: 'Exam', date: '2027-01-20' }] });
  const tasks = planTasks({ state: st, books, dueCount: none, today: sat });
  assert.equal(tasks[0].mid, 'stats');
  const mins = (mid) => total(tasks.filter((t) => t.mid === mid));
  assert.ok(mins('stats') > mins('math1a'), JSON.stringify(tasks));
  assert.ok(total(tasks) <= 120);
});

test('plan: rest days, no textbook, finished books, and kept tasks', () => {
  const fri = '2026-12-11';
  assert.deepEqual(planTasks({ state: base({ week: [45, 45, 45, 45, 0, 120, 60] }), books: [], dueCount: none, today: fri }), []);

  const noBook = planTasks({ state: base({ modules: [base().modules[2]].map((m) => ({ ...m, status: 'now' })) }), books: [], dueCount: none, today: MON });
  assert.deepEqual(noBook.map((t) => t.kind), ['book', 'tutor']);

  const done = planTasks({ state: base({ modules: [{ id: 'os', name: 'Operating Systems', year: 3, status: 'now' }], read: { os: { book: 'b3', page: 201 } } }), books: [book('b3', 'os', 200)], dueCount: none, today: MON });
  assert.deepEqual(done.map((t) => t.kind), ['quiz']);
  assert.match(done[0].text, /Revision quiz/);

  // A finished task stays, and its time is taken off the day's budget.
  const keep = [{ key: 'read:os:b3:1', kind: 'read', mid: 'os', text: 'Read', min: 35, done: true }];
  const after = planTasks({ state: base({ modules: [{ id: 'os', name: 'Operating Systems', year: 3, status: 'now' }], read: { os: { book: 'b3', page: 10 } } }), books: [book('b3', 'os', 200)], dueCount: none, today: MON, keep });
  assert.equal(after[0], keep[0]);
  assert.ok(total(after) <= 45, JSON.stringify(after));
});

test('plan: pace notes say how many pages a day the exam needs', () => {
  const books = [book('b1', 'math1a', 101, 'Calculus')];
  // Exam on Thursday 17 December: 10 study days before it, 3 kept for revision.
  const st = base({ week: [45, 45, 45, 45, 45, 45, 45], read: { math1a: { book: 'b1', page: 2 } }, dates: [{ id: 'd1', moduleId: 'math1a', label: 'Exam', date: '2026-12-17' }] });
  const [n] = paceNotes({ state: st, books, today: MON });
  assert.equal(n.left, 100);
  assert.equal(n.days, 10);
  assert.equal(n.perDay, Math.ceil(100 / 7));
  assert.equal(n.tight, true); // 15 pages x 4 min = 60 min > 45
  assert.match(n.text, /100 pages of Calculus left and 10 study days before Exam on 2026-12-17/);
  assert.equal(upcoming(st, '2026-12-18').length, 0);
});

// A book with a table of contents like OpenStax Calculus: front matter,
// chapters with sections, then an index.
const calc = {
  id: 'c1', moduleId: 'math1a', title: 'Calculus', pages: 100,
  toc: [
    { t: 'Preface', p: 2, d: 0 },
    { t: '1 Functions and Graphs', p: 5, d: 0 }, { t: '1.1 Review of Functions', p: 6, d: 1 }, { t: '1.2 Basic Classes of Functions', p: 15, d: 1 },
    { t: '2 Limits', p: 30, d: 0 }, { t: '2.1 A Preview of Calculus', p: 31, d: 1 }, { t: '2.2 The Limit of a Function', p: 40, d: 1 },
    { t: '3 Derivatives', p: 60, d: 0 }, { t: '3.1 Defining the Derivative', p: 61, d: 1 },
    { t: 'Index', p: 95, d: 0 },
  ],
};

test('plan: chapters come from the table of contents, without front and back matter', () => {
  const ch = chaptersOf(calc);
  assert.deepEqual(ch.map((c) => [c.from, c.to, c.matter]), [[2, 4, true], [5, 29, false], [30, 59, false], [60, 94, false], [95, 100, true]]);
  // Nothing picked yet: every chapter but the preface and index.
  assert.deepEqual(planRanges(base(), calc), [[5, 94]]);
  // Only chapters 1 and 3 are in the exam.
  const st = base({ chap: { c1: [5, 60] } });
  assert.deepEqual(planRanges(st, calc), [[5, 29], [60, 94]]);
  // Reading position in a skipped chapter jumps to the next chosen one.
  assert.deepEqual(readingPos({ ...st, read: { math1a: { book: 'c1', page: 35 } } }, [calc], 'math1a').page, 60);
  assert.equal(pagesLeft({ ...st, read: { math1a: { book: 'c1', page: 20 } } }, [calc], 'math1a'), 10 + 35);
  assert.equal(sectionAt(calc, 45), '2.2 The Limit of a Function');
  assert.equal(sectionAt(calc, 3), '');
  assert.equal(sectionAt({ toc: [{ t: 'Chapter 2 Limits', p: 30, d: 0 }, { t: 'Introduction', p: 30, d: 1 }] }, 31), 'Chapter 2 Limits: Introduction');
  // A book without a table of contents is read whole.
  assert.deepEqual(planRanges(base(), book('b9', 'math1a', 50)), [[1, 50]]);
  // Parts holding chapters: the chapters are used.
  const parts = { id: 'p1', pages: 40, toc: [{ t: 'Part I', p: 1, d: 0 }, { t: 'Ch 1', p: 1, d: 1 }, { t: 'Ch 2', p: 10, d: 1 }, { t: 'Part II', p: 20, d: 0 }, { t: 'Ch 3', p: 20, d: 1 }] };
  assert.deepEqual(chaptersOf(parts).map((c) => [c.t, c.from, c.to]), [['Ch 1', 1, 9], ['Ch 2', 10, 19], ['Ch 3', 20, 40]]);
  // Like Database Design (Watt & Eng): every chapter sits inside one big entry,
  // each with its author's name on the same page, after a title page and contents.
  const dbd = { id: 'd', pages: 60, toc: [
    { t: 'Database Design', p: 1, d: 0 }, { t: 'Contents', p: 3, d: 0 }, { t: 'Acknowledgements', p: 5, d: 0 },
    { t: 'Chapter 1 Fundamentals', p: 6, d: 1 }, { t: 'Adrienne Watt', p: 6, d: 1 }, { t: 'Chapter 2 Data Models', p: 20, d: 1 }, { t: 'Adrienne Watt', p: 20, d: 1 },
    { t: 'Appendix A Example', p: 50, d: 0 }, { t: 'Versioning History', p: 58, d: 0 },
  ] };
  assert.deepEqual(chaptersOf(dbd).map((c) => [c.t, c.from, c.to, c.matter]), [
    ['Database Design', 1, 2, true], ['Contents', 3, 5, true], ['Chapter 1 Fundamentals', 6, 19, false], ['Chapter 2 Data Models', 20, 49, false], ['Appendix A Example', 50, 57, true], ['Versioning History', 58, 60, true],
  ]);
});

test('plan: reading tasks name the section, end at a section end, and stay inside the chosen chapters', () => {
  const st = base({ modules: [base().modules[0]], chap: { c1: [5, 60] }, read: { math1a: { book: 'c1', page: 31 } }, week: [120, 45, 45, 45, 30, 120, 60] });
  // Page 31 is in chapter 2, which is not chosen: reading starts at chapter 3.
  const tasks = planTasks({ state: st, books: [calc], dueCount: none, today: MON });
  const read = tasks.find((t) => t.kind === 'read');
  assert.equal(read.from, 60);
  assert.match(read.text, /^Read 3 Derivatives \(Calculus, p\. 60–\d+\)$/);
  assert.ok(read.to <= 94);
  // About 26 pages fit; section 1.2 starts on p. 15, so a task from p. 6 of
  // about 10 pages ends at p. 14, the end of section 1.1.
  const st2 = base({ modules: [{ ...base().modules[1], id: 'math1a' }], read: { math1a: { book: 'c1', page: 6 } }, pace: 3, week: [40, 45, 45, 45, 30, 120, 60] });
  const r2 = planTasks({ state: st2, books: [calc], dueCount: none, today: MON }).find((t) => t.kind === 'read');
  assert.deepEqual([r2.from, r2.to], [6, 14], JSON.stringify(r2));
});

test('plan: the books of a module are read in order, then a revision quiz', () => {
  const a = book('a', 'math1a', 10, 'Prealgebra'), b = book('b', 'math1a', 20, 'Algebra');
  const st = base({ modules: [base().modules[0]], order: { math1a: ['b', 'a'] } });
  assert.deepEqual(moduleBooks(st, [a, b], 'math1a').map((x) => x.id), ['b', 'a']);
  // Finished Algebra (the first book): Prealgebra follows from page 1.
  const pos = readingPos({ ...st, read: { math1a: { book: 'b', page: 21 } } }, [a, b], 'math1a');
  assert.deepEqual([pos.book.id, pos.page, pos.end], ['a', 1, false]);
  // Finished both: a revision quiz.
  const done = planTasks({ state: { ...st, read: { math1a: { book: 'a', page: 11 } } }, books: [a, b], dueCount: none, today: MON });
  assert.ok(done.some((t) => t.text === 'Revision quiz on your 2 books'), JSON.stringify(done));
  // Pace notes count the pages of every book still to come.
  const notes = paceNotes({ state: { ...st, read: { math1a: { book: 'b', page: 11 } }, dates: [{ id: 'd1', moduleId: 'math1a', label: 'Exam', date: '2026-12-17' }] }, books: [a, b], today: MON });
  assert.equal(notes[0].left, 10 + 10);
  assert.match(notes[0].text, /20 pages in your 2 books left/);
});
