// Checks the maths practice generator: every answer it gives must be right,
// the checker must accept it and reject a wrong one, and all maths must render.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as math from 'mathjs';
import katex from 'katex';
import { TOPICS, GROUPS, LESSONS, makeProblem, rng, check, tidy, preview, weakestTopic, nextTopic, mastered } from '../public/practice.js';

const near = (a, b, tol = 1e-4) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const SAMPLES = [0.6, 1.1, 1.7, 2.3];

function at(expr, x) {
  try { return math.evaluate(expr, { x }); } catch { return NaN; }
}
const slope = (expr, x, h = 1e-5) => (at(expr, x + h) - at(expr, x - h)) / (2 * h);

function verify(p) {
  const v = p.verify;
  const say = (msg) => `${p.topic}: ${msg}\n  question: ${p.q}\n  answer: ${JSON.stringify(p.ans)}`;
  if (v.t === 'deriv' || v.t === 'same' || v.t === 'integral') {
    let n = 0;
    for (const x of SAMPLES) {
      const want = v.t === 'deriv' ? slope(v.src, x) : at(v.src, x);
      const got = v.t === 'integral' ? slope(p.ans, x) : at(p.ans, x);
      if (!fin(want) || Math.abs(want) > 1e12) continue;
      assert.ok(near(got, want), say(`at x=${x} expected ${want}, got ${got}`));
      n++;
    }
    assert.ok(n >= 2, say('too few points to compare'));
  } else if (v.t === 'value') {
    assert.ok(near(at(v.src, 0), p.ans, 1e-9), say(`value is ${at(v.src, 0)}`));
  } else if (v.t === 'line') {
    for (const [x, y] of v.pts) assert.ok(near(at(p.ans, x), y, 1e-9), say(`line misses (${x}, ${y})`));
  } else if (v.t === 'limit') {
    const h = v.at > 1000 ? 0 : 1e-6;
    const est = v.at > 1000 ? at(v.src, v.at) : (at(v.src, v.at + h) + at(v.src, v.at - h)) / 2;
    assert.ok(near(est, p.ans, 1e-3), say(`limit estimate ${est}`));
  } else if (v.t === 'roots') {
    for (const r of [].concat(p.ans)) assert.ok(near(at(v.src, r), 0, 1e-9), say(`f(${r}) is not 0`));
  } else if (v.t === 'critical') {
    for (const r of p.ans) assert.ok(Math.abs(slope(v.src, r)) < 1e-4, say(`f'(${r}) is not 0`));
  } else if (v.t === 'tangent') {
    assert.ok(near(at(p.ans, v.at), at(v.src, v.at)), say('line misses the curve'));
    assert.ok(near(at(p.ans, v.at + 1) - at(p.ans, v.at), slope(v.src, v.at)), say('wrong slope'));
  } else if (v.t === 'definite') {
    const N = 1000, h = (v.hi - v.lo) / N;
    let s = at(v.src, v.lo) + at(v.src, v.hi);
    for (let i = 1; i < N; i++) s += (i % 2 ? 4 : 2) * at(v.src, v.lo + i * h);
    assert.ok(near((s * h) / 3, p.ans), say(`Simpson gives ${(s * h) / 3}`));
  }
}

const rightInput = (p) => (p.kind === 'numbers' ? p.ans.join(', ') : String(p.ans));
const wrongInput = (p) =>
  p.kind === 'numbers' ? [p.ans[0] + 1, ...p.ans.slice(1)].join(', ')
  : p.kind === 'number' ? String(p.ans + 1)
  : p.kind === 'antideriv' ? `${p.ans} + x` : `${p.ans} + 1`;

function rendersAll(p) {
  const texts = [p.q, ...p.steps];
  for (const t of texts) {
    for (const m of t.matchAll(/\$([^$]+)\$/g)) {
      assert.doesNotThrow(() => katex.renderToString(m[1], { throwOnError: true }), `${p.topic}: bad TeX “${m[1]}” in “${t}”`);
    }
    assert.equal((t.match(/\$/g) || []).length % 2, 0, `${p.topic}: unbalanced $ in “${t}”`);
  }
  assert.doesNotThrow(() => katex.renderToString(p.ansTex, { throwOnError: true }), `${p.topic}: bad answer TeX ${p.ansTex}`);
  assert.doesNotMatch(texts.join(' ') + p.ansTex, /undefined|NaN|\+ -|- -|\{1\}x|\b1x\b|x\^\{1\}|x\^\{0\}/, `${p.topic}: untidy maths in ${texts.join(' | ')} | ${p.ansTex}`);
}

for (const [topic, name] of TOPICS) {
  test(`practice: ${name} answers are right and checked properly`, () => {
    for (let seed = 1; seed <= 300; seed++) {
      const p = makeProblem(topic, rng(seed));
      assert.equal(p.topic, topic);
      verify(p);
      rendersAll(p);
      assert.deepEqual(check(p, rightInput(p), math), { ok: true }, `${topic} seed ${seed}: right answer rejected: ${rightInput(p)}`);
      assert.deepEqual(check(p, wrongInput(p), math), { ok: false }, `${topic} seed ${seed}: wrong answer accepted: ${wrongInput(p)}`);
      // Where the answer must be written a certain way, copying the question back is not enough.
      if (p.form) assert.match(check(p, p.verify.src, math).error || '', /equal to the answer/, `${topic} seed ${seed}: ${p.verify.src} passed as ${p.form}`);
    }
  });
}

test('practice: reads answers the way students type them', () => {
  assert.equal(tidy('3x² '), '3x^2');
  assert.equal(tidy('ln|x| + c'), 'log(abs(x))');
  assert.equal(tidy('x(x+1)'), 'x*(x+1)');
  assert.equal(tidy('ln x + C'), 'log(x)');
  assert.equal(tidy('2 sin x'), '2 sin(x)');
  assert.equal(tidy('√(2x+1)'), 'sqrt(2x+1)');
  const deriv = { kind: 'expr', ans: '6*x + 2' };
  for (const s of ['6x + 2', "f'(x) = 6x+2", 'y = 2 + 6x', '2(3x+1)', '6*x+2']) assert.deepEqual(check(deriv, s, math), { ok: true }, s);
  assert.deepEqual(check(deriv, '6x', math), { ok: false });
  assert.match(check(deriv, '6t + 2', math).error, /“t”/);
  assert.ok(check(deriv, '6x + (', math).error);
  const anti = { kind: 'antideriv', ans: 'x^3 + log(abs(x))' };
  assert.deepEqual(check(anti, 'x^3 + ln x + C', math), { ok: true });
  assert.deepEqual(check(anti, 'x^3 + ln(x) + 7', math), { ok: true });
  assert.deepEqual(check({ kind: 'number', ans: 0.75 }, '3/4', math), { ok: true });
  assert.deepEqual(check({ kind: 'numbers', ans: [2, -3] }, 'x = -3, x = 2', math), { ok: true });
  assert.deepEqual(check({ kind: 'numbers', ans: [2, -3] }, '2', math), { ok: false });
  assert.equal(preview(deriv, '6x+2', math).tex, '6~ x+2');
});

test('practice: weakest topic comes first', () => {
  const stats = Object.fromEntries(TOPICS.map(([k]) => [k, { n: 10, ok: 9 }]));
  stats.chain = { n: 10, ok: 2 };
  assert.equal(weakestTopic(stats, rng(1)), 'chain');
});

test('practice: every topic has a lesson that renders', () => {
  assert.equal(TOPICS.length, GROUPS.reduce((a, [, ts]) => a + ts.length, 0));
  for (const [k] of TOPICS) {
    assert.ok(LESSONS[k], `no lesson for ${k}`);
    for (const m of LESSONS[k].matchAll(/\$([^$]+)\$/g)) assert.doesNotThrow(() => katex.renderToString(m[1], { throwOnError: true }), `${k}: ${m[1]}`);
    assert.equal((LESSONS[k].match(/\$/g) || []).length % 2, 0, `${k}: unbalanced $`);
  }
});

test('practice: the ladder starts at the basics and moves on after mastery', () => {
  assert.equal(nextTopic({}), 'numbers');
  assert.ok(!mastered({ n: 4, ok: 4, last: 'yyyy' }));
  assert.ok(mastered({ n: 6, ok: 5, last: 'nyyyny'.slice(0, 5) + 'y' }));
  assert.ok(!mastered({ n: 5, ok: 3, last: 'yynny' }));
  assert.equal(nextTopic({ numbers: { n: 5, ok: 5, last: 'yyyyy' } }), 'fractions');
  // Factorised, expanded and simplified answers must really be in that form.
  const fac = { kind: 'expr', form: 'factored', ans: '(x + 2)*(x + 3)' };
  assert.deepEqual(check(fac, '(x+3)(x+2)', math), { ok: true });
  assert.match(check(fac, 'x^2 + 5x + 6', math).error, /isn’t factorised/);
  assert.deepEqual(check({ kind: 'expr', form: 'factored', ans: '3*(2*x + 5)' }, '3(2x+5)', math), { ok: true });
  assert.match(check({ kind: 'expr', form: 'nobrackets', ans: 'x^2 + 5*x + 6' }, '(x+2)(x+3)', math).error, /brackets/);
  assert.deepEqual(check({ kind: 'expr', form: 'simple', ans: '1/x^3' }, 'x^(-3)', math), { ok: true });
  assert.deepEqual(check({ kind: 'expr', form: 'simple', ans: '1/x^3' }, '1/x^3', math), { ok: true });
  assert.match(check({ kind: 'expr', form: 'simple', ans: '8*x^6' }, '(2x^2)^3', math).error, /single power/);
});
