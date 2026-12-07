// Textbook mode: study material built straight from the textbook's own
// sentences, with no AI at all. It can't explain, but it can't invent facts either.
import { toks } from './search.js';
import { shuffle } from './ai.js';

// Common words that make poor quiz answers even when they are long.
const PLAIN = new Set(
  ('which these those there their where while would could should about above below after before being between ' +
    'because every example figure chapter section page pages using value values following given shown table other ' +
    'first second third called number numbers since within without under based however therefore thus must might often ' +
    'many much more most some such only very same different each both either several another general possible ' +
    'important simple similar previous next always never usually below known means used uses make makes made ' +
    'take takes taken show shows find finds found note notes write written read problem problems answer answers ' +
    'question questions exercise exercises result results case cases point points part parts form forms order way ways ' +
    'thing things time times also into onto upon whether through during against among around across further rather ' +
    'still where whose whom what when then than they them this that with from have will your yours ours'
  ).split(' '),
);

const letterShare = (s) => (s.match(/[A-Za-z ]/g) || []).length / s.length;

function sentencesOf(page) {
  return (page.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]/g) || [])
    .map((s) => s.trim())
    .filter((s) => s.length >= 50 && s.length <= 260 && /^[A-Z]/.test(s) && letterShare(s) > 0.8);
}

/**
 * stats: {N, df} for the module's books: page count and word document frequencies.
 * picks: [{title, page, text}] pages to draw sentences from.
 * Returns sentence items {s, title, page, term, shown}, each blanking one key term.
 */
function collect(stats, picks) {
  const { N, df } = stats;
  const maxDf = Math.max(3, N * 0.4);
  const isKey = (w) => w.length >= 5 && /^[a-z]+$/.test(w) && !PLAIN.has(w) && (df.get(w) || 0) >= 2 && df.get(w) <= maxDf;
  const idf = (w) => Math.log(N / (df.get(w) || 1));

  const items = [];
  const terms = new Map(); // key term -> how it is written in the text
  for (const pk of picks) {
    for (const s of sentencesOf(pk.text)) {
      const words = [...new Set(toks(s))].filter(isKey);
      if (!words.length) continue;
      words.sort((x, y) => idf(y) - idf(x));
      const term = words[0];
      const shown = s.match(new RegExp(`\\b${term}\\b`, 'i'))?.[0];
      if (!shown) continue;
      for (const w of words) if (!terms.has(w)) terms.set(w, s.match(new RegExp(`\\b${w}\\b`, 'i'))?.[0] || w);
      items.push({ s, title: pk.title, page: pk.page, term, shown });
    }
  }
  return { items, terms };
}

const blank = (s, term) => s.replace(new RegExp(`\\b${term}\\b`, 'gi'), '_____');

function distractors(term, terms, sentence, k = 3) {
  const lo = sentence.toLowerCase();
  const pool = [...terms.entries()].filter(([w]) => w !== term && !lo.includes(w));
  // Prefer words of a similar length so the answer doesn't stand out.
  pool.sort((a, b) => Math.abs(a[0].length - term.length) - Math.abs(b[0].length - term.length) + (Math.random() - 0.5) * 3);
  return pool.slice(0, k).map(([, shown]) => shown.toLowerCase());
}

export function textbookQuiz(stats, picks, n) {
  const { items, terms } = collect(stats, picks);
  const used = new Set();
  const out = [];
  for (const it of shuffle(items)) {
    if (out.length >= n || used.has(it.term)) continue;
    const wrong = distractors(it.term, terms, it.s);
    if (wrong.length < 3) continue;
    used.add(it.term);
    const options = shuffle([it.shown.toLowerCase(), ...wrong]);
    out.push({
      q: `Fill in the blank: ${blank(it.s, it.term)}`,
      options,
      answer: options.indexOf(it.shown.toLowerCase()),
      why: `Your textbook says: “${it.s}”`,
      page: it.page,
    });
  }
  return out;
}

const DEF = /^(?:An?|The)\s+([A-Za-z][A-Za-z -]{2,48}?)\s+(is|are|refers to|is defined as|means)\s+(.{15,})$/;
const VAGUE = /^(this|that|it|these|those|there|which|what|here|each|one|other|following|first|next|last|same|above|below)\b/i;

export function textbookCards(stats, picks, n) {
  const { items } = collect(stats, picks);
  const cards = [];
  const seen = new Set();
  // Definitions first ("A derivative is …"), then fill-in-the-blank cards.
  for (const it of items) {
    const m = it.s.match(DEF);
    if (!m || VAGUE.test(m[1]) || m[1].split(' ').length > 5) continue;
    const key = m[1].toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cards.push({ q: `What ${m[2] === 'are' ? 'are' : 'is'} ${key}?`, a: `${it.s} (${it.title}, p. ${it.page})` });
    if (cards.length >= n) return cards;
  }
  for (const it of shuffle(items)) {
    if (seen.has(it.term)) continue;
    seen.add(it.term);
    cards.push({ q: `Fill in the blank: ${blank(it.s, it.term)}`, a: `${it.shown} (${it.title}, p. ${it.page})` });
    if (cards.length >= n) break;
  }
  return cards;
}

// Tutor answer without AI: the best-matching textbook passages, quoted.
export function textbookAnswer(hits, reason) {
  const why =
    reason === 'online'
      ? 'The online version has no AI, so here is what your textbook says. For explained answers, run My Teacher on your computer with Ollama open.'
      : reason === 'not-running'
      ? 'The free local AI (Ollama) isn’t running, so here is what your textbook says. Open Ollama from the Start menu for explained answers.'
      : 'No local AI is set up, so here is what your textbook says.';
  if (!hits.length) return `${why}\n\nI couldn’t find pages that match. Try other words from the topic, or add the textbook in the Textbooks tab.`;
  return `${why}\n\n${hits.map((h) => `**${h.title}, p. ${h.page}**\n\n${h.text.replace(/\$/g, '＄')}`).join('\n\n')}`;
}
