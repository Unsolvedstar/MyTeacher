// Maths practice, from Grade 8 basics up to first-year calculus. Every problem
// comes from a template with random numbers, the answer is worked out by the
// program itself, and the student's answer is checked with math.js. No AI.
//
// Used by the browser (public/app.js) and by the tests in Node.

// The ladder, in teaching order: school foundations first, then calculus.
export const GROUPS = [
  ['Foundations (school maths)', [
    ['numbers', 'Negative numbers and BODMAS'],
    ['fractions', 'Fractions'],
    ['exponents', 'Exponent rules'],
    ['expand', 'Expanding brackets'],
    ['factorise', 'Factorising'],
    ['linear', 'Solving equations'],
    ['quadratic', 'Quadratic equations'],
    ['functions', 'Functions'],
    ['lines', 'Straight lines'],
  ]],
  ['Calculus (Mathematics 1A)', [
    ['limits', 'Limits'],
    ['power', 'Power rule'],
    ['prodquot', 'Product and quotient rules'],
    ['chain', 'Chain rule'],
    ['tangent', 'Tangent lines'],
    ['critical', 'Critical points'],
    ['integrals', 'Indefinite integrals'],
    ['definite', 'Definite integrals'],
  ]],
];
export const TOPICS = GROUPS.flatMap(([, ts]) => ts);
export const topicName = (k) => TOPICS.find((t) => t[0] === k)?.[1] || k;

/* ---------- fractions ---------- */
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; };
function fr(n, d = 1) {
  if (d < 0) { n = -n; d = -d; }
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const fadd = (a, b) => fr(a.n * b.d + b.n * a.d, a.d * b.d);
const fsub = (a, b) => fadd(a, fr(-b.n, b.d));
const fmul = (a, b) => fr(a.n * b.n, a.d * b.d);
const fval = (a) => a.n / a.d;
const ftex = (a) => (a.d === 1 ? String(a.n) : `${a.n < 0 ? '-' : ''}\\frac{${Math.abs(a.n)}}{${a.d}}`);
const fexpr = (a) => (a.d === 1 ? `(${a.n})` : `(${a.n}/${a.d})`);

/* ---------- writing terms ---------- */
// Coefficient in front of something else: 1 -> "", -1 -> "-".
const co = (c) => (c === 1 ? '' : c === -1 ? '-' : String(c));
const fco = (c) => (c.d === 1 ? co(c.n) : ftex(c));
// Join TeX terms with proper signs.
const join = (terms) => terms.filter((t) => t && t !== '0').join(' + ').replace(/\+ -/g, '- ') || '0';
const sgn = (k) => (k < 0 ? `- ${-k}` : `+ ${k}`);
// "x - 3", "x + 3", "x"
const xMinus = (a) => (a === 0 ? 'x' : a > 0 ? `x - ${a}` : `x + ${-a}`);

// One term c·x^p (c and p are fractions) in TeX, using powers.
function powTex(c, p) {
  if (c.n === 0) return '0';
  if (p.n === 0) return ftex(c);
  const xp = p.n === 1 && p.d === 1 ? 'x' : `x^{${ftex(p)}}`;
  return fco(c) + xp;
}
// The same term written the way a textbook question would: 3/x^2, 4√x.
function niceTex(c, p) {
  if (p.d === 2 && p.n === 1) return `${fco(c)}\\sqrt{x}`;
  if (p.d === 1 && p.n < 0) {
    const den = p.n === -1 ? 'x' : `x^{${-p.n}}`;
    return `${c.n < 0 ? '-' : ''}\\frac{${ftex(fr(Math.abs(c.n), c.d))}}{${den}}`;
  }
  return powTex(c, p);
}
const powExpr = (c, p) => `${fexpr(c)}*x^${fexpr(p)}`;
const polyTex = (terms) => join(terms.map(([c, p]) => powTex(c, p)));
const polyExpr = (terms) => terms.map(([c, p]) => powExpr(c, p)).join(' + ') || '0';
// Integer quadratic a x^2 + b x + c in TeX.
const xp = (n) => (n === 0 ? '' : n === 1 ? 'x' : `x^{${n}}`);
const P = (n) => (n < 0 ? `(${n})` : String(n)); // brackets round negatives
const frac = (n, d) => `\\frac{${n}}{${d}}`;
const xTerm = (k) => (k === 1 ? 'x' : k === -1 ? '(-x)' : k < 0 ? `(${k}x)` : `${k}x`);
const quadTex = (a, b, c) => join([a ? `${co(a)}x^2` : '', b ? `${co(b)}x` : '', c ? String(c) : '']);

/* ---------- problem templates ---------- */
// Each returns {q, kind, ans, ansTex, steps}. q and steps use $...$ for maths.
//   kind "expr":      ans is a math.js expression in x
//   kind "antideriv": like expr, but any constant difference is accepted
//   kind "number":    ans is a number
//   kind "numbers":   ans is a list of numbers, in any order
//   form (optional):  "nobrackets", "factored" or "simple": the answer must also
//                     be written that way, not just be equal
const GEN = {
  numbers(r) {
    const v = r.int(0, 2);
    if (v === 0) {
      const a = r.nz(-12, 12), b = r.nz(-12, 12), c = r.nz(-12, 12), s1 = a - b, ans = s1 + c;
      const minusB = b < 0 ? `+ ${-b}` : `- ${b}`, plusC = c < 0 ? `- ${-c}` : `+ ${c}`;
      return {
        q: `Work out $${a} - ${P(b)} + ${P(c)}$.`,
        kind: 'number', ans, ansTex: String(ans),
        verify: { t: 'value', src: `${a} - (${b}) + (${c})` },
        steps: [
          'Where two signs meet, replace them with one: $-(-k)$ becomes $+k$, and $+(-k)$ becomes $-k$.',
          `So the sum is $${a} ${minusB} ${plusC}$.`,
          `Work from left to right: $${a} ${minusB} = ${s1}$.`,
          `Then $${s1} ${plusC} = ${ans}$.`,
        ],
      };
    }
    if (v === 1) {
      const a = r.nz(-12, 12), b = r.nz(-9, 9), div = r.int(0, 1) === 1;
      const [x, y, ans, op] = div ? [a * b, b, a, '\\div'] : [a, b, a * b, '\\times'];
      const same = x < 0 === y < 0;
      return {
        q: `Work out $${P(x)} ${op} ${P(y)}$.`,
        kind: 'number', ans, ansTex: String(ans),
        verify: { t: 'value', src: `(${x}) ${div ? '/' : '*'} (${y})` },
        steps: [
          `For ${div ? 'dividing' : 'multiplying'}: same signs give a positive answer, different signs give a negative answer.`,
          `Ignore the signs first: $${Math.abs(x)} ${op} ${Math.abs(y)} = ${Math.abs(ans)}$.`,
          `The signs are ${same ? 'the same, so the answer is positive' : 'different, so the answer is negative'}: $${ans}$.`,
        ],
      };
    }
    const a = r.nz(-10, 10), b = r.int(2, 6), c = r.int(1, 9), s = r.nz(-3, 3), d = c - s;
    const sq = s * s, prod = b * sq, e = r.pick([2, 3, 4, 5, 6].filter((k) => prod % k === 0)), quo = prod / e, ans = a + quo;
    return {
      q: `Work out $${a} + ${b} \\times (${c} - ${P(d)})^2 \\div ${e}$.`,
      kind: 'number', ans, ansTex: String(ans),
      verify: { t: 'value', src: `${a} + ${b} * (${c} - (${d}))^2 / ${e}` },
      steps: [
        'Use BODMAS: Brackets, then Orders (powers), then Division and Multiplication from left to right, then Addition and Subtraction.',
        `Brackets: $${c} - ${P(d)} = ${s}$.`,
        `Orders: $${P(s)}^2 = ${sq}$.`,
        `Multiply and divide from left to right: $${b} \\times ${sq} = ${prod}$, then $${prod} \\div ${e} = ${quo}$.`,
        `Add last: $${a} + ${quo} = ${ans}$.`,
      ],
    };
  },

  fractions(r) {
    const v = r.int(0, 3), a = r.int(1, 9), b = r.int(2, 9), c = r.int(1, 9), d = r.int(2, 9);
    const simplify = (n, dd) => {
      const g = gcd(n, dd), res = fr(n, dd);
      return g > 1 ? `Simplify by dividing the top and bottom by ${g}: $${ftex(res)}$.` : 'That is already in its simplest form.';
    };
    if (v <= 1) {
      const sub = v === 1, L = (b * d) / gcd(b, d), n1 = a * (L / b), n2 = c * (L / d), top = sub ? n1 - n2 : n1 + n2, res = fr(top, L);
      return {
        q: `Work out $${frac(a, b)} ${sub ? '-' : '+'} ${frac(c, d)}$.`,
        kind: 'number', ans: fval(res), ansTex: ftex(res),
        verify: { t: 'value', src: `${a}/${b} ${sub ? '-' : '+'} ${c}/${d}` },
        steps: [
          `The bottoms must match first. The lowest common denominator of ${b} and ${d} is ${L}.`,
          `Convert: $${frac(a, b)} = ${frac(n1, L)}$ and $${frac(c, d)} = ${frac(n2, L)}$.`,
          `${sub ? 'Subtract' : 'Add'} the tops and keep the bottom: $${frac(n1, L)} ${sub ? '-' : '+'} ${frac(n2, L)} = ${frac(top, L)}$.`,
          top === 0 ? 'That is $0$.' : simplify(top, L),
        ],
      };
    }
    const div = v === 3, n = div ? a * d : a * c, dd = div ? b * c : b * d, res = fr(n, dd);
    return {
      q: `Work out $${frac(a, b)} ${div ? '\\div' : '\\times'} ${frac(c, d)}$.`,
      kind: 'number', ans: fval(res), ansTex: ftex(res),
      verify: { t: 'value', src: `(${a}/${b}) ${div ? '/' : '*'} (${c}/${d})` },
      steps: div
        ? [
            'To divide by a fraction: keep the first, change $\\div$ to $\\times$, and flip the second fraction upside down.',
            `$${frac(a, b)} \\div ${frac(c, d)} = ${frac(a, b)} \\times ${frac(d, c)}$.`,
            `Multiply the tops and the bottoms: $${frac(n, dd)}$.`,
            simplify(n, dd),
          ]
        : [
            'To multiply fractions, multiply the tops together and the bottoms together.',
            `$${frac(a, b)} \\times ${frac(c, d)} = ${frac(n, dd)}$.`,
            simplify(n, dd),
          ],
    };
  },

  exponents(r) {
    const v = r.int(0, 3);
    if (v === 0) {
      const a = r.int(2, 7), b = r.int(2, 6), c = r.int(2, Math.min(6, a + b - 2)), e = a + b - c;
      return {
        q: `Simplify $\\dfrac{x^{${a}} \\cdot x^{${b}}}{x^{${c}}}$ to a single power of $x$.`,
        kind: 'expr', form: 'simple', ans: `x^(${e})`, ansTex: `x^{${e}}`,
        verify: { t: 'same', src: `x^${a} * x^${b} / x^${c}` },
        steps: [
          `When you multiply powers of the same base, add the powers: $x^{${a}} \\cdot x^{${b}} = x^{${a + b}}$.`,
          `When you divide, subtract them: $\\dfrac{x^{${a + b}}}{x^{${c}}} = x^{${a + b} - ${c}} = x^{${e}}$.`,
        ],
      };
    }
    if (v === 1) {
      const k = r.int(2, 3), a = r.int(2, 5), n = r.int(2, 3), kn = k ** n, e = a * n;
      return {
        q: `Simplify $(${k}x^{${a}})^{${n}}$.`,
        kind: 'expr', form: 'simple', ans: `${kn}*x^${e}`, ansTex: `${kn}x^{${e}}`,
        verify: { t: 'same', src: `(${k}*x^${a})^${n}` },
        steps: [
          'A power outside a bracket applies to every factor inside it.',
          `The number: $${k}^{${n}} = ${kn}$.`,
          `The $x$ part is a power of a power, so multiply the powers: $(x^{${a}})^{${n}} = x^{${a} \\times ${n}} = x^{${e}}$.`,
          `Together: $${kn}x^{${e}}$.`,
        ],
      };
    }
    if (v === 2) {
      const a = r.int(2, 6), b = a + r.int(1, 4), e = b - a;
      return {
        q: `Simplify $\\dfrac{x^{${a}}}{x^{${b}}}$.`,
        kind: 'expr', form: 'simple', ans: `1/x^${e}`, ansTex: `\\dfrac{1}{${xp(e)}}`,
        verify: { t: 'same', src: `x^${a} / x^${b}` },
        steps: [
          `Dividing: subtract the powers: $x^{${a} - ${b}} = x^{-${e}}$.`,
          `A negative power means "one over": $x^{-${e}} = \\dfrac{1}{${xp(e)}}$. Both forms are correct.`,
        ],
      };
    }
    const base = r.pick([2, 3, 5]), m = base === 2 ? r.int(3, 6) : r.int(2, 4), k = r.nz(-3, 3);
    return {
      q: `Solve $${base}^{x ${sgn(k)}} = ${base ** m}$.`,
      kind: 'number', ans: m - k, ansTex: `x = ${m - k}`,
      verify: { t: 'roots', src: `${base}^(x + ${k}) - ${base ** m}` },
      steps: [
        `Write the right side as a power of ${base}: $${base ** m} = ${base}^{${m}}$.`,
        `The bases match, so the powers must be equal: $x ${sgn(k)} = ${m}$.`,
        `So $x = ${m - k}$.`,
      ],
    };
  },

  expand(r) {
    const v = r.int(0, 2);
    if (v === 0) {
      const a = r.pick([-6, -5, -4, -3, -2, 2, 3, 4, 5, 6]), b = r.nz(-5, 5), c = r.nz(-9, 9);
      const inner = join([`${co(b)}x`, String(c)]), out = join([`${co(a * b)}x`, String(a * c)]);
      return {
        q: `Expand $${a}(${inner})$.`,
        kind: 'expr', form: 'nobrackets', ans: `${a * b}*x + ${a * c}`, ansTex: out,
        verify: { t: 'same', src: `(${a})*(${b}*x + ${c})` },
        steps: [
          `Multiply the $${a}$ outside by every term inside the bracket.`,
          `$${P(a)} \\times ${xTerm(b)} = ${co(a * b)}x$ and $${P(a)} \\times ${P(c)} = ${a * c}$.`,
          `So the answer is $${out}$.`,
        ],
      };
    }
    if (v === 1) {
      const p = r.nz(-7, 7), s = r.nz(-7, 7), out = quadTex(1, p + s, p * s);
      return {
        q: `Expand $(${join(['x', String(p)])})(${join(['x', String(s)])})$.`,
        kind: 'expr', form: 'nobrackets', ans: `x^2 + ${p + s}*x + ${p * s}`, ansTex: out,
        verify: { t: 'same', src: `(x + ${p})*(x + ${s})` },
        steps: [
          'Multiply every term in the first bracket by every term in the second: First, Outer, Inner, Last.',
          `First: $x \\cdot x = x^2$. Outer: $x \\cdot ${P(s)} = ${co(s)}x$. Inner: $${P(p)} \\cdot x = ${co(p)}x$. Last: $${P(p)} \\cdot ${P(s)} = ${p * s}$.`,
          `Together: $${join(['x^2', `${co(s)}x`, `${co(p)}x`, String(p * s)])}$.`,
          `Collect the $x$ terms: $${out}$.`,
        ],
      };
    }
    const a = r.int(1, 4), b = r.nz(-6, 6), inner = join([`${co(a)}x`, String(b)]), out = quadTex(a * a, 2 * a * b, b * b);
    return {
      q: `Expand $(${inner})^2$.`,
      kind: 'expr', form: 'nobrackets', ans: `${a * a}*x^2 + ${2 * a * b}*x + ${b * b}`, ansTex: out,
      verify: { t: 'same', src: `(${a}*x + ${b})^2` },
      steps: [
        `Squaring means multiplying the bracket by itself: $(${inner})^2 = (${inner})(${inner})$.`,
        `First: $${xTerm(a)} \\cdot ${xTerm(a)} = ${co(a * a)}x^2$. Outer and Inner together: $2 \\times ${xTerm(a)} \\times ${P(b)} = ${co(2 * a * b)}x$. Last: $${P(b)}^2 = ${b * b}$.`,
        `So $(${inner})^2 = ${out}$. A common mistake is to forget the middle term.`,
      ],
    };
  },

  factorise(r) {
    const v = r.int(0, 2);
    if (v === 0) {
      const k = r.int(2, 9);
      let a, b;
      do { a = r.int(1, 7); b = r.nz(-9, 9); } while (gcd(a, b) !== 1);
      const expr = join([`${k * a}x`, String(k * b)]), ansTex = `${k}(${join([`${co(a)}x`, String(b)])})`;
      return {
        q: `Factorise $${expr}$.`,
        kind: 'expr', form: 'factored', ans: `${k}*(${a}*x + ${b})`, ansTex,
        verify: { t: 'same', src: `${k * a}*x + ${k * b}` },
        steps: [
          `Find the biggest number that divides both $${k * a}$ and $${Math.abs(k * b)}$: it is $${k}$.`,
          `Divide each term by $${k}$: $${k * a}x \\div ${k} = ${co(a)}x$ and $${k * b} \\div ${k} = ${b}$.`,
          `Write $${k}$ outside the bracket: $${ansTex}$. Check: expanding it gives back $${expr}$.`,
        ],
      };
    }
    if (v === 1) {
      let p, s;
      do { p = r.nz(-7, 7); s = r.nz(-7, 7); } while (p + s === 0);
      const expr = quadTex(1, p + s, p * s), ansTex = `(${join(['x', String(p)])})(${join(['x', String(s)])})`;
      return {
        q: `Factorise $${expr}$.`,
        kind: 'expr', form: 'factored', ans: `(x + ${p})*(x + ${s})`, ansTex,
        verify: { t: 'same', src: `x^2 + ${p + s}*x + ${p * s}` },
        steps: [
          `Look for two numbers that multiply to $${p * s}$ and add to $${p + s}$.`,
          `They are $${p}$ and $${s}$: $${P(p)} \\times ${P(s)} = ${p * s}$ and $${P(p)} + ${P(s)} = ${p + s}$.`,
          `So $${expr} = ${ansTex}$.`,
        ],
      };
    }
    const a = r.int(2, 9);
    return {
      q: `Factorise $x^2 - ${a * a}$.`,
      kind: 'expr', form: 'factored', ans: `(x - ${a})*(x + ${a})`, ansTex: `(x - ${a})(x + ${a})`,
      verify: { t: 'same', src: `x^2 - ${a * a}` },
      steps: [
        `$${a * a} = ${a}^2$, so this is a difference of two squares: $x^2 - ${a}^2$.`,
        `Use $x^2 - a^2 = (x - a)(x + a)$ with $a = ${a}$.`,
        `So $x^2 - ${a * a} = (x - ${a})(x + ${a})$.`,
      ],
    };
  },

  linear(r) {
    const s = r.nz(-9, 9);
    if (r.int(0, 1) === 0) {
      const a = r.pick([-6, -5, -4, -3, -2, 2, 3, 4, 5, 6]), b = r.nz(-12, 12), c = a * s + b;
      return {
        q: `Solve $${a}x ${sgn(b)} = ${c}$.`,
        kind: 'number', ans: s, ansTex: `x = ${s}`,
        verify: { t: 'roots', src: `${a}*x + ${b} - (${c})` },
        steps: [
          `Get the $x$ term on its own: ${b > 0 ? 'subtract' : 'add'} $${Math.abs(b)}$ on both sides: $${a}x = ${c - b}$.`,
          `Divide both sides by $${a}$: $x = \\dfrac{${c - b}}{${a}} = ${s}$.`,
          `Check by putting it back: $${a} \\times ${P(s)} ${sgn(b)} = ${c}$.`,
        ],
      };
    }
    const a = r.pick([2, 3, 4, 5, -2, -3]), b = r.nz(-6, 6);
    let c;
    do { c = r.nz(-5, 5); } while (c === a);
    const d = a * (s + b) - c * s;
    const right = join([`${co(c)}x`, String(d)]);
    return {
      q: `Solve $${a}(${join(['x', String(b)])}) = ${right}$.`,
      kind: 'number', ans: s, ansTex: `x = ${s}`,
      verify: { t: 'roots', src: `${a}*(x + ${b}) - (${c}*x + ${d})` },
      steps: [
        `Expand the bracket: $${join([`${a}x`, String(a * b)])} = ${right}$.`,
        `Take $${co(c)}x$ from both sides, and take $${a * b}$ from both sides: $${co(a - c)}x = ${d - a * b}$.`,
        a - c === 1 ? `So $x = ${s}$.` : `Divide both sides by $${a - c}$: $x = ${s}$.`,
      ],
    };
  },

  quadratic(r) {
    if (r.int(0, 2) === 0) {
      const a = r.pick([1, 2, 3]), s = r.nz(-6, 6), expr = quadTex(a, -a * s, 0);
      return {
        q: `Solve $${expr} = 0$. (Separate the answers with a comma.)`,
        kind: 'numbers', ans: [0, s], ansTex: `x = 0 \\text{ or } x = ${s}`,
        verify: { t: 'roots', src: `${a}*x^2 + ${-a * s}*x` },
        steps: [
          `There is no number term, so take out the common factor $${co(a)}x$: $${co(a)}x(${xMinus(s)}) = 0$.`,
          `If two things multiply to give $0$, one of them is $0$: $${co(a)}x = 0$ or $${xMinus(s)} = 0$.`,
          `So $x = 0$ or $x = ${s}$.`,
        ],
      };
    }
    const a = r.pick([1, 1, 2, 3]), p = r.nz(-6, 6);
    let q = r.nz(-6, 6);
    while (q === p) q = r.nz(-6, 6);
    const b = -a * (p + q), c = a * p * q;
    return {
      q: `Solve $${quadTex(a, b, c)} = 0$. (Separate the answers with a comma.)`,
      kind: 'numbers', ans: [p, q], ansTex: `x = ${Math.min(p, q)} \\text{ or } x = ${Math.max(p, q)}`,
      verify: { t: 'roots', src: `${a}*x^2 + ${b}*x + ${c}` },
      steps: [
        a !== 1 ? `Every term divides by ${a}, so divide both sides by ${a}: $${quadTex(1, b / a, c / a)} = 0$.` : 'It is already $0$ on the right, so factorise the left.',
        `Two numbers that multiply to $${c / a}$ and add to $${b / a}$ are $${-p}$ and $${-q}$.`,
        `So it factorises as $(${xMinus(p)})(${xMinus(q)}) = 0$.`,
        `One of the brackets must be $0$: $x = ${p}$ or $x = ${q}$.`,
      ],
    };
  },

  functions(r) {
    if (r.int(0, 1) === 0) {
      const p = r.nz(-3, 3), q = r.int(-6, 6), c = r.int(-9, 9), a = r.nz(-4, 4), val = p * a * a + q * a + c;
      const sub = join([`${co(p)}(${a})^2`, q ? `${co(q)}(${a})` : '', c ? String(c) : '']);
      return {
        q: `If $f(x) = ${quadTex(p, q, c)}$, find $f(${a})$.`,
        kind: 'number', ans: val, ansTex: String(val),
        verify: { t: 'value', src: `${p}*(${a})^2 + ${q}*(${a}) + ${c}` },
        steps: [
          `Replace every $x$ with $(${a})$: $f(${a}) = ${sub}$.`,
          `Powers first: $(${a})^2 = ${a * a}$. Then multiply: $${join([String(p * a * a), q ? String(q * a) : '', c ? String(c) : ''])}$.`,
          `Add from left to right: $f(${a}) = ${val}$.`,
        ],
      };
    }
    const a = r.nz(-4, 5), b = r.nz(-6, 6), c = r.nz(-5, 5);
    return {
      q: `Let $f(x) = ${join([`${co(a)}x`, String(b)])}$ and $g(x) = ${join(['x^2', String(c)])}$. Find $f(g(x))$.`,
      kind: 'expr', ans: `${a}*x^2 + ${a * c + b}`, ansTex: quadTex(a, 0, a * c + b),
      verify: { t: 'same', src: `(${a})*(x^2 + ${c}) + (${b})` },
      steps: [
        '$f(g(x))$ means: put the whole of $g(x)$ in place of every $x$ in $f$.',
        `$f(g(x)) = ${co(a)}(${join(['x^2', String(c)])}) ${sgn(b)}$.`,
        `Multiply out: $${join([`${co(a)}x^2`, String(a * c), String(b)])}$.`,
        `Collect the numbers: $${quadTex(a, 0, a * c + b)}$.`,
      ],
    };
  },

  lines(r) {
    if (r.int(0, 1) === 0) {
      const x1 = r.int(-5, 5);
      let x2;
      do { x2 = r.int(-5, 6); } while (x2 === x1);
      const y1 = r.int(-9, 9), y2 = r.int(-9, 9), m = fr(y2 - y1, x2 - x1);
      const raw = frac(y2 - y1, x2 - x1);
      return {
        q: `Find the gradient of the straight line through $(${x1}, ${y1})$ and $(${x2}, ${y2})$.`,
        kind: 'number', ans: fval(m), ansTex: ftex(m),
        verify: { t: 'value', src: `(${y2} - (${y1}))/(${x2} - (${x1}))` },
        steps: [
          'Gradient = change in $y$ over change in $x$: $m = \\dfrac{y_2 - y_1}{x_2 - x_1}$.',
          `$m = \\dfrac{${y2} - ${P(y1)}}{${x2} - ${P(x1)}} = ${raw}$.`,
          raw === ftex(m) ? `So $m = ${ftex(m)}$.` : `Simplify: $m = ${ftex(m)}$.`,
        ],
      };
    }
    const m = r.nz(-4, 4), c = r.int(-8, 8), x1 = r.int(-4, 4), x2 = x1 + r.int(1, 4), y1 = m * x1 + c, y2 = m * x2 + c;
    const line = join([`${co(m)}x`, String(c)]);
    return {
      q: `Find the equation of the straight line through $(${x1}, ${y1})$ and $(${x2}, ${y2})$. Write it as $y = mx + c$.`,
      kind: 'expr', ans: `${m}*x + ${c}`, ansTex: `y = ${line}`,
      verify: { t: 'line', pts: [[x1, y1], [x2, y2]] },
      steps: [
        `Gradient: $m = \\dfrac{${y2} - ${P(y1)}}{${x2} - ${P(x1)}} = \\dfrac{${y2 - y1}}{${x2 - x1}} = ${m}$.`,
        `Put the point $(${x1}, ${y1})$ into $y = mx + c$: $${y1} = ${P(m)} \\times ${P(x1)} + c$, so $c = ${y1} - ${P(m * x1)} = ${c}$.`,
        `So $y = ${line}$.`,
      ],
    };
  },

  limits(r) {
    const v = r.int(0, 3);
    if (v === 0) {
      const a = r.nz(-5, 5);
      let b = r.int(-6, 6);
      while (b === a) b = r.int(-6, 6);
      return {
        q: `Find $\\displaystyle\\lim_{x \\to ${a}} \\frac{${quadTex(1, -(a + b), a * b)}}{${xMinus(a)}}$.`,
        kind: 'number', ans: a - b, ansTex: String(a - b),
        verify: { t: 'limit', src: `(x^2 - (${a + b})*x + ${a * b})/(x - ${a})`, at: a },
        steps: [
          `Putting $x = ${a}$ straight in gives $\\frac{0}{0}$, so simplify first.`,
          `Factor the top: $${quadTex(1, -(a + b), a * b)} = (${xMinus(a)})(${xMinus(b)})$.`,
          `Cancel $(${xMinus(a)})$. For $x \\ne ${a}$ the fraction equals $${xMinus(b)}$.`,
          `Now substitute: $${a} ${b < 0 ? `+ ${-b}` : `- ${b}`} = ${a - b}$.`,
        ],
      };
    }
    if (v === 1) {
      const p = r.nz(-6, 6), s = r.int(1, 6), q = r.int(-5, 5), u = r.int(-5, 5), t = r.int(-4, 4), w = r.nz(-9, 9);
      const L = fr(p, s);
      return {
        q: `Find $\\displaystyle\\lim_{x \\to \\infty} \\frac{${quadTex(p, q, w)}}{${quadTex(s, t, u)}}$.`,
        kind: 'number', ans: fval(L), ansTex: ftex(L),
        verify: { t: 'limit', src: `(${p}*x^2 + ${q}*x + ${w})/(${s}*x^2 + ${t}*x + ${u})`, at: 1e7 },
        steps: [
          'Top and bottom both have degree 2. Divide every term by $x^2$, the highest power.',
          `That gives $\\dfrac{${p} + \\frac{${q}}{x} + \\frac{${w}}{x^2}}{${s} + \\frac{${t}}{x} + \\frac{${u}}{x^2}}$.`,
          'As $x \\to \\infty$, every term with $x$ in the denominator goes to 0.',
          `So the limit is $\\frac{${p}}{${s}} = ${ftex(L)}$: the ratio of the leading coefficients.`,
        ],
      };
    }
    if (v === 2) {
      const k = r.int(2, 9), m = r.int(1, 5), L = fr(k, m);
      return {
        q: `Find $\\displaystyle\\lim_{x \\to 0} \\frac{\\sin(${k}x)}{${co(m)}x}$.`,
        kind: 'number', ans: fval(L), ansTex: ftex(L),
        verify: { t: 'limit', src: `sin(${k}*x)/(${m}*x)`, at: 1e-5 },
        steps: [
          'Use the standard limit $\\displaystyle\\lim_{u \\to 0} \\frac{\\sin u}{u} = 1$.',
          `Rewrite: $\\dfrac{\\sin(${k}x)}{${co(m)}x} = \\dfrac{${k}}{${m}} \\cdot \\dfrac{\\sin(${k}x)}{${k}x}$.`,
          `As $x \\to 0$, $u = ${k}x \\to 0$, so the second factor goes to 1.`,
          `The limit is $${ftex(L)}$.`,
        ],
      };
    }
    const a = r.int(1, 6), L = fr(1, 2 * a);
    return {
      q: `Find $\\displaystyle\\lim_{x \\to 0} \\frac{\\sqrt{x + ${a * a}} - ${a}}{x}$.`,
      kind: 'number', ans: fval(L), ansTex: ftex(L),
      verify: { t: 'limit', src: `(sqrt(x + ${a * a}) - ${a})/x`, at: 1e-7 },
      steps: [
        'Putting $x = 0$ in gives $\\frac{0}{0}$. With a square root, multiply top and bottom by the conjugate.',
        `Multiply by $\\sqrt{x + ${a * a}} + ${a}$: the top becomes $(x + ${a * a}) - ${a * a} = x$.`,
        `So the fraction is $\\dfrac{x}{x(\\sqrt{x + ${a * a}} + ${a})} = \\dfrac{1}{\\sqrt{x + ${a * a}} + ${a}}$.`,
        `Now substitute $x = 0$: $\\dfrac{1}{${a} + ${a}} = ${ftex(L)}$.`,
      ],
    };
  },

  power(r) {
    const pool = [
      () => [fr(r.nz(-5, 7)), fr(r.int(3, 6))],
      () => [fr(r.nz(-6, 6)), fr(2)],
      () => [fr(r.nz(-9, 9)), fr(1)],
      () => [fr(r.nz(-6, 6)), fr(-r.int(1, 3))],
      () => [fr(2 * r.nz(-4, 4)), fr(1, 2)],
    ];
    const picks = r.shuffle([0, 1, 2, 3, 4]).slice(0, r.int(3, 4)).sort();
    const terms = picks.map((i) => pool[i]());
    const k = r.int(-9, 9);
    const all = k ? [...terms, [fr(k), fr(0)]] : terms;
    const d = terms.map(([c, p]) => [fmul(c, p), fsub(p, fr(1))]);
    const fancy = terms.some(([, p]) => p.n < 0 || p.d === 2);
    return {
      q: `Differentiate $f(x) = ${join(all.map(([c, p]) => niceTex(c, p)))}$.`,
      kind: 'expr', ans: polyExpr(d), ansTex: `f'(x) = ${polyTex(d)}`,
      verify: { t: 'deriv', src: polyExpr(all) },
      steps: [
        fancy ? `Write every term as a power of $x$: $f(x) = ${polyTex(all)}$.` : 'Every term is already a power of $x$.',
        'Power rule: $\\dfrac{d}{dx}\\, c\\,x^n = c\\,n\\,x^{n-1}$. Bring the power down and lower it by 1.',
        ...terms.map(([c, p], i) => `$${powTex(c, p)} \\to ${ftex(c)} \\cdot ${ftex(p)}\\,x^{${ftex(p)} - 1} = ${powTex(d[i][0], d[i][1])}$`),
        k ? `The constant $${k}$ has derivative 0.` : '',
        `So $f'(x) = ${polyTex(d)}$.`,
      ].filter(Boolean),
    };
  },

  prodquot(r) {
    const v = r.int(0, 3);
    if (v === 0) {
      const n = r.int(2, 4), k = r.nz(-3, 4), ek = `e^{${co(k)}x}`;
      return {
        q: `Differentiate $y = x^{${n}}${ek}$.`,
        kind: 'expr', ans: `${n}*x^${n - 1}*e^(${k}*x) + ${k}*x^${n}*e^(${k}*x)`, ansTex: `${n}${xp(n - 1)}${ek} ${k < 0 ? '-' : '+'} ${co(Math.abs(k))}${xp(n)}${ek}`,
        verify: { t: 'deriv', src: `x^${n}*e^(${k}*x)` },
        steps: [
          `Product rule: $(uv)' = u'v + uv'$ with $u = x^{${n}}$ and $v = ${ek}$.`,
          `$u' = ${n}${xp(n - 1)}$ and, by the chain rule, $v' = ${co(k)}${ek}$.`,
          `So $y' = ${n}${xp(n - 1)}${ek} ${k < 0 ? '-' : '+'} ${co(Math.abs(k))}${xp(n)}${ek}$.`,
          `You can factor it as $y' = ${xp(n - 1)}${ek}(${n} ${k < 0 ? '-' : '+'} ${co(Math.abs(k))}x)$.`,
        ],
      };
    }
    if (v === 1) {
      const n = r.int(1, 3), k = r.int(1, 4), xn = n === 1 ? 'x' : `x^{${n}}`, xn1 = n - 1 === 0 ? '' : n - 1 === 1 ? 'x' : `x^{${n - 1}}`;
      return {
        q: `Differentiate $y = ${xn}\\sin(${co(k)}x)$.`,
        kind: 'expr', ans: `${n}*x^${n - 1}*sin(${k}*x) + ${k}*x^${n}*cos(${k}*x)`, ansTex: `${co(n)}${xn1}\\sin(${co(k)}x) + ${co(k)}${xn}\\cos(${co(k)}x)`,
        verify: { t: 'deriv', src: `x^${n}*sin(${k}*x)` },
        steps: [
          `Product rule with $u = ${xn}$ and $v = \\sin(${co(k)}x)$.`,
          `$u' = ${n === 1 ? '1' : `${n}${xn1}`}$ and $v' = ${co(k)}\\cos(${co(k)}x)$ (chain rule).`,
          `So $y' = ${co(n)}${xn1}\\sin(${co(k)}x) + ${co(k)}${xn}\\cos(${co(k)}x)$.`,
        ],
      };
    }
    if (v === 2) {
      const n = r.int(2, 4);
      return {
        q: `Differentiate $y = x^{${n}}\\ln x$.`,
        kind: 'expr', ans: `${n}*x^${n - 1}*log(x) + x^${n - 1}`, ansTex: `${n}${xp(n - 1)}\\ln x + ${xp(n - 1)}`,
        verify: { t: 'deriv', src: `x^${n}*log(x)` },
        steps: [
          `Product rule with $u = x^{${n}}$ and $v = \\ln x$.`,
          `$u' = ${n}${xp(n - 1)}$ and $v' = \\dfrac{1}{x}$.`,
          `$y' = ${n}${xp(n - 1)}\\ln x + x^{${n}} \\cdot \\dfrac{1}{x} = ${n}${xp(n - 1)}\\ln x + ${xp(n - 1)}$.`,
        ],
      };
    }
    let a, b, c, d;
    do { a = r.nz(-5, 5); b = r.int(-6, 6); c = r.int(1, 4); d = r.int(1, 6); } while (a * d - b * c === 0);
    const top = join([`${co(a)}x`, b ? String(b) : '']), bot = join([`${co(c)}x`, String(d)]), det = a * d - b * c;
    return {
      q: `Differentiate $y = \\dfrac{${top}}{${bot}}$.`,
      kind: 'expr', ans: `(${det})/(${c}*x + ${d})^2`, ansTex: `\\dfrac{${det}}{(${bot})^2}`,
      verify: { t: 'deriv', src: `(${a}*x + ${b})/(${c}*x + ${d})` },
      steps: [
        `Quotient rule: $\\left(\\dfrac{u}{v}\\right)' = \\dfrac{u'v - uv'}{v^2}$ with $u = ${top}$, $v = ${bot}$.`,
        `$u' = ${a}$ and $v' = ${c}$.`,
        `Top: $${a}(${bot}) - ${c}(${top}) = ${join([`${co(a * c)}x`, String(a * d)])} - (${join([`${co(a * c)}x`, b ? String(b * c) : ''])}) = ${det}$.`,
        `So $y' = \\dfrac{${det}}{(${bot})^2}$.`,
      ],
    };
  },

  chain(r) {
    const v = r.int(0, 4);
    if (v === 0) {
      const a = r.int(2, 5), b = r.nz(-7, 7), n = r.int(3, 7), inner = join([`${a}x`, String(b)]);
      return {
        q: `Differentiate $y = (${inner})^{${n}}$.`,
        kind: 'expr', ans: `${n * a}*(${a}*x + ${b})^${n - 1}`, ansTex: `${n * a}(${inner})^{${n - 1}}`,
        verify: { t: 'deriv', src: `(${a}*x + ${b})^${n}` },
        steps: [
          `Chain rule: the outside is $u^{${n}}$ with $u = ${inner}$, so $y' = ${n}u^{${n - 1}} \\cdot u'$.`,
          `$u' = ${a}$.`,
          `$y' = ${n}(${inner})^{${n - 1}} \\cdot ${a} = ${n * a}(${inner})^{${n - 1}}$.`,
        ],
      };
    }
    if (v === 1) {
      const k = r.nz(-4, 4);
      return {
        q: `Differentiate $y = \\sin(${co(k)}x^2)$.`,
        kind: 'expr', ans: `${2 * k}*x*cos(${k}*x^2)`, ansTex: `${2 * k}x\\cos(${co(k)}x^2)`,
        verify: { t: 'deriv', src: `sin(${k}*x^2)` },
        steps: [
          `Outside: $\\sin u$ with $u = ${co(k)}x^2$. Its derivative is $\\cos u \\cdot u'$.`,
          `$u' = ${2 * k}x$.`,
          `$y' = ${2 * k}x\\cos(${co(k)}x^2)$.`,
        ],
      };
    }
    if (v === 2) {
      const a = r.nz(-3, 3), b = r.nz(-5, 5), inner = join([`${co(a)}x^2`, `${co(b)}x`]);
      return {
        q: `Differentiate $y = e^{${inner}}$.`,
        kind: 'expr', ans: `(${2 * a}*x + ${b})*e^(${a}*x^2 + ${b}*x)`, ansTex: `(${join([`${2 * a}x`, String(b)])})e^{${inner}}`,
        verify: { t: 'deriv', src: `e^(${a}*x^2 + ${b}*x)` },
        steps: [
          `The derivative of $e^u$ is $e^u \\cdot u'$, with $u = ${inner}$.`,
          `$u' = ${join([`${2 * a}x`, String(b)])}$.`,
          `$y' = (${join([`${2 * a}x`, String(b)])})e^{${inner}}$.`,
        ],
      };
    }
    if (v === 3) {
      const a = r.int(1, 5), b = r.int(1, 9), inner = join([`${co(a)}x^2`, String(b)]);
      return {
        q: `Differentiate $y = \\ln(${inner})$.`,
        kind: 'expr', ans: `${2 * a}*x/(${a}*x^2 + ${b})`, ansTex: `\\dfrac{${2 * a}x}{${inner}}`,
        verify: { t: 'deriv', src: `log(${a}*x^2 + ${b})` },
        steps: [
          `The derivative of $\\ln u$ is $\\dfrac{u'}{u}$, with $u = ${inner}$.`,
          `$u' = ${2 * a}x$.`,
          `$y' = \\dfrac{${2 * a}x}{${inner}}$.`,
        ],
      };
    }
    const a = r.int(1, 6), b = r.int(1, 9), inner = join([`${co(a)}x`, String(b)]);
    return {
      q: `Differentiate $y = \\sqrt{${inner}}$.`,
      kind: 'expr', ans: `${a}/(2*sqrt(${a}*x + ${b}))`, ansTex: `\\dfrac{${a}}{2\\sqrt{${inner}}}`,
      verify: { t: 'deriv', src: `sqrt(${a}*x + ${b})` },
      steps: [
        `Write it as a power: $y = (${inner})^{1/2}$.`,
        `Chain rule: $y' = \\tfrac{1}{2}(${inner})^{-1/2} \\cdot ${a}$.`,
        `$y' = \\dfrac{${a}}{2\\sqrt{${inner}}}$.`,
      ],
    };
  },

  tangent(r) {
    const cubic = r.int(0, 1) === 1;
    const a3 = cubic ? r.nz(-2, 2) : 0, a2 = r.nz(-3, 3), a1 = r.int(-5, 5), a0 = r.int(-6, 6), x0 = r.nz(-3, 3);
    const f = (x) => a3 * x ** 3 + a2 * x ** 2 + a1 * x + a0;
    const fp = (x) => 3 * a3 * x ** 2 + 2 * a2 * x + a1;
    const y0 = f(x0), m = fp(x0), c = y0 - m * x0;
    const fTex = join([a3 ? `${co(a3)}x^3` : '', `${co(a2)}x^2`, a1 ? `${co(a1)}x` : '', a0 ? String(a0) : '']);
    const dTex = join([a3 ? `${3 * a3}x^2` : '', `${2 * a2}x`, a1 ? String(a1) : '']);
    const line = join([m ? `${co(m)}x` : '', c || !m ? String(c) : '']);
    return {
      q: `Find the equation of the tangent line to $y = ${fTex}$ at $x = ${x0}$. Write it as $y = mx + c$.`,
      kind: 'expr', ans: `${m}*x + ${c}`, ansTex: `y = ${line}`,
      verify: { t: 'tangent', src: `${a3}*x^3 + ${a2}*x^2 + ${a1}*x + ${a0}`, at: x0 },
      steps: [
        `The point: $y(${x0}) = ${y0}$, so the line passes through $(${x0}, ${y0})$.`,
        `The slope is the derivative there: $y' = ${dTex}$, so $m = y'(${x0}) = ${m}$.`,
        `Point-slope form: $y - ${y0 < 0 ? `(${y0})` : y0} = ${m}(x - ${x0 < 0 ? `(${x0})` : x0})$.`,
        `Tidy up: $y = ${line}$.`,
      ],
    };
  },

  critical(r) {
    const p = r.int(-4, 4);
    let q = r.int(-4, 5);
    while (q === p) q = r.int(-4, 5);
    const lo = Math.min(p, q), hi = Math.max(p, q), k = r.int(-5, 5);
    const b = -3 * (lo + hi), c = 6 * lo * hi;
    const fTex = join(['2x^3', b ? `${co(b)}x^2` : '', c ? `${co(c)}x` : '', k ? String(k) : '']);
    return {
      q: `Find the $x$-values of the critical points of $f(x) = ${fTex}$. (Separate them with a comma.)`,
      kind: 'numbers', ans: [lo, hi], ansTex: `x = ${lo} \\text{ and } x = ${hi}`,
      verify: { t: 'critical', src: `2*x^3 + ${b}*x^2 + ${c}*x + ${k}` },
      steps: [
        'Critical points are where $f\'(x) = 0$.',
        `$f'(x) = ${join(['6x^2', b ? `${2 * b}x` : '', c ? String(c) : ''])} = 6(${quadTex(1, -(lo + hi), lo * hi)})$.`,
        `Factor: $6(${xMinus(lo)})(${xMinus(hi)}) = 0$, so $x = ${lo}$ or $x = ${hi}$.`,
        `Bonus: $f''(x) = 12x${b ? ` ${sgn(2 * b)}` : ''}$. $f''(${lo}) = ${12 * lo + 2 * b} < 0$, a local maximum; $f''(${hi}) = ${12 * hi + 2 * b} > 0$, a local minimum.`,
      ],
    };
  },

  integrals(r) {
    const n = r.int(2, 4), a = r.nz(-6, 8), b = r.int(-7, 7);
    const terms = [[fr(a), fr(n)], ...(b ? [[fr(b), fr(0)]] : [])];
    const ints = terms.map(([c, p]) => [fmul(c, fr(1, p.n + 1)), fadd(p, fr(1))]);
    const extra = r.pick([
      () => { const k = r.nz(-5, 6); return { tex: `\\frac{${Math.abs(k)}}{x}`, neg: k < 0, it: `${co(k)}\\ln|x|`, ex: `${k}*log(abs(x))`, src: `${k}/x`, step: `$\\int \\frac{1}{x}\\,dx = \\ln|x|$, so this term gives $${co(k)}\\ln|x|$.` }; },
      () => { const k = r.nz(-3, 4), I = fr(1, k); return { tex: `e^{${co(k)}x}`, neg: false, it: `${fco(I)}e^{${co(k)}x}`, ex: `(1/${k})*e^(${k}*x)`, src: `e^(${k}*x)`, step: `$\\int e^{kx}\\,dx = \\frac{1}{k}e^{kx}$ with $k = ${k}$.` }; },
      () => { const k = r.int(2, 5); return { tex: `\\cos(${k}x)`, neg: false, it: `\\frac{1}{${k}}\\sin(${k}x)`, ex: `(1/${k})*sin(${k}*x)`, src: `cos(${k}*x)`, step: `$\\int \\cos(kx)\\,dx = \\frac{1}{k}\\sin(kx)$ with $k = ${k}$.` }; },
      () => { const k = r.int(2, 5); return { tex: `\\sin(${k}x)`, neg: false, it: `-\\frac{1}{${k}}\\cos(${k}x)`, ex: `-(1/${k})*cos(${k}*x)`, src: `sin(${k}*x)`, step: `$\\int \\sin(kx)\\,dx = -\\frac{1}{k}\\cos(kx)$ with $k = ${k}$.` }; },
    ])();
    const qTex = `${polyTex(terms)} ${extra.neg ? '-' : '+'} ${extra.tex}`;
    const ansTex = `${join([polyTex(ints), extra.it])} + C`;
    return {
      q: `Find $\\displaystyle\\int \\left(${qTex}\\right) dx$.`,
      kind: 'antideriv', ans: `${polyExpr(ints)} + ${extra.ex}`, ansTex,
      verify: { t: 'integral', src: `${polyExpr(terms)} + ${extra.src}` },
      steps: [
        'Integrate term by term.',
        `Power rule for integrals: $\\int x^n\\,dx = \\dfrac{x^{n+1}}{n+1}$, so $${powTex(fr(a), fr(n))} \\to ${powTex(ints[0][0], ints[0][1])}$.`,
        b ? `A constant $${b}$ integrates to $${co(b)}x$.` : '',
        extra.step,
        `Add the constant of integration: $${ansTex}$.`,
      ].filter(Boolean),
    };
  },

  definite(r) {
    const lo = r.int(-2, 1), hi = lo + r.int(1, 3);
    const c2 = r.nz(-3, 4), c1 = r.int(-5, 5), c0 = r.int(-6, 6);
    const F = (x) => fadd(fadd(fmul(fr(c2, 3), fr(x ** 3)), fmul(fr(c1, 2), fr(x ** 2))), fr(c0 * x));
    const val = fsub(F(hi), F(lo));
    const Ftex = join([powTex(fr(c2, 3), fr(3)), c1 ? powTex(fr(c1, 2), fr(2)) : '', c0 ? `${co(c0)}x` : '']);
    return {
      q: `Evaluate $\\displaystyle\\int_{${lo}}^{${hi}} \\left(${quadTex(c2, c1, c0)}\\right) dx$.`,
      kind: 'number', ans: fval(val), ansTex: ftex(val),
      verify: { t: 'definite', src: `${c2}*x^2 + ${c1}*x + ${c0}`, lo, hi },
      steps: [
        `Antiderivative: $F(x) = ${Ftex}$.`,
        `$F(${hi}) = ${ftex(F(hi))}$ and $F(${lo}) = ${ftex(F(lo))}$.`,
        `$\\displaystyle\\int_{${lo}}^{${hi}} = F(${hi}) - F(${lo}) = ${ftex(val)}$${val.d === 1 ? '' : ` (about ${fval(val).toFixed(3)})`}.`,
      ],
    };
  },
};

/* ---------- random numbers ---------- */
// A small seeded generator so tests can repeat problems.
export function rng(seed = Math.floor(Math.random() * 2 ** 31)) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    nz: (a, b) => { let v = 0; while (v === 0) v = r.int(a, b); return v; },
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle: (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
  };
  return r;
}

export function makeProblem(topic, r = rng()) {
  const k = GEN[topic] ? topic : TOPICS[0][0];
  return { topic: k, ...GEN[k](r) };
}

// A topic is mastered after 4 right out of the last 5 tries.
export const mastered = (st) => (st?.last || '').length >= 5 && [...(st.last || '').slice(-5)].filter((c) => c === 'y').length >= 4;

// Next step on the ladder: the first topic not yet mastered.
export function nextTopic(stats = {}, r = rng()) {
  const k = TOPICS.find(([key]) => !mastered(stats[key]));
  return k ? k[0] : weakestTopic(stats, r);
}

// The topic to practise next: the weakest one by results so far. Topics never
// tried count as half right, so they come up early.
export function weakestTopic(stats = {}, r = rng()) {
  const score = ([k]) => ((stats[k]?.ok || 0) + 1) / ((stats[k]?.n || 0) + 2) + r.next() * 0.01;
  return [...TOPICS].sort((a, b) => score(a) - score(b))[0][0];
}

/* ---------- checking answers ---------- */
// Turn what a student typically types into something math.js reads.
export function tidy(input) {
  return String(input)
    .replace(/[−–—]/g, '-')
    .replace(/[×·∙]/g, '*')
    .replace(/÷/g, '/')
    .replace(/\*\*/g, '^')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/π/g, 'pi')
    .replace(/√\s*\(/g, 'sqrt(')
    .replace(/√\s*([a-z0-9.]+)/gi, 'sqrt($1)')
    .replace(/\|([^|]+)\|/g, '(abs($1))') // ln|x|
    .replace(/\bln\b/g, 'log')
    .replace(/\b(sin|cos|tan|log|sqrt)\s+([a-z0-9.^]+)/gi, '$1($2)') // "sin x" -> "sin(x)"
    .replace(/\b(x|e|pi)\s*\(/g, '$1*(') // "x(x+1)" is a product, not a function
    .replace(/\+\s*c\s*$/i, '') // "+ C"
    .trim();
}

class InputError extends Error {}
const ANY = 'I can’t read that. Check the brackets, and write multiplication like 3x or 3*x.';
const FUNCS = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'log', 'log10', 'sqrt', 'cbrt', 'exp', 'abs']);
const WITH_X = new Set(['x', 'e', 'pi']);
const NUMS = new Set(['e', 'pi']);
const ALLOWED = new Set(['ConstantNode', 'SymbolNode', 'OperatorNode', 'ParenthesisNode', 'FunctionNode']);

// Parse, allowing only numbers, the named variables and ordinary functions.
// (math.js would otherwise read letters like t, m or g as units.)
function parseSafe(text, math, vars) {
  if (!text) throw new InputError('Type your answer first.');
  let node;
  try {
    node = math.parse(text);
  } catch {
    throw Object.assign(new InputError(ANY), { parse: true });
  }
  node.traverse((n, path, parent) => {
    if (!ALLOWED.has(n.type)) throw new InputError(ANY);
    if (n.type === 'FunctionNode' && !FUNCS.has(n.fn?.name)) throw new InputError(`I don’t know the function “${n.fn?.name || '?'}”. Use sin, cos, tan, ln, sqrt or e^(…).`);
    if (n.type === 'SymbolNode' && !(parent?.type === 'FunctionNode' && path === 'fn') && !vars.has(n.name))
      throw new InputError(`I don’t know what “${n.name}” means here. ${vars.has('x') ? 'Use x as the variable.' : 'Give a number.'}`);
  });
  return node;
}

// "y = ...", "f'(x) = ...", "x = 4": keep what is after the last "=".
const rhs = (input) => { const s = tidy(input); return s.slice(s.lastIndexOf('=') + 1).trim(); };
const listOf = (input) => tidy(input).replace(/\b[a-z]\s*=/gi, '').split(/[,;]|\band\b|\bor\b/i).map((p) => p.trim()).filter(Boolean);

const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const SAMPLES = [0.53, 0.91, 1.27, 1.66, 2.08, 2.43, 0.74, 0.21];
const evalAt = (node, x) => {
  try { return node.evaluate({ x }); } catch { return NaN; }
};

/** Live preview: the student's answer as TeX, or a short message. */
export function preview(problem, input, math) {
  try {
    if (!String(input).trim()) return { tex: '' };
    if (problem.kind === 'numbers') return { tex: listOf(input).map((p) => parseSafe(p, math, NUMS).toTex()).join(',\; ') };
    return { tex: parseSafe(rhs(input), math, problem.kind === 'number' ? NUMS : WITH_X).toTex() };
  } catch (e) {
    return { error: e instanceof InputError && !e.parse ? e.message : 'I can’t read that yet.' };
  }
}

// Some answers must be written a certain way: "x^2 + 5x + 6" is equal to
// "(x + 2)(x + 3)" but it is not factorised. Returns a message, or ''.
function formProblem(form, node, text) {
  if (!form) return '';
  const hasX = (n) => n.filter((m) => m.type === 'SymbolNode' && m.name === 'x').length > 0;
  if (form === 'nobrackets' && text.includes('(')) return 'That is equal to the answer, but it still has brackets. Multiply them out.';
  if (form === 'factored') {
    let top = node;
    while (top.type === 'ParenthesisNode') top = top.content;
    const product = top.type === 'OperatorNode' && (top.fn === 'multiply' || top.fn === 'pow');
    if (!product || !text.includes('(')) return 'That is equal to the answer, but it isn’t factorised. Write it as a product, like 3(x + 2) or (x + 1)(x - 4).';
  }
  if (form === 'simple') {
    const xs = node.filter((m) => m.type === 'SymbolNode' && m.name === 'x').length;
    const bracketed = node.filter((m) => m.type === 'ParenthesisNode' && hasX(m.content)).length;
    if (xs > 1 || bracketed) return 'That is equal to the answer, but simplify it to a single power of x.';
  }
  return '';
}

/** {ok: boolean}, or {error: message} when the answer can't be read. */
export function check(problem, input, math) {
  try {
    if (problem.kind === 'number') {
      const v = parseSafe(rhs(input), math, NUMS).evaluate({});
      if (!isNum(v)) return { error: 'Give a number (fractions like 3/4 are fine).' };
      return { ok: close(v, problem.ans) };
    }
    if (problem.kind === 'numbers') {
      const vs = listOf(input).map((p) => parseSafe(p, math, NUMS).evaluate({}));
      if (!vs.length || !vs.every(isNum)) return { error: 'Give numbers separated by commas, like 2, -3.' };
      const want = [...problem.ans].sort((a, b) => a - b), got = vs.sort((a, b) => a - b);
      return { ok: got.length === want.length && got.every((v, i) => close(v, want[i])) };
    }
    const user = parseSafe(rhs(input), math, WITH_X), ans = math.parse(problem.ans);
    let compared = 0, diff = null;
    for (const x of SAMPLES) {
      const a = evalAt(ans, x), u = evalAt(user, x);
      if (!isNum(a)) continue;
      if (!isNum(u)) return { ok: false };
      if (problem.kind === 'antideriv') {
        // Antiderivatives may differ by a constant (the + C).
        const d = u - a;
        if (diff === null) diff = d;
        else if (Math.abs(d - diff) > 1e-9 * Math.max(1, Math.abs(a), Math.abs(u))) return { ok: false };
      } else if (!close(u, a)) return { ok: false };
      compared++;
    }
    if (compared < 3) return { error: 'I couldn’t check that answer. Try writing it another way.' };
    const form = formProblem(problem.form, user, rhs(input));
    return form ? { error: form } : { ok: true };
  } catch (e) {
    return { error: e instanceof InputError ? e.message : 'I can’t work that out. Check the brackets.' };
  }
}

/* ---------- lessons ---------- */
// A short explanation of each rule, for a student who stopped maths after
// Grade 9. Markdown with $...$ maths.
export const LESSONS = {
  numbers: `**Negative numbers.** Picture a number line: adding moves right, subtracting moves left.
- Two signs next to each other become one: $-(-3) = +3$, and $+(-3) = -3$.
- Multiplying or dividing: **same signs give a positive answer, different signs give a negative answer.** $(-4) \\times (-6) = 24$ and $(-24) \\div 3 = -8$.

**BODMAS** is the order to work things out: **B**rackets, **O**rders (powers like $^2$), **D**ivision and **M**ultiplication (left to right), then **A**ddition and **S**ubtraction (left to right).
Example: $2 + 3 \\times 4 = 2 + 12 = 14$, not $20$.`,

  fractions: `A fraction $\\frac{3}{4}$ has a top (numerator) and a bottom (denominator).
- **Adding or subtracting:** the bottoms must match first. Find the lowest common denominator, convert both fractions, then add the tops: $\\frac{1}{4} + \\frac{2}{3} = \\frac{3}{12} + \\frac{8}{12} = \\frac{11}{12}$.
- **Multiplying:** tops times tops, bottoms times bottoms: $\\frac{2}{3} \\times \\frac{3}{5} = \\frac{6}{15} = \\frac{2}{5}$.
- **Dividing:** keep the first, change $\\div$ to $\\times$, flip the second: $\\frac{2}{3} \\div \\frac{4}{5} = \\frac{2}{3} \\times \\frac{5}{4} = \\frac{10}{12} = \\frac{5}{6}$.
- **Simplify** by dividing the top and bottom by the same number.

Type fraction answers like \`5/6\`.`,

  exponents: `$x^3$ means $x \\cdot x \\cdot x$. The small number is the power (exponent).
- Multiplying: **add** the powers. $x^3 \\cdot x^4 = x^7$
- Dividing: **subtract** the powers. $\\dfrac{x^6}{x^2} = x^4$
- Power of a power: **multiply** the powers. $(x^2)^3 = x^6$. Every factor in the bracket gets the power: $(2x^3)^2 = 4x^6$.
- $x^0 = 1$, and a negative power means "one over": $x^{-2} = \\dfrac{1}{x^2}$.

Type powers with ^: \`x^7\`, \`x^(-2)\` or \`1/x^2\`.`,

  expand: `Expanding means multiplying out the brackets.
- One bracket: multiply the outside by **every** term inside. $3(2x - 5) = 6x - 15$
- Two brackets: multiply every term in the first by every term in the second (First, Outer, Inner, Last), then collect like terms. $(x + 2)(x + 5) = x^2 + 5x + 2x + 10 = x^2 + 7x + 10$
- A square means the bracket times itself: $(x + 3)^2 = (x + 3)(x + 3) = x^2 + 6x + 9$. A common mistake is writing just $x^2 + 9$.

Your answer should have no brackets left.`,

  factorise: `Factorising is expanding backwards: you write the expression as a product (things multiplied).
- **Common factor:** take out the biggest number that divides every term. $6x + 15 = 3(2x + 5)$
- **Trinomial** $x^2 + bx + c$: find two numbers that **multiply** to $c$ and **add** to $b$. For $x^2 + 7x + 10$: $2 \\times 5 = 10$ and $2 + 5 = 7$, so it is $(x + 2)(x + 5)$.
- **Difference of squares:** $x^2 - a^2 = (x - a)(x + a)$. For example $x^2 - 9 = (x - 3)(x + 3)$.

Check by expanding your answer: you should get back what you started with.`,

  linear: `An equation is a balance: whatever you do to one side, do to the other. The goal is $x$ on its own.
1. Expand any brackets.
2. Get the $x$ terms on one side and the numbers on the other, by adding or subtracting on both sides.
3. Divide both sides by the number in front of $x$.

Example: $3x + 4 = 19$. Subtract 4: $3x = 15$. Divide by 3: $x = 5$.
Check by putting it back: $3 \\times 5 + 4 = 19$.`,

  quadratic: `A quadratic equation has an $x^2$ term, and usually two answers.
1. Get $0$ on one side: $x^2 + 2x - 15 = 0$.
2. Factorise: $(x + 5)(x - 3) = 0$.
3. If two things multiply to give $0$, one of them must be $0$: $x + 5 = 0$ or $x - 3 = 0$, so $x = -5$ or $x = 3$.

If there is no number term, take out $x$: $2x^2 - 6x = 0$ becomes $2x(x - 3) = 0$, so $x = 0$ or $x = 3$.
Type both answers with a comma: \`-5, 3\`.`,

  functions: `$f(x)$ is a rule: put in a number $x$, get out an answer. If $f(x) = x^2 + 3x$, then $f(2)$ means "put $2$ in place of every $x$":
$f(2) = (2)^2 + 3(2) = 4 + 6 = 10$.
Use brackets when you substitute, especially negatives: $f(-2) = (-2)^2 + 3(-2) = 4 - 6 = -2$.

**Composite functions:** $f(g(x))$ means put the whole of $g(x)$ into $f$. If $f(x) = 2x + 1$ and $g(x) = x^2$, then $f(g(x)) = 2x^2 + 1$.`,

  lines: `A straight line has the equation $y = mx + c$: $m$ is the gradient (how steep it is) and $c$ is where it crosses the $y$-axis.
- Gradient between two points: $m = \\dfrac{y_2 - y_1}{x_2 - x_1}$ (change in $y$ over change in $x$).
- Then find $c$ by putting one of the points into $y = mx + c$.

Example: through $(1, 3)$ and $(3, 7)$: $m = \\dfrac{7 - 3}{3 - 1} = 2$. Then $3 = 2 \\times 1 + c$, so $c = 1$ and the line is $y = 2x + 1$.`,

  limits: `A limit asks: what value does $f(x)$ get closer and closer to as $x$ gets close to a number?
- First try putting the number in. If you get an ordinary answer, that is the limit.
- If you get $\\frac{0}{0}$, simplify first (factorise and cancel, or multiply by the conjugate when there is a square root), then put the number in.
- As $x \\to \\infty$ in a fraction, divide everything by the highest power of $x$. Terms like $\\frac{5}{x}$ go to $0$.
- One to remember: $\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1$.

Example: $\\lim_{x \\to 3} \\frac{x^2 - 9}{x - 3} = \\lim_{x \\to 3} \\frac{(x - 3)(x + 3)}{x - 3} = \\lim_{x \\to 3} (x + 3) = 6$.`,

  power: `The derivative gives the gradient (slope) of a curve at every point. For powers of $x$:
**Power rule:** $\\dfrac{d}{dx}\\, x^n = n\\,x^{n-1}$. Bring the power down in front, then take 1 off the power.
- $\\dfrac{d}{dx}\\, x^5 = 5x^4$, $\\dfrac{d}{dx}\\, 4x^3 = 12x^2$, $\\dfrac{d}{dx}\\, 7x = 7$, and a number on its own, like $9$, gives $0$.
- Rewrite roots and fractions as powers first: $\\sqrt{x} = x^{1/2}$ and $\\dfrac{3}{x^2} = 3x^{-2}$, so the derivative of $\\dfrac{3}{x^2}$ is $-6x^{-3}$.

Differentiate each term separately.`,

  prodquot: `Use these when two functions are multiplied or divided.
**Product rule:** if $y = uv$, then $y' = u'v + uv'$.
Example: $y = x^2 \\sin x$. With $u = x^2$ and $v = \\sin x$: $y' = 2x \\sin x + x^2 \\cos x$.

**Quotient rule:** if $y = \\dfrac{u}{v}$, then $y' = \\dfrac{u'v - uv'}{v^2}$.

Derivatives you will need: $\\dfrac{d}{dx} e^{kx} = ke^{kx}$, $\\dfrac{d}{dx} \\sin(kx) = k\\cos(kx)$, $\\dfrac{d}{dx} \\cos(kx) = -k\\sin(kx)$, $\\dfrac{d}{dx} \\ln x = \\dfrac{1}{x}$.`,

  chain: `Use the chain rule for a function inside another function, like $(3x + 1)^5$ or $\\sin(x^2)$.
**Chain rule:** differentiate the outside (leaving the inside alone), then multiply by the derivative of the inside.
- $(3x + 1)^5$: the outside $u^5$ gives $5u^4$, the inside $3x + 1$ gives $3$. So $y' = 5(3x + 1)^4 \\cdot 3 = 15(3x + 1)^4$.
- $\\sin(x^2)$ gives $\\cos(x^2) \\cdot 2x$.
- $e^{x^2 + x}$ gives $e^{x^2 + x} \\cdot (2x + 1)$.
- $\\ln(x^2 + 1)$ gives $\\dfrac{2x}{x^2 + 1}$: the derivative of the inside over the inside.`,

  tangent: `A tangent line touches a curve at one point and has the same gradient as the curve there.
1. Find the point: put $x = a$ into the equation to get $y_1$.
2. Find the gradient: differentiate, then put in $x = a$. That is $m$.
3. Use $y - y_1 = m(x - a)$ and rearrange it to $y = mx + c$.

Example: $y = x^2$ at $x = 3$. The point is $(3, 9)$. $y' = 2x$, so $m = 6$. Then $y - 9 = 6(x - 3)$, which gives $y = 6x - 9$.`,

  critical: `Critical points are where the gradient is zero: the tops and bottoms of a curve (turning points).
1. Differentiate to find $f'(x)$.
2. Solve $f'(x) = 0$. This is often a quadratic, so factorise it.
3. To tell which is which, use $f''(x)$: negative means a maximum, positive means a minimum.

Example: $f(x) = x^3 - 3x$. $f'(x) = 3x^2 - 3 = 3(x - 1)(x + 1)$, so $x = 1$ or $x = -1$.`,

  integrals: `Integrating is differentiating backwards: find a function whose derivative is the one you are given.
**Power rule for integrals:** $\\int x^n\\,dx = \\dfrac{x^{n+1}}{n+1} + C$. Add 1 to the power, then divide by the new power. (Not for $n = -1$.)
- $\\int 6x^2\\,dx = 2x^3 + C$ and $\\int 5\\,dx = 5x + C$.
- $\\int \\frac{1}{x}\\,dx = \\ln|x| + C$
- $\\int e^{kx}\\,dx = \\frac{1}{k}e^{kx} + C$, $\\int \\cos(kx)\\,dx = \\frac{1}{k}\\sin(kx) + C$, $\\int \\sin(kx)\\,dx = -\\frac{1}{k}\\cos(kx) + C$

The $+ C$ is there because numbers disappear when you differentiate. Check your answer by differentiating it.`,

  definite: `A definite integral $\\int_a^b f(x)\\,dx$ gives a number: the area under the curve from $x = a$ to $x = b$ (area below the $x$-axis counts as negative).
1. Find the antiderivative $F(x)$. No $+ C$ is needed.
2. Work out $F(b) - F(a)$: the top limit minus the bottom limit.

Example: $\\int_1^3 2x\\,dx$. $F(x) = x^2$, so the answer is $F(3) - F(1) = 9 - 1 = 8$.
Use brackets when you put in negative numbers.`,
};
