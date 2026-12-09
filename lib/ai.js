// Optional AI, free and local: talks to Ollama (https://ollama.com) running on
// this computer. No API key, no account, no cost. If Ollama isn't running, the
// rest of the app keeps working in textbook mode (see offline.js).

const baseUrl = () => (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');

export class TutorError extends Error {}

// Pick a sensible installed model when OLLAMA_MODEL isn't set: prefer the
// stronger general models, never an embedding-only model.
const PREFER = [/^qwen/, /^llama3\.1|^llama3:/, /^gemma/, /^mistral|^phi/, /^llama/];
function pickModel(names) {
  const usable = names.filter((n) => !/embed|minilm|bge/i.test(n));
  for (const re of PREFER) {
    const hit = usable.find((n) => re.test(n));
    if (hit) return hit;
  }
  return usable[0] || null;
}

const statusCache = new Map(); // url -> {at, value}

/** {available, model, vision, reason}; reason is online | not-running | no-models | model-missing | '' */
export async function aiStatus({ fresh = false } = {}) {
  // On Vercel there is no Ollama next to the app (unless OLLAMA_URL names one).
  if (process.env.VERCEL && !process.env.OLLAMA_URL) return { available: false, model: null, vision: false, reason: 'online' };
  const url = baseUrl();
  const hit = statusCache.get(url);
  if (!fresh && hit && Date.now() - hit.at < 15000) return hit.value;
  const value = { available: false, model: null, vision: false, reason: '' };
  try {
    const res = await fetch(url + '/api/tags', { signal: AbortSignal.timeout(2000) });
    const names = ((await res.json()).models || []).map((m) => m.name);
    const want = process.env.OLLAMA_MODEL;
    const model = want ? names.find((n) => n === want || n === `${want}:latest`) : pickModel(names);
    if (!names.length) value.reason = 'no-models';
    else if (!model) value.reason = 'model-missing';
    else {
      value.available = true;
      value.model = model;
      try {
        const show = await fetch(url + '/api/show', { method: 'POST', body: JSON.stringify({ model }), signal: AbortSignal.timeout(4000) });
        value.vision = ((await show.json()).capabilities || []).includes('vision');
      } catch {
        // Older Ollama: no capability list, so assume no image support.
      }
    }
  } catch {
    value.reason = 'not-running';
  }
  statusCache.set(url, { at: Date.now(), value });
  return value;
}

export function friendlyError(err) {
  if (err instanceof TutorError) return err.message;
  if (err?.name === 'AbortError') return 'Stopped.';
  if (err?.name === 'TimeoutError') return 'The local AI took too long. Try a shorter request, or a smaller model.';
  if (err instanceof TypeError) return 'Could not reach Ollama. Open Ollama from the Start menu, then try again.';
  return err?.message || 'Something went wrong.';
}

async function failure(res) {
  const body = await res.json().catch(() => ({}));
  statusCache.clear();
  return new TutorError(`The local AI reported a problem: ${body.error || res.status}`);
}

// Thinking models (qwen3, deepseek-r1 …) may wrap their reasoning in <think> tags.
const visible = (raw) => raw.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<think>[\s\S]*$/, '').replace(/^\s+/, '');

async function* ndjson(body) {
  const dec = new TextDecoder();
  let buf = '';
  for await (const chunk of body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) yield JSON.parse(line);
    }
  }
  if (buf.trim()) yield JSON.parse(buf);
}

export const tutorSystem = (moduleName) => `You are "My Teacher", a patient tutor for a second-year BSc IT (Data Science) student in South Africa who works full-time and studies in short evening sessions. The module is: ${moduleName}.

How to teach:
- Start from exactly what the student asked. Build intuition first, then the method, then one short worked example when it helps.
- When textbook passages are given, base the answer on them, use the book's terms, and cite pages like [p. 112]. If they don't cover the question, say so in one line and answer from general knowledge.
- Maths in LaTeX: $...$ inline and $$...$$ on its own line. Show every algebra step. Double-check arithmetic before you answer.
- Code in fenced blocks: Python unless the module needs another language (SQL for databases, HTML/CSS/JS for web).
- If the student shares their own working, find the first wrong step and explain why before giving the fix.
- End with one short check question, unless the student asked for something else.
- Keep it under about 350 words unless asked for more.

The student's maths background: they stopped school Mathematics after Grade 9, so they may not know Grade 10-12 rules (factorising, exponent laws, functions, graphs). Whenever maths comes up, name each rule as you use it and explain it in plain words the first time, show every step without skipping, and if a topic depends on school maths they may have missed, say which basic skill it needs.`;

/**
 * Stream one tutor answer from the local model. `history` is earlier turns
 * ({role, text}); `passages` is retrieved textbook text. Calls onText(delta)
 * as text arrives; resolves {text, truncated}. A thrown error carries
 * `partial`, the text shown so far.
 */
export async function tutorAnswer({ moduleName, history, question, passages, image, signal, onText }) {
  const st = await aiStatus();
  if (!st.available) throw new TutorError('The local AI is not available.');
  const messages = [{ role: 'system', content: tutorSystem(moduleName) }];
  for (const turn of history) if (turn.text) messages.push({ role: turn.role, content: turn.text });
  const intro = passages
    ? `Textbook passages that may help (page numbers are PDF pages):\n\n${passages}\n\n`
    : '(No textbook passages are available for this question.)\n\n';
  const last = { role: 'user', content: intro + 'Student: ' + question };
  if (image && st.vision) {
    last.images = [image.data];
    last.content += '\n\n(The student attached a photo: it may be a problem or their own working.)';
  }
  messages.push(last);

  let text = '';
  try {
    const res = await fetch(baseUrl() + '/api/chat', {
      method: 'POST',
      body: JSON.stringify({ model: st.model, messages, stream: true, options: { num_ctx: 8192 } }),
      signal,
    });
    if (!res.ok) throw await failure(res);
    let raw = '';
    let truncated = false;
    for await (const ev of ndjson(res.body)) {
      if (ev.error) throw new TutorError(`The local AI reported a problem: ${ev.error}`);
      raw += ev.message?.content || '';
      const now = visible(raw);
      if (now.length > text.length && now.startsWith(text)) {
        onText(now.slice(text.length));
        text = now;
      }
      if (ev.done) truncated = ev.done_reason === 'length';
    }
    if (!text) throw new TutorError('The local AI returned an empty answer. Try asking in a different way.');
    return { text, truncated };
  } catch (err) {
    err.partial = text;
    throw err;
  }
}

// Ask for JSON that follows `schema` (Ollama structured outputs).
async function structured(prompt, schema) {
  const st = await aiStatus();
  if (!st.available) throw new TutorError('The local AI is not available.');
  const res = await fetch(baseUrl() + '/api/chat', {
    method: 'POST',
    body: JSON.stringify({
      model: st.model,
      stream: false,
      format: schema,
      options: { num_ctx: 8192, temperature: 0.4 },
      messages: [{ role: 'user', content: prompt }],
    }),
    signal: AbortSignal.timeout(5 * 60 * 1000),
  });
  if (!res.ok) throw await failure(res);
  const content = visible((await res.json()).message?.content || '');
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new TutorError('The local AI returned something unreadable. Try again.');
  }
  return repairLatex(parsed);
}

// Models often write LaTeX in JSON with single backslashes, so "\frac", "\to",
// "\beta", "\rho" and "\neq" arrive as control characters. Put the backslashes back.
export function repairLatex(v) {
  if (Array.isArray(v)) return v.map(repairLatex);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, repairLatex(x)]));
  if (typeof v !== 'string') return v;
  let s = v.replace(/\f(?=[a-z])/g, '\\f').replace(/\t(?=[a-z])/g, '\\t').replace(/\x08(?=[a-z])/g, '\\b').replace(/\r(?=[a-z])/g, '\\r');
  // A newline before a letter is only a lost "\n…" command inside maths.
  s = s.replace(/\$[^$]*\$/g, (m) => m.replace(/\n(?=(eq|e\b|abla|u\b|ot|i\b|leq|geq|mid))/g, '\\n'));
  return s;
}

const QUIZ_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          q: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          answer: { type: 'integer' },
          why: { type: 'string' },
          page: { type: ['integer', 'null'] },
        },
        required: ['q', 'options', 'answer', 'why', 'page'],
      },
    },
  },
  required: ['questions'],
};

const CARDS_SCHEMA = {
  type: 'object',
  properties: {
    cards: { type: 'array', items: { type: 'object', properties: { q: { type: 'string' }, a: { type: 'string' } }, required: ['q', 'a'] } },
  },
  required: ['cards'],
};

export const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export async function writeQuiz({ moduleName, topic, n, passages }) {
  const prompt = `Write ${n} multiple-choice questions for a university student studying "${moduleName}"${topic ? `, on: ${topic}` : ''}.
${passages ? `Base every question on these textbook pages:\n\n${passages}\n\n` : 'No textbook pages are available, so use standard first- and second-year university content for this module.\n\n'}Mix recall with application. Four options each, exactly one correct. Check that the option marked correct really is correct. Write maths in LaTeX with $...$.
"answer" is the 0-based index of the correct option. "why" shows the right way to get the answer, step by step: 2 to 4 short numbered steps, each on its own line, ending with why the tempting wrong option is wrong. "page" is the PDF page the question came from, or null.`;
  const out = await structured(prompt, QUIZ_SCHEMA);
  const qs = (Array.isArray(out?.questions) ? out.questions : [])
    .filter((q) => q && q.q && Array.isArray(q.options) && q.options.length >= 2 && Number.isInteger(q.answer) && q.options[q.answer] != null)
    .slice(0, n)
    .map((q) => {
      // Shuffle so the right answer isn't always in the same position.
      const opts = shuffle(q.options.map((t, j) => ({ t: String(t), ok: j === q.answer })));
      return { q: String(q.q), options: opts.map((o) => o.t), answer: opts.findIndex((o) => o.ok), why: String(q.why || ''), page: Number.isInteger(q.page) ? q.page : null };
    });
  if (!qs.length) throw new TutorError('The local AI returned no usable questions. Try again.');
  return qs;
}

export async function writeCards({ moduleName, topic, passages }) {
  const prompt = `Write 10 flashcards for a university student studying "${moduleName}"${topic ? `, on: ${topic}` : ''}.
${passages ? `Base them on these textbook pages:\n\n${passages}\n\n` : 'No textbook pages are available, so use standard university content for this module.\n\n'}Each card tests one idea: a definition, a formula and when to use it, a step in a method, or a common mistake. "q" is a short question; "a" is a concise answer of at most 3 sentences. Maths in LaTeX with $...$.`;
  const out = await structured(prompt, CARDS_SCHEMA);
  const cards = (Array.isArray(out?.cards) ? out.cards : []).filter((c) => c && c.q && c.a).slice(0, 15);
  if (!cards.length) throw new TutorError('The local AI returned no usable cards. Try again.');
  return cards.map((c) => ({ q: String(c.q), a: String(c.a) }));
}
