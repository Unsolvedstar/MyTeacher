// The daily study plan: sized to the day's minutes, nearest exam first,
// finished tasks kept, and honest pace notes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTasks, paceNotes, studyDays, weekday, addDays, daysBetween, upcoming, isMaths } from '../public/plan.js';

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
