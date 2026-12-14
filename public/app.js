// My Teacher: browser side. Talks to the server in server.js (on this computer, or on Vercel).
{
const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pad = (n) => String(n).padStart(2, '0');
const fmtD = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => fmtD(new Date());
const shift = (ds, n) => { const [y, m, d] = ds.split('-').map(Number); return fmtD(new Date(y, m - 1, d + n)); };
const rid = () => (Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)).replace(/[^a-z0-9]/g, '');
const fmtMin = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);
const LS = {
  get(k, f) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : f; } catch { return f; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const YEARS = { 1: 'Carry-over from Year 1', 2: 'Year 2', 3: 'Year 3' };
const ZC = { 1: 'var(--red)', 2: 'var(--blue)', 3: 'var(--teal)' };
const STAT = { todo: 'To do', now: 'Studying', done: 'Passed' };

let S = { modules: [], log: {}, mins: {} }, BOOKS = [], CARDS = [], AI = { available: false, model: null, vision: false, reason: '' };
let ready = false, tab = 'tutor', ctl = null, REV = null, T = LS.get('mt_timer', null);
let PRAC = null, PLAN = null, BOOKF = null; // practice.js, plan.js and books.js, loaded at start
let ONLINE = false, USER = null; // data kept in Supabase, and who is signed in
const CHAT = {}, QUIZ = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- team colours ---------- */
function setClub(club, save = true) {
  const c = club === 'chelsea' ? 'chelsea' : 'pirates';
  document.documentElement.dataset.theme = c;
  // The colour of the phone's status bar, and of the window bar of the installed app.
  $('meta[name=theme-color]')?.setAttribute('content', c === 'chelsea' ? '#021a42' : '#0b0b0c');
  if (save) try { localStorage.setItem('mt_theme', c); } catch {}
  document.querySelectorAll('[data-club]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.club === c));
}
setClub(document.documentElement.dataset.theme, false);

/* ---------- toast + server calls ---------- */
let toastT = 0;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 3500); }

// A request that got no answer. The local server is plain http; the online
// version is https (and the installed app can open it with no connection).
const noServer = () =>
  location.protocol === 'http:' ? 'The My Teacher server is not running. Start it again with start.bat.'
  : navigator.onLine === false ? 'You’re offline. Connect to the internet and try again.'
  : 'Can’t reach My Teacher. Check your internet connection and try again.';
// A 401 from the online version means the sign-in has run out: show the sign-in form.
function signedOut(res, data) {
  if (res.status !== 401 || !data?.login) return null;
  showLogin();
  const e = new Error(data.error || 'Please sign in.');
  e.login = true;
  return e;
}
// Errors carry .offline (no answer at all) or .status and .data (the server's answer).
async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw Object.assign(new Error(noServer()), { offline: true });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(signedOut(res, data) || new Error(data.error || `Server error ${res.status}`), { status: res.status, data });
  return data;
}
// No answer, or the server failed (e.g. it can't reach the database): worth trying again later.
const unreachable = (e) => !!e.offline || e.status >= 500;
// Read a streamed response of JSON lines.
async function* lines(res) {
  const rd = res.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await rd.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) yield JSON.parse(l); }
  }
  if (buf.trim()) yield JSON.parse(buf);
}

/* ---------- data on this device, and sending changes ---------- */
// The data last loaded is kept on this device (sync.js), so the app opens
// with no connection too. Changes are made here first, then sent: the state
// (modules, plan, study log…) as a whole, every other change as a request in
// a queue. Both wait on this device while the server can't be reached.
let SYNC = null, LOCAL = null; // sync.js, and its store on this device
let BASE = null, SREV = null; // the state as the server last had it, and its version
let DIRTY = false, OPS = []; // the state has changes to send; other changes to send, oldest first
let OFFLINE = false, NETWHY = '', SYNCED_AT = 0; // the server can't be reached, why, and when data last came from it

function keep() {
  LOCAL?.set('copy', { owner: USER || 'local', user: USER, online: ONLINE, state: S, base: BASE, rev: SREV, dirty: DIRTY, ops: OPS, books: BOOKS, cards: CARDS, at: SYNCED_AT }).catch(() => {});
}
let saveT = 0;
function saveState() {
  DIRTY = true; drawSync();
  clearTimeout(saveT);
  saveT = setTimeout(saveNow, 400);
}
function saveNow() { clearTimeout(saveT); saveT = 0; keep(); kick(); }
// A change for the server; a later change to the same thing replaces it.
function send(method, url, body) {
  OPS = OPS.filter((o) => o.url !== url);
  OPS.push({ method, url, body });
  keep(); drawSync(); kick();
}
const putCard = (c) => send('PUT', '/api/cards/' + c.id, c);
const kick = () => (OFFLINE ? reconnect() : flush());

// Sending and loading take turns (one lane), so fresh server data never
// lands in the middle of a save. A call while one is waiting to start joins it.
let lane = Promise.resolve(), flushQ = null, reconQ = null;
const inLane = (fn) => { const p = lane.then(fn); lane = p.catch(() => {}); return p; };
function flush() {
  if (!ready) return Promise.resolve();
  return (flushQ ??= inLane(() => { flushQ = null; return flushNow(); }));
}
// Send the changes that are waiting. If the server can't be reached they stay
// on this device, and reconnect() sends them later.
async function flushNow() {
  try {
    while (DIRTY || OPS.length) await (DIRTY ? pushState() : sendOp(OPS[0]));
  } catch (e) {
    if (e.login) return;
    if (unreachable(e)) goOffline(e); else toast(e.message);
  } finally {
    keep(); drawSync();
  }
}
async function pushState() {
  for (let tries = 0; ; tries++) {
    DIRTY = false;
    const sent = JSON.parse(JSON.stringify(S));
    try {
      SREV = (await api('PUT', '/api/state', { state: sent, rev: SREV })).rev;
      BASE = sent;
      return;
    } catch (e) {
      DIRTY = true;
      if (e.status === 409 && e.data?.state && tries < 3) {
        // It changed on another device too: merge the two, then send that.
        S = SYNC.mergeState(BASE ?? e.data.state, S, e.data.state);
        BASE = e.data.state; SREV = e.data.rev;
        route();
        continue;
      }
      if (!e.login && !unreachable(e) && e.status !== 409) { DIRTY = false; toast(e.message); return; } // refused: don't send it again
      throw e;
    }
  }
}
async function sendOp(o) {
  try {
    await api(o.method, o.url, o.body);
  } catch (e) {
    if (e.login || unreachable(e)) throw e;
    toast(e.message); // refused (say, it was already deleted): drop it rather than retry forever
  }
  OPS = OPS.filter((x) => x !== o);
}

// Fresh data from the server, with this device's unsent changes laid over it.
// Returns whether anything on screen changes.
function takeServer(d) {
  const before = [S, BOOKS, CARDS], aiWas = AI.available;
  S = DIRTY ? SYNC.mergeState(BASE ?? d.state, S, d.state) : d.state;
  BASE = d.state; SREV = d.rev;
  ({ books: BOOKS, cards: CARDS } = SYNC.applyOps(d, OPS));
  AI = d.ai; ONLINE = d.online; USER = d.user; SYNCED_AT = Date.now();
  pruneKept();
  keep();
  return aiWas !== AI.available || !SYNC.same(before, [S, BOOKS, CARDS]);
}

let retryT = 0;
function goOffline(e) {
  NETWHY = !e.offline ? 'data' : location.protocol === 'http:' ? 'server' : 'net';
  if (!OFFLINE) {
    OFFLINE = true;
    clearInterval(retryT);
    retryT = setInterval(reconnect, 30000);
    AI = { ...AI, available: false };
  }
  drawNet(); drawAi();
}
// Back online? Load what changed elsewhere meanwhile, then send what's waiting.
function reconnect() {
  if (!ready) return Promise.resolve();
  return (reconQ ??= inLane(async () => {
    reconQ = null;
    try {
      const d = await api('GET', '/api/bootstrap');
      const waiting = DIRTY || OPS.length > 0, changed = takeServer(d);
      if (OFFLINE) {
        OFFLINE = false; clearInterval(retryT);
        toast(waiting ? 'Back online: sending the changes you made offline.' : 'Back online.');
      }
      drawNet(); drawAi();
      if (changed) route();
    } catch (e) {
      if (e.login) return;
      if (unreachable(e)) goOffline(e); else toast(e.message);
      return;
    }
    await flushNow();
  }));
}
addEventListener('online', () => (ready ? reconnect() : retryBoot()));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { if (saveT) saveNow(); } // the app may be closed next
  else if (OFFLINE) reconnect();
});

function drawSync() {
  if (!ready) return;
  const waiting = DIRTY || OPS.length > 0;
  $('#sync').textContent = OFFLINE ? (waiting ? 'Offline · changes kept on this device' : 'Offline') : waiting ? 'Saving…' : ONLINE ? 'Saved online' : 'Saved on this computer';
}
function drawNet() {
  const bar = $('#netbar');
  bar.hidden = !OFFLINE;
  if (OFFLINE) {
    const why = NETWHY === 'server' ? 'The My Teacher server isn’t running (start it with start.bat).' : NETWHY === 'data' ? 'Your online data can’t be reached right now.' : 'You’re offline.';
    const when = SYNCED_AT ? ` from ${new Date(SYNCED_AT).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : '';
    bar.innerHTML = `${esc(why)} You’re using the copy kept on this device${esc(when)}. Your plan, flashcards, maths practice, the timer and books kept for offline all work, and your changes are sent when the connection is back. The tutor, quizzes and search need a connection. <button type="button" class="link" id="netretry">Try now</button>`;
  }
  drawSync();
}

// A GET whose last answer is kept on this device, for when the server can't be reached.
async function apiKept(url) {
  try {
    const d = await api('GET', url);
    LOCAL?.set('get:' + url, d).catch(() => {});
    return d;
  } catch (e) {
    if (!unreachable(e)) throw e;
    const d = await LOCAL?.get('get:' + url).catch(() => null);
    if (d) return d;
    throw e;
  }
}

async function boot() {
  try {
    if (!PRAC) [PRAC, PLAN, BOOKF, SYNC] = await Promise.all([import('./practice.js'), import('./plan.js'), import('./books.js'), import('./sync.js')]);
  } catch {
    toast('Part of the app failed to load. Refresh the page.');
  }
  LOCAL ??= SYNC?.localStore();
  // What this device kept last time: used if the server can't be reached, and
  // any changes in it that weren't sent yet are sent either way.
  const copy = await LOCAL?.get('copy').catch(() => null);
  if (copy) ({ state: S, base: BASE, rev: SREV, dirty: DIRTY, ops: OPS, books: BOOKS, cards: CARDS, user: USER, online: ONLINE, at: SYNCED_AT } = copy);
  try {
    const d = await api('GET', '/api/bootstrap');
    if (copy && copy.owner !== (d.user || 'local')) { DIRTY = false; OPS = []; } // another account's changes: not for this one
    takeServer(d);
  } catch (e) {
    if (e.login) return;
    if (!copy || !unreachable(e)) return notLoaded(e.message);
    goOffline(e);
  }
  ready = true;
  $('.timer').style.visibility = '';
  drawAi(); drawNet(); route();
  if (!OFFLINE && (DIRTY || OPS.length)) flush();
}
// Nothing kept on this device and no server: show that rather than an empty
// home screen, where a change would be saved over the real data.
function notLoaded(msg) {
  $('#sync').textContent = navigator.onLine === false ? 'Offline' : 'Not loaded';
  $('.timer').style.visibility = 'hidden';
  app.innerHTML = `<section class="band" id="notloaded"><h1>My Teacher</h1><p class="lede">${esc(msg)}</p>
   <p class="small">${navigator.onLine === false ? 'Your modules will load by themselves when you’re back online.' : ''}</p>
   <button type="button" class="primary" id="reboot">Try again</button></section>`;
}
function retryBoot() {
  if (!$('#notloaded')) return;
  app.innerHTML = '<section class="band"><h1>My Teacher</h1><p class="lede">Loading your modules…</p></section>';
  $('#sync').textContent = 'Loading…';
  boot();
}
const AI_HELP = {
  online: 'Online version: there is no AI here, so the tutor quotes your textbook and quizzes are built from its sentences. For explained answers, run My Teacher on your computer with Ollama open.',
  'not-running': 'Textbook mode: the tutor quotes your textbook and quizzes are built from its sentences. For explained answers from a free AI on this computer, open <b>Ollama</b> from the Start menu, then press Check again.',
  'no-models': 'Textbook mode: Ollama is running but has no AI model yet. In a terminal run <code>ollama pull llama3.2</code> (a free 2 GB download), then press Check again.',
  'model-missing': 'Textbook mode: the model named in OLLAMA_MODEL in your <code>.env</code> file isn’t installed in Ollama. Fix the name or remove that line, restart the app, then press Check again.',
};
function drawAi() {
  const bar = $('#aibar');
  bar.hidden = AI.available || OFFLINE; // offline, the offline bar says it all
  if (!AI.available) bar.innerHTML = AI.reason === 'online' ? AI_HELP.online : `${AI_HELP[AI.reason] || AI_HELP['not-running']} <button type="button" class="link" id="aicheck">Check again</button>`;
  const where = ONLINE ? 'Your data is kept in your own Supabase database.' : 'Your data stays in the app\'s data folder.';
  $('#foot').innerHTML = esc(AI.available
    ? `Free local AI: ${AI.model} via Ollama. Small models make mistakes, so check answers against your textbook. ${where}`
    : `Running in textbook mode, no AI. ${where}`) +
    (USER ? `<br>Signed in as ${esc(USER)}. <button type="button" class="link" id="signout">Sign out</button>` : '');
}

/* ---------- sign-in (online version only) ---------- */
function showLogin(msg = '') {
  ready = false;
  $('#sync').textContent = 'Signed out';
  $('.timer').style.visibility = 'hidden';
  $('#aibar').hidden = true;
  $('#foot').textContent = '';
  if ($('#loginf')) { $('#lerr').textContent = msg; return; }
  app.innerHTML = `<section class="band"><h1>My Teacher</h1><p class="lede">Sign in to open your modules.</p></section>
  <form id="loginf" class="panel login">
   <label for="lemail">Email address</label><input id="lemail" type="email" autocomplete="username" required>
   <label for="lpass">Password</label><input id="lpass" type="password" autocomplete="current-password" required>
   <button>Sign in</button><p id="lerr" class="small" role="alert">${esc(msg)}</p>
  </form>`;
  $('#lemail').focus();
}
async function signIn() {
  const btn = $('#loginf button');
  btn.disabled = true; $('#lerr').textContent = 'Signing in…';
  try {
    await api('POST', '/api/login', { email: $('#lemail').value.trim(), password: $('#lpass').value });
    app.innerHTML = '<section class="band"><h1>My Teacher</h1><p class="lede">Loading your modules…</p></section>';
    boot();
  } catch (e) {
    if (!$('#loginf')) return;
    btn.disabled = false; $('#lerr').textContent = e.message;
  }
}
// Signing out needs the server (it ends the session) and sends any waiting
// changes first, then removes everything this device kept of the account.
async function signOut() {
  if (saveT) saveNow();
  if (!OFFLINE) await flush();
  if (OFFLINE || DIRTY || OPS.length) { toast(OFFLINE ? 'Connect to the internet to sign out.' : 'Some changes haven’t been sent yet. Try signing out again in a moment.'); return; }
  try { await api('POST', '/api/logout'); } catch (e) { if (!e.login) { toast(e.message); return; } }
  await LOCAL?.clear().catch(() => {});
  await globalThis.caches?.delete(BOOKS_CACHE).catch(() => {});
  for (const k of Object.keys(KEPT)) delete KEPT[k];
  LS.set('mt_kept', KEPT);
  S = { modules: [], log: {}, mins: {} }; BOOKS = []; CARDS = []; USER = null; RD = null; BASE = null; SREV = null;
  for (const k of Object.keys(CHAT)) delete CHAT[k];
  closePdfs();
  showLogin();
}
async function checkAi() {
  try { AI = await api('GET', '/api/ai'); } catch (e) { toast(e.message); return; }
  drawAi();
  toast(AI.available ? `Local AI ready: ${AI.model}` : 'Still no local AI found.');
  route();
}

/* ---------- maths + markdown ---------- */
const KOPT = { delimiters: [{ left: '$$', right: '$$', display: true }, { left: '\\[', right: '\\]', display: true }, { left: '\\(', right: '\\)', display: false }, { left: '$', right: '$', display: false }], throwOnError: false };
function renderMath(el) { if (el && window.renderMathInElement) try { window.renderMathInElement(el, KOPT); } catch {} }

// Tiny Markdown renderer: escapes everything first, keeps maths and code untouched.
function md(src) {
  const keep = [], hold = (h) => '\u0001' + (keep.push(h) - 1) + '\u0002';
  let s = String(src);
  s = s.replace(/```[\w+-]*\n?([\s\S]*?)(?:```|$)/g, (_, c) => '\n' + hold(`<pre><code>${esc(c.replace(/\n$/, ''))}</code></pre>`) + '\n');
  s = s.replace(/`([^`\n]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`));
  s = s.replace(/\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)[^$\n]+?\$/g, (x) => hold(esc(x)));
  s = esc(s);
  const inl = (t) => t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1<em>$2</em>').replace(/\[(p\.\s?\d+[^\]]{0,20})\]/g, '<span class="cite">$1</span>');
  let out = '', list = null, para = [], tbl = [];
  const fP = () => { if (para.length) { out += `<p>${inl(para.join('<br>'))}</p>`; para = []; } };
  const fL = () => { if (list) { out += `<${list.t}>${list.items.map((i) => `<li>${inl(i)}</li>`).join('')}</${list.t}>`; list = null; } };
  const fT = () => {
    if (!tbl.length) return;
    const rows = tbl.filter((r) => !/^\|?[\s:|-]+$/.test(r)).map((r) => r.replace(/^\||\|$/g, '').split('|').map((c) => inl(c.trim())));
    out += `<div class="scroll"><table>${rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${c}</td>` : `<th>${c}</th>`)).join('')}</tr>`).join('')}</table></div>`;
    tbl = [];
  };
  for (const raw of s.split('\n')) {
    const l = raw.trimEnd();
    let mm;
    if (/^\s*\|/.test(l)) { fP(); fL(); tbl.push(l.trim()); continue; }
    fT();
    if (!l.trim()) { fP(); fL(); continue; }
    if (/^\u0001\d+\u0002$/.test(l.trim()) && keep[+l.trim().slice(1, -1)].startsWith('<pre')) { fP(); fL(); out += l.trim(); continue; }
    if ((mm = l.match(/^(#{1,4})\s+(.*)/))) { fP(); fL(); out += `<h4>${inl(mm[2])}</h4>`; continue; }
    if ((mm = l.match(/^\s*([-*•]|\d+[.)])\s+(.*)/))) { fP(); const t = /\d/.test(mm[1]) ? 'ol' : 'ul'; if (!list || list.t !== t) { fL(); list = { t, items: [] }; } list.items.push(mm[2]); continue; }
    if (list && /^\s{2,}\S/.test(raw)) { list.items[list.items.length - 1] += ' ' + l.trim(); continue; }
    fL(); para.push(l);
  }
  fP(); fL(); fT();
  return out.replace(/\u0001(\d+)\u0002/g, (_, i) => keep[+i]);
}

/* ---------- router ---------- */
const cur = () => { const h = location.hash.slice(1); return h.startsWith('m-') ? S.modules.find((x) => x.id === h.slice(2)) : null; };
function route() { if (!ready) return; const m = cur(); if (m) viewModule(m); else viewHome(); drawBar(); }
addEventListener('hashchange', () => { REV = null; route(); scrollTo(0, 0); });

/* ---------- timer ---------- */
function drawBar() {
  $('#ttoday').textContent = 'Today ' + fmtMin(S.log[today()] || 0);
  const c = $('#tclock'), b = $('#tbtn');
  if (T) {
    const s = Math.max(0, Math.floor((Date.now() - T.start) / 1000)), h = Math.floor(s / 3600);
    c.textContent = (h ? h + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
    b.textContent = 'Stop and log'; b.classList.add('on');
  } else { c.textContent = ''; b.textContent = 'Start study session'; b.classList.remove('on'); }
}
setInterval(() => { if (T) drawBar(); }, 1000);
function toggleTimer() {
  if (!T) { T = { start: Date.now(), mod: cur()?.id || null }; LS.set('mt_timer', T); drawBar(); toast(T.mod ? 'Session started for ' + cur().name : 'Session started'); return; }
  const min = Math.min(600, Math.round((Date.now() - T.start) / 60000)), d = today(), mod = T.mod;
  T = null; LS.set('mt_timer', null);
  if (min >= 1) {
    S.log[d] = (S.log[d] || 0) + min;
    if (mod && S.modules.some((x) => x.id === mod)) S.mins[mod] = (S.mins[mod] || 0) + min;
    saveState(); toast(`Logged ${fmtMin(min)}. Well done.`);
  } else toast('Under a minute, so nothing was logged.');
  if (cur()) { drawBar(); const mm = $('#mmins'); if (mm) mm.textContent = fmtMin(S.mins[cur().id] || 0) + ' studied'; } else route();
}

/* ---------- home ---------- */
const dueCards = (mid) => { const t = today(); return CARDS.filter((c) => c.moduleId === mid && c.due <= t); };
const modBooks = (mid) => BOOKS.filter((b) => b.moduleId === mid);
function zone(y) {
  const ms = S.modules.filter((m) => m.year === y);
  if (!ms.length) return '';
  return `<div class="zone" style="--z:${ZC[y]}"><div class="zh"><h2>${YEARS[y]}</h2><span>${ms.filter((m) => m.status === 'done').length} of ${ms.length} passed</span></div>
  <ol class="line">${ms.map((m) => `<li class="st ${m.status}"><a href="#m-${esc(m.id)}"><i></i><span>${esc(m.name)}</span>${m.status === 'now' ? '<b>Studying now</b>' : ''}</a></li>`).join('')}</ol></div>`;
}
function heat() {
  const t = today(), [y, mo, d] = t.split('-').map(Number), dow = (new Date(y, mo - 1, d).getDay() + 6) % 7, n = 14 * 7 + dow + 1, start = shift(t, -(n - 1));
  let cells = '', week = 0, streak = 0;
  for (let i = 0; i < n; i++) {
    const ds = shift(start, i), v = S.log[ds] || 0, l = v === 0 ? '' : v < 20 ? 'l1' : v < 45 ? 'l2' : v < 90 ? 'l3' : 'l4';
    cells += `<i class="${l}${ds === t ? ' t' : ''}" title="${ds}: ${v} min"></i>`;
  }
  for (let i = 0; i <= dow; i++) week += S.log[shift(t, -i)] || 0;
  for (let i = S.log[t] ? 0 : 1; i < 400 && S.log[shift(t, -i)]; i++) streak++;
  const total = Object.values(S.log).reduce((a, b) => a + (+b || 0), 0);
  return `<h3>Study log</h3><div class="figs"><div><b>${fmtMin(week)}</b><span>this week</span></div><div><b>${streak} day${streak === 1 ? '' : 's'}</b><span>current streak</span></div><div><b>${fmtMin(total)}</b><span>all time</span></div></div>
  <div class="heat" role="img" aria-label="Minutes studied each day over the last 15 weeks">${cells}</div><p class="small">Each square is a day, Monday at the top. Use the session timer at the top to fill it in.</p>`;
}
function viewHome() {
  const ms = S.modules, left = ms.filter((m) => m.status !== 'done').length, done = ms.length - left, now = ms.filter((m) => m.status === 'now');
  const due = ms.map((m) => [m, dueCards(m.id).length]).filter((x) => x[1]);
  const plansOpen = !!$('#plans')?.open;
  app.innerHTML = `<section class="band head"><div class="wrap"><h1>${left} module${left === 1 ? '' : 's'} to go</h1>
  <p class="lede">${now.length ? 'Studying now: ' + now.map((m) => `<a href="#m-${esc(m.id)}">${esc(m.name)}</a>`).join(', ') : 'Pick a module on the map to start.'} · ${done} passed</p></div></section>
  ${PLAN ? `<section class="band" aria-label="Today"><div class="wrap">${todayHTML()}</div></section>` : ''}
  <section class="band" aria-label="Degree route map"><div class="wrap">${[1, 2, 3].map(zone).join('')}
  <p class="small mapnote">This module list came from an AI chat, not your academic record. Correct it under “Edit module list” once your student advisor confirms your credits.</p></div></section>
  <section class="band"><div class="wrap two"><div class="panel"><h3>Flashcards due today</h3>${due.length ? `<ul class="due">${due.map(([m, n]) => `<li><a href="#m-${esc(m.id)}" data-go="cards">${esc(m.name)}</a><b>${n}</b></li>`).join('')}</ul>` : '<p class="muted">Nothing due. Open a module and make cards from your textbook in its Flashcards tab.</p>'}</div>
  <div class="panel">${heat()}</div></div></section>
  <section class="band"><div class="wrap"><details class="panel edit"><summary>Edit module list</summary>
  <div class="scroll"><table><thead><tr><th>Module</th><th>Year</th><th>Status</th><th></th></tr></thead><tbody>${ms.map((m) => `<tr><td><label class="sr" for="n-${esc(m.id)}">Name</label><input id="n-${esc(m.id)}" data-f="name" data-id="${esc(m.id)}" value="${esc(m.name)}"></td>
  <td><select data-f="year" data-id="${esc(m.id)}" aria-label="Year">${[1, 2, 3].map((y) => `<option value="${y}"${m.year === y ? ' selected' : ''}>${YEARS[y]}</option>`).join('')}</select></td>
  <td><select data-f="status" data-id="${esc(m.id)}" aria-label="Status">${Object.entries(STAT).map(([k, v]) => `<option value="${k}"${m.status === k ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
  <td><button type="button" class="ghost" data-delmod="${esc(m.id)}">Remove</button></td></tr>`).join('')}</tbody></table></div>
  <form id="addmod" class="row" style="margin-top:14px"><div class="grow"><label for="newname">Add a module</label><input id="newname" placeholder="Module name" required></div>
  <div><label for="newyear">Year</label><select id="newyear">${[1, 2, 3].map((y) => `<option value="${y}"${y === 2 ? ' selected' : ''}>${YEARS[y]}</option>`).join('')}</select></div><button class="primary" style="align-self:end">Add</button></form>
  </details></div></section>`;
  if (plansOpen) $('#plans')?.setAttribute('open', '');
}

/* ---------- today's plan ---------- */
const DUE = (mid) => dueCards(mid).length;
const modName = (mid) => S.modules.find((m) => m.id === mid)?.name || '';
// Keep today's plan up to date. Once a task is ticked the plan stays put for
// the day (only finished tasks are kept when it is rebuilt).
function refreshPlan(force = false) {
  if (!PLAN) return;
  const t = today(), before = JSON.stringify(S.plan);
  let plan = S.plan?.date === t ? S.plan : null;
  if (plan) for (const k of plan.tasks) if (k.kind === 'cards' && !k.done && !DUE(k.mid)) k.done = true; // all reviewed
  const keep = plan ? plan.tasks.filter((k) => k.done) : [];
  if (!plan || force || !keep.length) S.plan = { date: t, tasks: PLAN.planTasks({ state: S, books: BOOKS, dueCount: DUE, today: t, keep }) };
  if (JSON.stringify(S.plan) !== before) saveState();
}
function setDone(key, done) {
  const k = S.plan?.date === today() && S.plan.tasks.find((x) => x.key === key);
  if (!k || k.done === done) return;
  k.done = done;
  if (k.kind === 'read') {
    // Ticking a reading task moves the bookmark on; unticking moves it back.
    const r = S.read[k.mid];
    if (done) S.read[k.mid] = { book: k.book, page: k.to + 1 };
    else if (r && r.book === k.book && r.page === k.to + 1) S.read[k.mid] = { book: k.book, page: k.from };
  }
  saveState();
}
const longDate = (ds) => { const [y, m, d] = ds.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' }); };
const inDays = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
function todayHTML() {
  refreshPlan();
  const t = today(), mins = S.week[PLAN.weekday(t)] || 0, tasks = S.plan.tasks;
  const doneMin = tasks.filter((k) => k.done).reduce((a, k) => a + k.min, 0), allMin = tasks.reduce((a, k) => a + k.min, 0);
  const active = S.modules.filter((m) => m.status === 'now');
  const soon = PLAN.upcoming(S, t);
  const notes = PLAN.paceNotes({ state: S, books: BOOKS, today: t });
  const body = !mins
    ? `<p class="muted">Rest day: nothing planned. Change your study week under “Plan settings” if you want to study today.</p>`
    : !tasks.length
      ? `<p class="muted">${active.length ? 'Nothing to plan yet.' : 'Open a module and press <b>Studying</b> to get a daily plan for it.'}</p>`
      : `<ul class="tasks">${tasks.map((k, i) => `<li class="task${k.done ? ' done' : ''}"><button type="button" class="tick" data-tick="${i}" aria-pressed="${k.done}" aria-label="${k.done ? 'Mark not done' : 'Mark done'}: ${esc(k.text)}">✓</button>
        <div class="grow"><b>${esc(k.text)}</b><small>${esc(modName(k.mid))} · about ${k.min} min</small></div>${k.done ? '' : `<button type="button" data-start="${i}">Start</button>`}</li>`).join('')}</ul>
        <p class="small">${doneMin} of ${allMin} minutes done. Start begins the session timer for that module.</p>`;
  return `<div class="panel today"><div class="th"><h2>Today</h2><span>${esc(longDate(t))} · ${mins ? `${mins} min planned` : 'rest day'}</span></div>
  ${body}
  ${notes.map((n) => `<p class="pace${n.tight ? ' tight' : ''}">${esc(n.text)}${n.tight ? ' That is more than your usual study time, so untick the chapters that aren’t in your exam (in each module’s Textbooks tab), or add time to your week.' : ''}</p>`).join('')}
  ${soon.length ? `<h3 class="soonh">Coming up</h3><ul class="soon">${soon.slice(0, 6).map((d) => `<li><b>${esc(d.label)}</b> ${esc(modName(d.moduleId))}<span>${esc(d.date)} · ${inDays(d.days)}</span></li>`).join('')}</ul>` : active.length ? '<p class="small">Add your test and exam dates under “Plan settings” so the plan knows what is most urgent.</p>' : ''}
  ${planSettings()}</div>`;
}
function planSettings() {
  const open = S.modules.filter((m) => m.status !== 'done');
  const withBooks = S.modules.filter((m) => m.status === 'now' && modBooks(m.id).length);
  const dates = [...S.dates].sort((a, b) => a.date.localeCompare(b.date));
  return `<details class="plans" id="plans"><summary>Plan settings</summary>
  <h3>Test and exam dates</h3>
  ${dates.length ? `<ul class="soon">${dates.map((d) => `<li><b>${esc(d.label)}</b> ${esc(modName(d.moduleId))}<span>${esc(d.date)}</span><button type="button" class="ghost" data-deldate="${esc(d.id)}">Remove</button></li>`).join('')}</ul>` : '<p class="small">None yet.</p>'}
  <form id="adddate" class="dateform"><div><label for="dmod">Module</label><select id="dmod">${open.map((m) => `<option value="${esc(m.id)}"${m.status === 'now' ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
  <div><label for="dlab">What</label><input id="dlab" list="dlabs" value="Exam" required maxlength="60"><datalist id="dlabs"><option>Exam</option><option>Test</option><option>Assignment</option><option>Project</option><option>Supplementary exam</option></datalist></div>
  <div><label for="ddate">Date</label><input id="ddate" type="date" min="${today()}" required></div><button class="primary">Add date</button></form>
  <h3>Minutes you can study each day</h3>
  <div class="week">${PLAN.DAYS.map((d, i) => `<div><label for="wk${i}">${d}</label><input id="wk${i}" type="number" min="0" max="600" step="5" inputmode="numeric" data-week="${i}" value="${S.week[i]}"></div>`).join('')}</div>
  <div class="row" style="margin-top:12px"><div><label for="pace">Minutes per textbook page</label><input id="pace" type="number" min="1" max="30" value="${S.pace}" style="width:120px"></div>
  <p class="small grow" style="margin:18px 0 0">Maths and dense technical pages often take 5 minutes or more. Adjust this after a week.</p></div>
  ${withBooks.length ? `<h3>Where you are in each book</h3>${withBooks.map((m) => { const pos = PLAN.readingPos(S, BOOKS, m.id), bs = modBooks(m.id); return `<div class="row readrow"><span class="grow">${esc(m.name)}</span>
    ${bs.length > 1 ? `<select data-readbook="${esc(m.id)}" aria-label="Book for ${esc(m.name)}">${bs.map((b) => `<option value="${esc(b.id)}"${b.id === pos.book.id ? ' selected' : ''}>${esc(b.title)}</option>`).join('')}</select>` : `<span class="small">${esc(pos.book.title)}</span>`}
    <label class="sr" for="rp-${esc(m.id)}">Next page to read</label><span class="small">next page</span><input id="rp-${esc(m.id)}" type="number" min="1" max="${pos.book.pages}" data-readpage="${esc(m.id)}" value="${pos.page}" style="width:100px">
    <a class="small" href="#m-${esc(m.id)}" data-go="books">${chapterSummary(m)}</a></div>`; }).join('')}
    <p class="small">PDF page numbers, as shown in the Read tab. Ticking a reading task moves this on.</p>` : ''}
  <p style="margin-top:14px"><button type="button" id="replan">Rebuild today’s plan</button></p></details>`;
}
// "6 of 13 chapters" for a module's books, or how to get chapters.
function chapterSummary(m) {
  let on = 0, all = 0;
  for (const b of PLAN.moduleBooks(S, BOOKS, m.id)) { const ch = PLAN.pickedChapters(S, b); all += ch.length; on += ch.filter((c) => c.on).length; }
  return all ? `${on} of ${all} chapters in the plan: choose` : 'Attach the PDF to plan by chapter';
}
function startTask(k) {
  const m = S.modules.find((x) => x.id === k.mid);
  if (!m) return;
  if (!T) { T = { start: Date.now(), mod: m.id }; LS.set('mt_timer', T); }
  if (k.kind === 'cards') tab = 'cards';
  else if (k.kind === 'practice') { tab = 'practice'; PS = { topic: 'next', task: k.key }; }
  else if (k.kind === 'book') tab = 'books';
  else if (k.kind === 'quiz') { tab = 'quiz'; makeQuiz(m, '', 5, 'book', k.book ? { bookId: k.book, from: k.from, to: k.to } : null, k.key); }
  else if (k.kind === 'read') { tab = 'read'; RD = { mid: m.id, bookId: k.book, page: k.from, task: k.key, text: !!LS.get('mt_rdtext', false) }; }
  else tab = 'tutor';
  const there = location.hash === '#m-' + m.id;
  location.hash = '#m-' + m.id;
  if (there) route(); // already on this module: no hashchange, so draw it now
  if (k.kind === 'read') toast(`Timer started. Read p. ${k.from}–${k.to}, then press “I’ve read” under the page.`);
  else toast('Timer started for ' + m.name);
  if (k.kind === 'tutor') setTimeout(() => { const q = $('#q'); if (q && !q.value) { q.value = 'Teach me the first topic of this module from scratch, then give me 2 practice questions.'; q.focus(); } }, 50);
}

/* ---------- module page ---------- */
const TABS = [['tutor', 'Tutor'], ['read', 'Read'], ['quiz', 'Practice quiz'], ['practice', 'Maths practice'], ['cards', 'Flashcards'], ['books', 'Textbooks']];
const hasPractice = (m) => !!PLAN?.isMaths(m);
const tabsFor = (m) => TABS.filter(([k]) => k !== 'practice' || hasPractice(m));
function viewModule(m) {
  const nb = modBooks(m.id).length;
  if (!tabsFor(m).some(([k]) => k === tab)) tab = 'tutor';
  const nd = PLAN ? PLAN.upcoming(S, today()).find((d) => d.moduleId === m.id) : null;
  app.innerHTML = `<section class="band mhead" style="--z:${ZC[m.year]}"><div class="wrap"><a href="#" class="back">← All modules</a>
  <h1>${esc(m.name)}</h1><div class="meta"><span class="chip">${YEARS[m.year]}</span><span id="mmins">${fmtMin(S.mins[m.id] || 0)} studied</span><span>${nb} textbook${nb === 1 ? '' : 's'}</span>${nd ? `<span class="chip soonchip">${esc(nd.label)} ${inDays(nd.days)}</span>` : ''}</div>
  <div class="seg" role="group" aria-label="Module status">${Object.entries(STAT).map(([k, v]) => `<button type="button" data-status="${k}" aria-pressed="${m.status === k}">${v}</button>`).join('')}</div></div></section>
  <nav class="tabs band" role="tablist" aria-label="Study tools">${tabsFor(m).map(([k, v]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${tab === k}">${v}${k === 'cards' ? ` (${dueCards(m.id).length} due)` : ''}</button>`).join('')}</nav>
  <section class="band pane wrap" id="pane" style="margin:0 auto"></section>`;
  drawPane(m);
}
function drawPane(m) {
  const p = $('#pane');
  if (!p) return;
  document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === tab));
  // On a phone the tab strip scrolls sideways: keep the open tab in sight.
  const sel = document.querySelector('.tabs [aria-selected=true]'), strip = sel?.parentElement;
  if (sel) {
    const a = sel.getBoundingClientRect(), s = strip.getBoundingClientRect();
    if (a.left < s.left || a.right > s.right) strip.scrollLeft += a.left - s.left - 16;
  }
  ({ tutor: paneTutor, read: paneRead, quiz: paneQuiz, practice: panePractice, cards: paneCards, books: paneBooks })[tab](m, p);
}
const paneRefresh = (m, t) => { if (cur() === m && tab === t) drawPane(m); };

/* tutor */
const PRESETS = [['Explain from scratch', 'Explain this from scratch, as if I missed the lecture: '], ['Worked example', 'Give me a fully worked example, step by step, of: '], ['Check my working', 'Here is my working. Find the first mistake and explain it:\n'], ['Test me', 'Ask me 3 exam-style questions on this, one at a time, and mark my answers: '], ['Plan this module', 'Make me a 6-week study plan for this module, 45 minutes on weeknights and 2 hours on Saturday, using my textbook chapters if you can see them.']];
function msgHTML(x) {
  if (x.role === 'user') return `<div class="msg me">${esc(x.text)}${x.img ? '\n(photo attached)' : ''}</div>`;
  return `<div class="msg ai"${x.live ? ' id="live"' : ''}><div class="md">${x.text ? md(x.text) : '<p class="muted">Thinking…</p>'}</div>${x.err || x.note ? `<p class="err">${esc(x.err || x.note)}</p>` : ''}${x.sources?.length && x.text ? `<p class="src">From your textbook: ${x.sources.map(esc).join(' · ')}</p>` : ''}</div>`;
}
function starter(m) {
  const qs = m.id === 'math1a'
    ? ['I stopped maths after Grade 9. Which school maths skills do I need before calculus, in what order?', 'What is a limit, and how do I evaluate one when direct substitution gives 0/0?', 'Explain the chain rule with three examples that get harder.', 'How do I find the maximum and minimum of a function on a closed interval?']
    : [`What are the core ideas of ${m.name}, and which ones come up most in exams?`, 'Explain the hardest topic in this module simply, with an example.', 'What should I learn first in this module, and why?'];
  return `<div class="starter"><p class="muted">Ask anything about ${esc(m.name)}. Some ways to start:</p>${qs.map((q) => `<button type="button" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>`;
}
async function loadChat(m) {
  if (CHAT[m.id]) return;
  CHAT[m.id] = [];
  try { CHAT[m.id] = (await apiKept('/api/chat/' + m.id)).chat; } catch {}
  if (cur() === m && tab === 'tutor' && !ctl) redrawChat(m);
}
function paneTutor(m, p) {
  const fresh = !CHAT[m.id];
  if (fresh) loadChat(m);
  const chat = CHAT[m.id] || [];
  const nb = modBooks(m.id).length;
  const tip = !AI.available
    ? `<p class="note">Textbook mode: the tutor finds the pages of your textbook that answer your question.${nb ? '' : ' <button type="button" class="link" data-tab="books">Add your textbook</button> first.'}</p>`
    : !nb ? '<p class="note">No textbook added for this module yet, so answers come from the AI’s general knowledge. <button type="button" class="link" data-tab="books">Add your textbook</button> to get answers with page references.</p>' : '';
  p.innerHTML = `${tip}
  <div class="chat" id="chat" aria-live="polite">${chat.length ? chat.map(msgHTML).join('') : fresh ? '<p class="muted">Loading…</p>' : starter(m)}</div>
  <form id="askf" class="ask"><div class="presets">${PRESETS.map((t, i) => `<button type="button" data-preset="${i}">${t[0]}</button>`).join('')}</div>
  <label class="sr" for="q">Your question</label><textarea id="q" rows="3" placeholder="Ask about ${esc(m.name)}…  (Ctrl+Enter sends)"></textarea>
  <div class="row">${AI.vision ? '<label class="file"><input type="file" id="img" accept="image/jpeg,image/png,image/webp,image/gif"><span id="imgname">Attach a photo of a problem</span></label>' : ''}<span class="grow"></span>
  ${chat.length ? '<button type="button" id="clearchat" class="ghost">Clear chat</button>' : ''}<button type="button" id="stop" class="ghost"${ctl ? '' : ' hidden'}>Stop</button><button id="send" class="primary"${ctl ? ' disabled' : ''}>Ask</button></div></form>`;
  renderMath($('#chat'));
  if (chat.length) $('#chat').lastElementChild?.scrollIntoView({ block: 'nearest' });
}
function redrawChat(m) {
  const c = $('#chat');
  if (!c || cur() !== m || tab !== 'tutor') return;
  const chat = CHAT[m.id] || [];
  c.innerHTML = chat.length ? chat.map(msgHTML).join('') : starter(m);
  renderMath(c);
  const s = $('#send'), st = $('#stop');
  if (s) s.disabled = !!ctl;
  if (st) st.hidden = !ctl;
  c.lastElementChild?.scrollIntoView({ block: 'nearest' });
}
const readImage = (file) => new Promise((ok, no) => {
  if (file.size > 5 * 1024 * 1024) return no(new Error('That photo is over 5 MB. Take a smaller one or crop it.'));
  const r = new FileReader();
  r.onload = () => ok({ mediaType: file.type, data: String(r.result).split(',')[1] });
  r.onerror = () => no(new Error('Could not read that photo.'));
  r.readAsDataURL(file);
});
async function ask(m, text, file) {
  const chat = (CHAT[m.id] ??= []);
  let image = null;
  try { if (file) image = await readImage(file); } catch (e) { toast(e.message); return; }
  const question = text || 'Please help me with the problem in this photo.';
  chat.push({ role: 'user', text: question, img: !!image });
  const ai = { role: 'assistant', text: '', sources: [], live: true };
  chat.push(ai);
  ctl = new AbortController();
  redrawChat(m);
  try {
    const at = ASK_AT[m.id]; delete ASK_AT[m.id];
    const res = await fetch('/api/tutor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ moduleId: m.id, question, image, at }), signal: ctl.signal });
    if (!res.ok) { const data = await res.json().catch(() => ({})); throw signedOut(res, data) || new Error(data.error || `Server error ${res.status}`); }
    let pending = 0;
    for await (const ev of lines(res)) {
      if (ev.type === 'sources') ai.sources = ev.sources;
      else if (ev.type === 'text') {
        ai.text += ev.text;
        if (!pending) pending = requestAnimationFrame(() => { pending = 0; const el = $('#live .md'); if (el) el.innerHTML = md(ai.text); });
      } else if (ev.type === 'done') ai.note = ev.note;
      else if (ev.type === 'error') ai.err = ev.message;
    }
  } catch (e) {
    ai.err = e.name === 'AbortError' ? 'Stopped.' : e instanceof TypeError ? noServer() : e.message; // TypeError: no answer from the server
  }
  ai.live = false; ctl = null;
  redrawChat(m);
}

/* reader: a book's pages, from its PDF (kept online in blocks) or its text */
// RD: {mid, bookId, page, task, text}: the book and page on screen, the plan
// task being read (its key) and text-only mode, which uses less data.
let RD = null;
const RDPOS = LS.get('mt_rd', {}); // the last page read in each book
const ASK_AT = {}; // moduleId -> {bookId, page}: "Ask the tutor about this page"
let PDFJS = null, PDFDOC = null; // pdf.js, and the one book open in it: {key, doc, failed}
let rdDraw = 0; // bumped for every page drawn, so a slow page never covers a newer one
async function loadPdfjs() {
  if (!PDFJS) {
    PDFJS = await import('/vendor/pdfjs/pdf.min.mjs');
    PDFJS.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
  }
  return PDFJS;
}
function closePdfs() {
  if (PDFDOC) PDFDOC.doc.then((d) => d.destroy()).catch(() => {});
  PDFDOC = null;
}
// The pdf.js document of a book's PDF. `failed` rejects if a block can't be
// fetched; pdf.js would otherwise wait for it forever.
function openPdf(b) {
  const key = b.id + ':' + b.pdf.v;
  if (PDFDOC?.key === key) return PDFDOC;
  closePdfs();
  let fail;
  const failed = new Promise((_, no) => { fail = no; });
  failed.catch(() => {});
  const getBlock = async (i) => {
    const url = blockUrl(b, i);
    const kept = await globalThis.caches?.match(url, { cacheName: BOOKS_CACHE }).catch(() => null);
    if (kept) return kept.arrayBuffer();
    let res;
    try { res = await fetch(url); } catch { throw new Error(canKeep() && !isKept(b) ? 'This part of the book isn’t on this device. To read it offline, choose “Keep for offline” for the book in the Textbooks tab while you’re connected.' : noServer()); }
    if (!res.ok) { const d = await res.json().catch(() => ({})); throw signedOut(res, d) || new Error(d.error || `Server error ${res.status}`); }
    return res.arrayBuffer();
  };
  const entry = { key, failed };
  const onError = (e) => { if (PDFDOC === entry) PDFDOC = null; fail(e); };
  entry.doc = loadPdfjs().then((lib) => BOOKF.openBlocks(lib, b, getBlock, onError));
  entry.doc.catch(() => { if (PDFDOC === entry) PDFDOC = null; });
  PDFDOC = entry;
  return entry;
}
/* books kept on this device, for reading offline (online version only) */
// A PDF's blocks go in the browser's cache; a book without a PDF keeps its
// pages' text on this device, under the same keys the reader asks apiKept for.
const BOOKS_CACHE = 'mt-books'; // the service worker leaves this cache alone
const KEPT = LS.get('mt_kept', {}); // bookId -> the PDF version kept, or 'text'
const canKeep = () => ONLINE && !!globalThis.caches && !!LOCAL;
const isKept = (b) => KEPT[b.id] === (b.pdf ? b.pdf.v : 'text');
const blockUrl = (b, i) => `/api/books/${b.id}/pdf/${b.pdf.v}/${i}`;
let keeping = null; // {id, f}: the book being saved, and how far it got (0 to 1)
async function keepBook(m, b) {
  if (keeping) return toast('One book at a time: wait for the other one to finish.');
  keeping = { id: b.id, f: 0 };
  paneRefresh(m, 'books');
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear it when space runs low
  const step = (f) => { keeping.f = f; const el = $(`[data-keeping="${b.id}"]`); if (el) el.textContent = `Saving for offline… ${Math.round(f * 100)}%`; };
  try {
    if (b.pdf) {
      const cache = await caches.open(BOOKS_CACHE), n = Math.ceil(b.pdf.size / b.pdf.bs);
      let next = 0, done = 0;
      // Four blocks at a time. Blocks already here (an earlier try) are skipped.
      const worker = async () => {
        try {
          while (next < n) {
            const url = blockUrl(b, next++);
            if (!(await cache.match(url))) {
              let res;
              try { res = await fetch(url); } catch { throw new Error(noServer()); }
              if (!res.ok) { const d = await res.json().catch(() => ({})); throw signedOut(res, d) || new Error(d.error || `Server error ${res.status}`); }
              await cache.put(url, res);
            }
            step(++done / n);
          }
        } catch (e) { next = n; throw e; }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
    } else {
      for (let from = 1; from <= b.pages; from += 10) {
        const { pages } = await api('GET', `/api/books/${b.id}/text?from=${from}&to=${Math.min(b.pages, from + 9)}`);
        await Promise.all(pages.map((p) => LOCAL.set(`get:/api/books/${b.id}/text?from=${p.page}&to=${p.page}`, { pages: [p] })));
        step(Math.min(1, (from + 9) / b.pages));
      }
    }
    KEPT[b.id] = b.pdf ? b.pdf.v : 'text'; LS.set('mt_kept', KEPT);
    toast(`“${b.title}” is kept on this device for reading offline.`);
  } catch (e) {
    if (!e.login) toast(e.name === 'QuotaExceededError' ? 'There isn’t enough space on this device for this book.' : `Not finished: ${e.message} Try again to carry on where it stopped.`);
  } finally {
    keeping = null;
    paneRefresh(m, 'books');
  }
}
async function dropKept(id) {
  delete KEPT[id]; LS.set('mt_kept', KEPT);
  const cache = await globalThis.caches?.open(BOOKS_CACHE).catch(() => null);
  if (cache) for (const r of await cache.keys()) if (new URL(r.url).pathname.startsWith(`/api/books/${id}/`)) await cache.delete(r);
  await LOCAL?.delPrefix(`get:/api/books/${id}/`).catch(() => {});
}
// Books removed, or given a new PDF, since they were kept: free the space.
function pruneKept() {
  for (const id of Object.keys(KEPT)) {
    const b = BOOKS.find((x) => x.id === id);
    if (!b || !isKept(b)) dropKept(id);
  }
}
function keepButton(b) {
  if (!canKeep()) return '';
  const id = esc(b.id);
  if (keeping?.id === b.id) return `<span class="small" data-keeping="${id}" aria-live="polite">Saving for offline… ${Math.round(keeping.f * 100)}%</span>`;
  if (isKept(b)) return `<button type="button" class="ghost" data-unkeep="${id}">Don’t keep offline</button>`;
  return `<button type="button" class="ghost" data-keep="${id}">Keep for offline${b.pdf ? ` (${Math.max(1, Math.round(b.pdf.size / 1048576))} MB)` : ''}</button>`;
}

function readerBook(m) {
  const bs = PLAN.moduleBooks(S, BOOKS, m.id);
  if (!bs.length) return null;
  if (!RD || RD.mid !== m.id || !bs.some((b) => b.id === RD.bookId)) {
    const pos = PLAN.readingPos(S, BOOKS, m.id);
    RD = { mid: m.id, bookId: pos.book.id, page: Math.min(pos.book.pages, RDPOS[pos.book.id] || (pos.end ? 1 : pos.page)), task: null, text: !!LS.get('mt_rdtext', false) };
  }
  return bs.find((b) => b.id === RD.bookId);
}
function openReader(m, bookId, page) {
  const b = BOOKS.find((x) => x.id === bookId);
  if (!b) return;
  RD = { mid: m.id, bookId, page: Math.min(b.pages, Math.max(1, page || RDPOS[bookId] || 1)), task: null, text: !!LS.get('mt_rdtext', false) };
  tab = 'read';
  drawPane(m);
}
function paneRead(m, p) {
  const b = readerBook(m);
  if (!b) { p.innerHTML = '<p class="muted">No textbook for this module yet. <button type="button" class="link" data-tab="books">Add one in the Textbooks tab</button>.</p>'; return; }
  const bs = PLAN.moduleBooks(S, BOOKS, m.id), n = RD.page;
  const plan = S.plan?.date === today() ? S.plan.tasks : [];
  const task = RD.task ? plan.find((k) => k.key === RD.task) : null;
  const quizI = task?.done ? plan.findIndex((k) => k.kind === 'quiz' && k.mid === m.id && k.from === task.from && !k.done) : -1;
  const toc = b.toc || [], sec = PLAN.sectionAt(b, n), usePdf = !!b.pdf && !RD.text;
  const old = usePdf ? $('#rview canvas') : null; // keep the last page on screen until the next is drawn
  const nav = (d, label, aria) => `<button type="button" data-rgo="${d}" aria-label="${aria}"${(d < 0 ? n <= 1 : n >= b.pages) ? ' disabled' : ''}>${label}</button>`;
  p.innerHTML = `<div class="reader">
  <div class="rbar">
   ${bs.length > 1 ? `<select id="rbook" aria-label="Book">${bs.map((x) => `<option value="${esc(x.id)}"${x.id === b.id ? ' selected' : ''}>${esc(x.title)}</option>`).join('')}</select>` : `<b class="rtitle">${esc(b.title)}</b>`}
   ${toc.length ? `<select id="rtoc" aria-label="Go to a chapter or section"><option value="">${esc(sec || 'Go to a chapter…')}</option>${toc.map((x) => `<option value="${x.p}">${x.d ? '\u00a0\u00a0\u00a0' : ''}${esc(x.t)} · p. ${x.p}</option>`).join('')}</select>` : ''}
   <div class="pager">${nav(-1, '‹', 'Previous page')}<label class="sr" for="rpage">Page</label><input id="rpage" type="number" inputmode="numeric" min="1" max="${b.pages}" value="${n}"><span class="small">of ${b.pages}</span>${nav(1, '›', 'Next page')}</div>
  </div>
  ${task ? `<div class="rtask"><span class="grow"><b>Today:</b> ${esc(task.text)}${n >= task.from && n <= task.to ? ` · page ${n - task.from + 1} of ${task.to - task.from + 1}` : ''}</span>
   ${task.done ? `<span class="small">Done ✓ Bookmark moved to p. ${task.to + 1}.</span>${quizI >= 0 ? `<button type="button" class="primary" data-start="${quizI}">Quiz yourself on these pages</button>` : ''}` : `<button type="button" class="primary" id="rdone">I’ve read p. ${task.from}–${task.to}</button>`}</div>` : ''}
  <div id="rview" class="rview${usePdf ? '' : ' txt'}"></div>
  <div class="row rfoot">${nav(-1, '‹ Previous', 'Previous page')}${nav(1, 'Next ›', 'Next page')}<span class="grow"></span>
   ${b.pdf ? `<label class="chk"><input type="checkbox" id="rtext"${RD.text ? ' checked' : ''}> Text only (uses less data)</label>` : ''}
   ${AI.available ? '<button type="button" id="rask">Ask the tutor about this page</button>' : ''}</div>
  ${b.pdf ? '' : '<p class="small">This shows the book’s text only. <button type="button" class="link" data-tab="books">Attach its PDF</button> to see the real pages, with their pictures and maths.</p>'}
  </div>`;
  if (old) $('#rview').append(old);
  drawPage(b);
}
async function drawPage(b) {
  const el = $('#rview'), n = RD.page, my = ++rdDraw;
  if (!el) return;
  const stale = () => my !== rdDraw || !el.isConnected;
  try {
    if (b.pdf && !RD.text) {
      if (el.firstElementChild) el.firstElementChild.classList.add('stale');
      else el.innerHTML = '<p class="muted rload">Loading the page…</p>';
      const o = openPdf(b);
      const race = (pr) => Promise.race([pr, o.failed]);
      const doc = await race(o.doc);
      const page = await race(doc.getPage(n));
      if (stale()) return;
      const w = Math.min(el.clientWidth || 800, 1000), dpr = Math.min(2, window.devicePixelRatio || 1);
      const vp = page.getViewport({ scale: (w / page.getViewport({ scale: 1 }).width) * dpr });
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Page ${n} of ${b.title}. Tick “Text only” to read it as text.`);
      await race(page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise);
      page.cleanup();
      if (stale()) return;
      el.replaceChildren(c);
    } else {
      el.innerHTML = '<p class="muted rload">Loading the page…</p>';
      const { pages } = await apiKept(`/api/books/${b.id}/text?from=${n}&to=${n}`);
      if (stale()) return;
      const t = pages[0]?.text?.trim();
      el.innerHTML = t ? `<div class="md">${md(t.replace(/\$/g, '＄'))}</div>` : '<p class="muted">This page has no text: it may be a picture or a blank page.</p>';
    }
  } catch (e) {
    if (stale() || e.login) return;
    el.innerHTML = `<p class="warn">${esc(e.message || 'This page could not be shown.')} <button type="button" class="link" id="rretry">Try again</button></p>`;
  }
}
function turn(m, page) {
  const b = readerBook(m);
  if (!b) return;
  const n = Math.min(b.pages, Math.max(1, Math.round(page) || 1));
  if (n === RD.page) return;
  RD.page = n; RDPOS[b.id] = n; LS.set('mt_rd', RDPOS);
  // Keep the keyboard on the button that turned the page.
  const a = document.activeElement, where = a?.dataset?.rgo ? (a.closest('.rfoot') ? '.rfoot' : '.rbar') : null;
  drawPane(m);
  if (where) { const btn = $(`${where} [data-rgo="${a.dataset.rgo}"]`); if (btn && !btn.disabled) btn.focus({ preventScroll: true }); }
  const r = $('.reader');
  if (r && r.getBoundingClientRect().top < 0) r.scrollIntoView({ block: 'start' });
}

/* quiz */
function quizHTML(Q) {
  if (Q.loading) return `<p class="note">${Q.source === 'ai' ? 'The local AI is writing your quiz… this can take a minute or two.' : 'Building your quiz…'}</p>`;
  if (Q.err) return `<p class="warn">${esc(Q.err)}</p>`;
  const noteHtml = Q.note ? `<p class="note">${esc(Q.note)}</p>` : '';
  const ans = Q.picks.filter((x) => x != null).length, right = Q.qs.filter((q, i) => Q.picks[i] === q.answer).length, wrong = ans - right;
  return `${noteHtml}<p class="score">${right} of ${ans} right${ans < Q.qs.length ? ` · ${Q.qs.length - ans} to go` : ''}</p><ol class="qz">${Q.qs.map((q, i) => {
    const pk = Q.picks[i];
    return `<li><p class="qq">${i + 1}. ${esc(q.q)}</p><div class="opts">${q.options.map((o, j) => `<button type="button" data-qi="${i}" data-oj="${j}" class="${pk == null ? '' : j === q.answer ? 'right' : j === pk ? 'wrong' : ''}"${pk == null ? '' : ' disabled'}>${esc(o)}</button>`).join('')}</div>${pk != null ? `<div class="why"><p><b>${pk === q.answer ? 'Correct.' : `Not quite. The answer is: ${esc(q.options[q.answer])}`}</b>${q.page ? ` (p. ${esc(q.page)})` : ''}</p>${q.why ? md(q.why) : ''}</div>` : ''}</li>`;
  }).join('')}</ol>
  ${ans === Q.qs.length && wrong ? `<p style="margin-top:16px"><button type="button" class="primary" id="mk2cards">Turn my ${wrong} mistake${wrong === 1 ? '' : 's'} into flashcards</button></p>` : ''}`;
}
function paneQuiz(m, p) {
  const Q = QUIZ[m.id];
  p.innerHTML = `<form id="qzf" class="panel qform"><div><label for="qt">Topic</label><input id="qt" value="${esc(Q?.topic || '')}" placeholder="e.g. limits and continuity, or leave blank for a random section"></div>
  <div><label for="qn">Questions</label><select id="qn">${[5, 8, 12].map((n) => `<option${(Q?.n || 5) === n ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
  <div><label for="qs">Written by</label><select id="qs"><option value="book">Your textbook</option><option value="ai"${AI.available ? (Q?.source === 'ai' ? ' selected' : '') : ' disabled'}>Local AI${AI.available ? '' : ' (off)'}</option></select></div>
  <button class="primary"${Q?.loading ? ' disabled' : ''}>Make quiz</button></form>
  <div id="qz">${Q ? quizHTML(Q) : '<p class="muted">“Your textbook” builds fill-in-the-blank questions straight from your book’s sentences, so they can’t be wrong. “Local AI” writes varied questions, but small models sometimes make mistakes.</p>'}</div>`;
  renderMath($('#qz'));
}
// range: {bookId, from, to} to quiz on pages just read; task: today's plan task to tick when finished.
async function makeQuiz(m, topic, n, source, range = null, task = null) {
  QUIZ[m.id] = { topic, n, source, loading: true };
  paneRefresh(m, 'quiz');
  try {
    const { questions, note } = await api('POST', '/api/quiz', { moduleId: m.id, topic, n, source, ...(range || {}) });
    const pages = range ? `Questions from p. ${range.from}–${range.to}.` : '';
    QUIZ[m.id] = { topic, n, source, note: [pages, note].filter(Boolean).join(' '), task, qs: questions, picks: questions.map(() => null) };
  } catch (e) { QUIZ[m.id] = { topic, n, source, err: e.message }; }
  paneRefresh(m, 'quiz');
}

/* maths practice: problems and checking come from practice.js, no AI */
// topic: 'next' (the next step on the ladder), 'mixed', or a topic key.
let PS = { topic: 'next' }; // also {task, prob, input, tries, hints, res, err, shown, carded, n, right, lessons}
const PH = { expr: 'e.g. 6x^2 + 2x', antideriv: 'e.g. x^3 + 2ln(x)   (the + C is optional)', number: 'e.g. 3/4 or -5', numbers: 'e.g. 2, -3' };
function nextProblem() {
  const st = S.prac.topics;
  let k = PS.topic;
  if (k === 'next' || k === 'auto') k = PRAC.nextTopic(st);
  else if (k === 'mixed') {
    // Mix the topics already practised, so it is review, not new material.
    const seen = PRAC.TOPICS.filter(([t]) => st[t]?.n);
    const pool = seen.length ? seen : PRAC.TOPICS.slice(0, 1);
    k = pool[Math.floor(Math.random() * pool.length)][0];
  }
  newProblem(k);
}
function newProblem(k) {
  Object.assign(PS, { prob: PRAC.makeProblem(k), input: '', tries: 0, hints: 0, res: null, err: '', shown: false, carded: false, wrong: '' });
}
// The first attempt at each problem counts towards the topic's score, and
// only counts as right if no hints were used.
function record(m, ok) {
  const k = PS.prob.topic, t = (S.prac.topics[k] ??= { n: 0, ok: 0, last: '' });
  const was = PRAC.mastered(t);
  t.n++; if (ok) t.ok++;
  t.last = ((t.last || '') + (ok ? 'y' : 'n')).slice(-10);
  PS.n = (PS.n || 0) + 1; if (ok) PS.right = (PS.right || 0) + 1;
  if (S.prac.day !== today()) { S.prac.day = today(); S.prac.dayN = 0; }
  S.prac.dayN++;
  if (S.prac.dayN >= 10) { const x = S.plan?.tasks.find((y) => y.kind === 'practice' && y.mid === m.id); if (x) setDone(x.key, true); }
  if (!was && PRAC.mastered(t)) {
    const nx = PRAC.nextTopic(S.prac.topics);
    toast(`You’ve got ${PRAC.topicName(k)}!${PS.topic === 'next' && nx !== k ? ` Next step: ${PRAC.topicName(nx)}.` : ''}`);
  }
  saveState();
}
function panePractice(m, p) {
  if (!PRAC || !window.math) { p.innerHTML = '<p class="warn">The maths checker didn’t load. Refresh the page.</p>'; return; }
  if (!PS.prob) nextProblem();
  const P = PS.prob, st = S.prac.topics, locked = PS.res === true || PS.shown;
  const lessonOpen = (PS.lessons ??= {})[P.topic] ?? (st[P.topic]?.n || 0) < 3;
  const chip = (k, label) => `<button type="button" data-ptopic="${k}" aria-pressed="${PS.topic === k || (k === 'next' && PS.topic === 'auto')}">${label}</button>`;
  const tchip = ([k, label]) => chip(k, esc(label) + (PRAC.mastered(st[k]) ? ' <small>✓</small>' : st[k]?.n ? ` <small>${st[k].ok}/${st[k].n}</small>` : ''));
  const nx = PRAC.nextTopic(st);
  const result = PS.err ? `<p class="warn">${esc(PS.err)}</p>`
    : PS.res === true ? `<p class="good">Correct.${PS.hints && PS.tries === 1 ? ' Next time, try it before opening the hints.' : ' Well done.'}</p>`
    : PS.res === false ? `<p class="bad">Not quite: you answered <code>${esc(PS.wrong)}</code>. Here is the right way, step by step. Compare each step with your working to find where yours went differently, then try a similar one.</p>` : '';
  const allSteps = PS.shown || PS.res === true;
  const steps = allSteps ? P.steps : P.steps.slice(0, PS.hints);
  const sol = steps.length
    ? `<div class="sol"><p class="small" style="margin:8px 0 4px">${PS.res === false ? 'The right way, step by step' : allSteps ? 'Worked solution' : `Hint ${PS.hints} of ${P.steps.length}`}</p><ol>${steps.map((x) => `<li>${md(x)}</li>`).join('')}</ol>${allSteps ? `<p>Answer: $${P.ansTex}$</p>` : ''}</div>` : '';
  const moreHints = !locked && PS.hints < P.steps.length;
  p.innerHTML = `<div class="panel"><div class="row"><h3 class="grow" style="margin:0">Maths practice</h3><span class="small">${PS.n ? `${PS.right || 0} of ${PS.n} right this session` : ''}</span></div>
  <p class="small">It starts from the basics and builds up to Mathematics 1A. The computer makes each problem and checks your answer exactly; no AI is used, so the answers and worked solutions are always right. <b>Next step</b> moves you up the ladder once you get 4 of your last 5 right in a topic.</p>
  <div class="chips" role="group" aria-label="What to practise">${chip('next', `Next step: ${esc(PRAC.topicName(nx))}`)}${chip('mixed', 'Mixed review')}</div>
  <details class="ladder"${PS.ladder ? ' open' : ''}><summary>Choose a topic</summary>${PRAC.GROUPS.map(([g, ts]) => `<p class="small" style="margin:10px 0 2px">${esc(g)}</p><div class="chips" role="group" aria-label="${esc(g)}">${ts.map(tchip).join('')}</div>`).join('')}</details></div>
  <details class="panel lesson" id="lesson"${lessonOpen ? ' open' : ''}><summary>The rule: ${esc(PRAC.topicName(P.topic))}</summary><div class="md">${md(PRAC.LESSONS[P.topic] || '')}</div></details>
  <div class="panel prob"><p class="small">${esc(PRAC.topicName(P.topic))}</p><div class="pq md">${md(P.q)}</div>
  <form id="pf" class="row"><label class="sr" for="pa">Your answer</label><input id="pa" class="grow" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${PH[P.kind]}" value="${esc(PS.input)}"${locked ? ' disabled' : ''}>
  ${locked ? '' : '<button class="primary">Check</button>'}</form>
  <div id="pprev" class="pprev" aria-live="polite"></div>${result}${sol}
  <div class="row" style="margin-top:12px">${locked ? (PS.res === false ? '<button type="button" class="primary" id="psimilar">Try a similar one</button><button type="button" id="pnext">Next problem</button>' : '<button type="button" class="primary" id="pnext">Next problem</button>')
    : `${moreHints ? `<button type="button" id="phint">${PS.hints ? 'Next hint' : 'Hint'}</button>` : ''}${PS.tries || PS.hints ? '<button type="button" id="pshow">Show the full solution</button>' : ''}<button type="button" class="ghost" id="pskip">Skip</button>`}
  ${locked ? `<button type="button" id="pcard"${PS.carded ? ' disabled' : ''}>${PS.carded ? 'Saved as a flashcard' : 'Save as a flashcard'}</button>` : ''}</div></div>
  <details class="panel" style="margin-top:16px"><summary>How to type answers</summary><ul class="small">
  <li>Negative numbers: <code>-5</code>. Fractions: <code>3/4</code>, <code>-7/2</code>. Several answers: <code>2, -3</code>.</li>
  <li>Powers: <code>x^2</code>, <code>x^(-3)</code>, <code>x^(1/2)</code>. Multiply: <code>3x</code>, <code>2(x+1)</code>, <code>(x+2)(x-3)</code> or <code>3*x</code>.</li>
  <li>Functions need brackets: <code>sin(3x)</code>, <code>ln(x)</code>, <code>sqrt(2x+1)</code>, <code>e^(2x)</code>. Note <code>e^2x</code> means $e^2 \\cdot x$.</li>
  <li>You can start with <code>y =</code> or <code>x =</code>, and leave out <code>+ C</code>.</li>
  <li>The line under the box shows how your answer was read, so you can catch typing slips before you press Check.</li></ul></details>`;
  renderMath(p);
  drawPreview();
  if (!locked) $('#pa')?.focus({ preventScroll: true });
  else ($('#psimilar') || $('#pnext'))?.focus({ preventScroll: true });
}
function drawPreview() {
  const el = $('#pprev');
  if (!el || !PS.prob) return;
  const r = PRAC.preview(PS.prob, PS.input, window.math);
  if (r.error) { el.textContent = r.error; el.className = 'pprev err'; return; }
  el.className = 'pprev';
  if (!r.tex) { el.textContent = ''; return; }
  try { window.katex.render(r.tex, el, { throwOnError: false }); } catch { el.textContent = PS.input; }
}
function checkPractice(m) {
  if (PS.res === true || PS.shown) return;
  const r = PRAC.check(PS.prob, PS.input, window.math);
  if (r.error) { PS.err = r.error; return drawPane(m); }
  PS.err = '';
  if (!PS.tries) record(m, r.ok && !PS.hints);
  PS.tries++;
  PS.res = r.ok;
  // Wrong: show the right way at once, step by step, while the mistake is fresh.
  if (!r.ok) { PS.shown = true; PS.wrong = PS.input.trim(); }
  drawPane(m);
}

/* flashcards: a simple SM-2 style schedule */
function sched(c, g) {
  let iv = c.iv || 0, ease = c.ease || 2.5, reps = c.reps || 0;
  if (g === 0) { reps = 0; iv = 0; ease = Math.max(1.3, ease - 0.2); }
  else {
    if (g === 1) { iv = Math.max(1, Math.round(iv * 1.2)); ease = Math.max(1.3, ease - 0.15); }
    else if (g === 2) iv = reps === 0 ? 1 : reps === 1 ? 3 : Math.round(Math.max(iv, 1) * ease);
    else { iv = reps === 0 ? 3 : Math.round(Math.max(iv, 1) * ease * 1.3); ease += 0.15; }
    reps++;
  }
  return { iv, ease: +ease.toFixed(2), reps, due: shift(today(), iv) };
}
const ivLabel = (n) => (n === 0 ? 'today' : n === 1 ? '1 day' : n < 31 ? n + ' days' : Math.round(n / 30) + ' mo');
const newCard = (mid, q, a) => ({ id: rid(), moduleId: mid, q: String(q).slice(0, 2000), a: String(a).slice(0, 4000), due: today(), iv: 0, ease: 2.5, reps: 0 });
function paneCards(m, p) {
  const all = CARDS.filter((c) => c.moduleId === m.id);
  if (!REV || REV.mid !== m.id) REV = { mid: m.id, queue: dueCards(m.id).map((c) => c.id), show: false, done: 0 };
  REV.queue = REV.queue.filter((id) => CARDS.some((c) => c.id === id));
  const c = CARDS.find((x) => x.id === REV.queue[0]);
  const next = all.map((x) => x.due).filter((d) => d > today()).sort()[0];
  p.innerHTML = `${c ? `<div class="fc"><p class="cnt">${REV.queue.length} card${REV.queue.length === 1 ? '' : 's'} to go${REV.done ? ` · ${REV.done} reviewed` : ''}</p><div class="face">${esc(c.q)}</div>
  ${REV.show ? `<div class="face back">${esc(c.a)}</div><div class="grades">${['Again', 'Hard', 'Good', 'Easy'].map((t, g) => `<button type="button" data-grade="${g}">${t}<small>${ivLabel(sched(c, g).iv)}</small></button>`).join('')}</div>` : '<button type="button" id="show" class="primary">Show answer</button>'}</div>`
  : `<div class="fc"><div class="face">${all.length ? `All caught up.${REV.done ? ` You reviewed ${REV.done} card${REV.done === 1 ? '' : 's'}.` : ''}${next ? ` Next card due ${next}.` : ''}` : 'No cards yet. Make some from your textbook below, or add your own.'}</div></div>`}
  <div class="two"><form id="genc" class="panel stack-form"><h3>Make 10 cards</h3><div><label for="gt">Topic</label><input id="gt" placeholder="e.g. derivative rules, or blank for a random section"></div><div class="row"><button class="primary" data-src="book">From my textbook</button>${AI.available ? '<button data-src="ai">Written by local AI</button>' : ''}</div><p class="small" id="genmsg">“From my textbook” turns your book’s definitions and key sentences into cards.</p></form>
  <form id="addc" class="panel stack-form"><h3>Add your own card</h3><div><label for="cq">Front</label><textarea id="cq" rows="2" required></textarea></div><div><label for="ca">Back</label><textarea id="ca" rows="2" required></textarea></div><button>Add card</button></form></div>
  ${all.length ? `<details class="panel" style="margin-top:16px"><summary>All ${all.length} cards</summary><ul class="clist">${all.map((x) => `<li><span>${esc(x.q)}</span><span class="muted">${esc(x.a)}</span><small>due ${esc(x.due)}</small><button type="button" class="ghost" data-delcard="${esc(x.id)}">Delete</button></li>`).join('')}</ul></details>` : ''}`;
  renderMath(p);
}
async function genCards(m, topic, source) {
  const msg = $('#genmsg');
  document.querySelectorAll('#genc button').forEach((b) => { b.disabled = true; });
  if (msg) msg.textContent = source === 'ai' ? 'The local AI is writing cards… this can take a minute or two.' : 'Building cards…';
  try {
    const { cards, note } = await api('POST', '/api/cards/generate', { moduleId: m.id, topic, source });
    CARDS.push(...cards); REV = null; keep();
    toast(note || `Added ${cards.length} cards`);
    paneRefresh(m, 'cards');
  } catch (e) {
    document.querySelectorAll('#genc button').forEach((b) => { b.disabled = false; });
    const g = $('#genmsg');
    if (g) g.textContent = e.message;
  }
}

/* textbooks */
function paneBooks(m, p) {
  const bs = PLAN.moduleBooks(S, BOOKS, m.id);
  const missing = BOOKS.filter((b) => !b.pdf).length;
  p.innerHTML = `<div class="two"><div class="panel"><h3>Textbooks for this module</h3>
  ${bs.length ? `<ol class="books">${bs.map(bookItem).join('')}</ol>${bs.length > 1 ? '<p class="small">Your daily plan reads these books in this order.</p>' : ''}` : '<p class="muted">None yet.</p>'}
  <label class="file" style="width:100%;justify-content:center;margin-top:8px"><input type="file" id="pdf" accept="application/pdf,.pdf"><span>Add a new PDF textbook</span></label>
  <div id="prog"></div>
  <p class="small" style="margin-top:10px">The PDF needs selectable text (scanned pages can’t be read). Use copies you own or borrowed legally. The PDF and its text are kept ${ONLINE ? 'in your Supabase project, where only your account can open them' : 'in the app’s data folder on this computer'}.</p></div>
  <div class="stackcol">
  ${missing ? `<div class="panel"><h3>Attach PDFs</h3><p class="small">${missing} of your books ${missing === 1 ? 'has' : 'have'} no PDF yet, so the Read tab shows only the text and the plan can’t go by chapter. Choose their PDFs (several at once is fine): each one is matched to your books, in any module, by its number of pages.</p>
   <label class="file"><input type="file" id="attach" accept="application/pdf,.pdf" multiple><span>Choose PDFs</span></label><div id="aprog"></div></div>` : ''}
  <div class="panel"><h3>Search your books</h3><form id="sf" class="row"><label class="sr" for="sq">Search terms</label><input id="sq" class="grow" placeholder="e.g. chain rule" style="flex:1 1 180px"><button>Search</button></form><div id="sres">${bs.length ? '' : '<p class="muted" style="margin-top:10px">Add a textbook to search it.</p>'}</div></div></div></div>`;
}
function bookItem(b, i) {
  const ch = PLAN.pickedChapters(S, b), on = ch.filter((c) => c.on).length, id = esc(b.id);
  return `<li><div class="bh"><b>${esc(b.title)}</b><span>${esc(b.pages)} pages · ${b.pdf ? 'PDF attached' : 'text only'}${canKeep() && isKept(b) ? ' · kept on this device' : ''}</span></div>
  <div class="row bact"><button type="button" data-read="${id}">Read</button>${i ? `<button type="button" class="ghost" data-up="${id}" aria-label="Read ${esc(b.title)} earlier">Move up</button>` : ''}${keepButton(b)}<button type="button" class="ghost" data-delbook="${id}">Remove</button></div>
  ${ch.length ? `<details class="chap"><summary>Chapters in your plan: <span data-chapn="${id}">${on} of ${ch.length}</span></summary>
   <p class="small">Untick the chapters that aren’t in your exam (your module guide lists what’s examinable). The daily plan skips them.</p>
   <div class="row"><button type="button" class="ghost" data-chapall="${id}">Tick all</button><button type="button" class="ghost" data-chapnone="${id}">Untick all</button></div>
   <ul class="chlist">${ch.map((c) => `<li><label><input type="checkbox" data-chap="${id}" value="${c.from}"${c.on ? ' checked' : ''}><span>${esc(c.t)}</span><small>p. ${c.from}–${c.to}</small></label><button type="button" class="link" data-readat="${id}:${c.from}" aria-label="Read ${esc(c.t)}">Read</button></li>`).join('')}</ul></details>`
  : b.pdf ? '<p class="small">This PDF has no table of contents, so the plan reads all of it.</p>' : ''}</li>`;
}
function chapChanged(id) {
  S.chap[id] = [...document.querySelectorAll(`[data-chap="${id}"]:checked`)].map((x) => Number(x.value));
  const b = BOOKS.find((x) => x.id === id), n = $(`[data-chapn="${id}"]`);
  if (b && n) n.textContent = `${S.chap[id].length} of ${PLAN.chaptersOf(b).length}`;
  refreshPlan(true); saveState();
}
// The browser reads the PDF with pdf.js, then sends the text in batches
// (an online server only accepts a few megabytes per request).
async function readPdf(file, onPage) {
  const lib = await loadPdfjs();
  const bytes = new Uint8Array(await file.arrayBuffer());
  // pdf.js takes over the buffer it is given, so it gets a copy.
  const doc = await lib.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true }).promise;
  const pages = [];
  let toc = [];
  try {
    toc = await BOOKF.readToc(doc);
    for (let n = 1; n <= doc.numPages; n++) {
      if (!onPage) break;
      const page = await doc.getPage(n);
      let s = '';
      for (const item of (await page.getTextContent()).items) s += (item.str || '') + (item.hasEOL ? '\n' : ' ');
      pages.push(s.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim());
      page.cleanup();
      onPage(n, doc.numPages);
    }
    return { pages, toc, bytes, count: doc.numPages };
  } finally {
    await doc.destroy();
  }
}
const loadPdfLib = () => import('/vendor/pdf-lib/pdf-lib.esm.min.js');
// The PDF bytes to upload: rearranged first if the reader would otherwise download most of the book.
const lighten = async (bytes, set) => BOOKF.lighten(await loadPdfjs(), loadPdfLib, bytes, BOOKF.BLOCK, set);
const pdfFail = (e) => new Error(/password/i.test(`${e?.name} ${e?.message}`) ? 'That PDF is password-protected, so it can’t be read.' : 'That file could not be opened as a PDF (it may be damaged).');
// Upload a book's PDF in blocks, three at a time, retrying a block that fails.
async function uploadPdf(b, bytes, toc, onProg) {
  const { v, bs } = await api('POST', `/api/books/${b.id}/pdf`, { size: bytes.length });
  const n = Math.ceil(bytes.length / bs);
  let next = 0, done = 0, stop = null;
  const put = async (i) => {
    for (let t = 0; ; t++) {
      let res;
      try {
        res = await fetch(`/api/books/${b.id}/pdf/${v}/${i}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes.subarray(i * bs, Math.min(bytes.length, (i + 1) * bs)) });
      } catch {
        if (t < 3) { await sleep(1500 * (t + 1)); continue; }
        throw new Error(noServer());
      }
      if (res.ok) break;
      const d = await res.json().catch(() => ({}));
      const e = signedOut(res, d) || new Error(d.error || `Server error ${res.status}`);
      if (e.login || t >= 3 || res.status < 500) throw e;
      await sleep(1500 * (t + 1));
    }
    onProg(++done / n);
  };
  await Promise.all([0, 1, 2].map(async () => {
    while (next < n && !stop) {
      try { await put(next++); } catch (e) { stop = e; }
    }
  }));
  if (stop) throw stop;
  const { book } = await api('POST', `/api/books/${b.id}/pdf/${v}/finish`, { size: bytes.length, toc });
  Object.assign(b, book);
  if (!book.toc) delete b.toc;
  return b;
}
async function addBook(m, file) {
  const prog = $('#prog');
  const set = (t, f) => { if (prog.isConnected) prog.innerHTML = `<div class="prog"><i style="width:${Math.round(f * 100)}%"></i></div><p class="small">${esc(t)}</p>`; };
  let book = null, last = 0;
  set('Opening the PDF…', 0);
  try {
    let pdf;
    try {
      pdf = await readPdf(file, (n, total) => { if (n === total || Date.now() - last > 200) { last = Date.now(); set(`Reading page ${n} of ${total}…`, (n / total) * 0.4); } });
    } catch (e) {
      throw pdfFail(e);
    }
    const { pages, toc, bytes } = pdf;
    if (pages.reduce((a, p) => a + p.length, 0) < 500) throw new Error('This PDF has no readable text. It is probably scanned images, so it can’t be searched.');
    ({ book } = await api('POST', '/api/books', { moduleId: m.id, title: file.name, pages: pages.length }));
    for (let from = 1; from <= pages.length; ) {
      const batch = [];
      let size = 0;
      while (from + batch.length <= pages.length && batch.length < 200) {
        const p = pages[from - 1 + batch.length];
        if (batch.length && size + p.length > 700000) break;
        batch.push(p); size += p.length;
      }
      await api('POST', `/api/books/${book.id}/pages`, { from, pages: batch });
      from += batch.length;
      set(`Saving page ${from - 1} of ${pages.length}…`, 0.4 + (0.3 * (from - 1)) / pages.length);
    }
    set('Getting it ready to search…', 0.7);
    const done = (await api('POST', `/api/books/${book.id}/finish`)).book;
    book = null;
    BOOKS.push(done);
    let note = '';
    try {
      const up = await lighten(bytes, (t) => set(t, 0.7));
      await uploadPdf(done, up, toc, (f) => set(`Saving the PDF so you can read it on any device… ${Math.round(f * 100)}%`, 0.7 + f * 0.3));
    } catch (e) {
      if (e.login) return;
      note = ` The PDF itself wasn’t saved (${e.message}), so the Read tab shows its text; attach it again under “Attach PDFs”.`;
    }
    refreshPlan(true); saveState();
    toast(`Added “${done.title}” (${done.pages} pages)`); route();
    if (note) { const pr = $('#prog'); if (pr) pr.innerHTML = `<p class="warn" style="margin-top:10px">${esc(note.trim())}</p>`; }
  } catch (e) {
    if (book) api('DELETE', '/api/books/' + book.id).catch(() => {});
    if (e.login) return;
    if (prog.isConnected) prog.innerHTML = `<p class="warn" style="margin-top:10px">${esc(e.message)}</p>`;
  }
}
// Attach PDFs to books that were added without one: each file goes to every
// book (in any module) with the same number of pages.
async function attachPdfs(m, files) {
  const out = () => $('#aprog');
  const set = (t, f) => { const o = out(); if (o) o.innerHTML = `<div class="prog"><i style="width:${Math.round(f * 100)}%"></i></div><p class="small">${esc(t)}</p>`; };
  const notes = [];
  for (const [k, file] of files.entries()) {
    const tag = files.length > 1 ? `${k + 1} of ${files.length}: ` : '';
    try {
      set(`${tag}opening ${file.name}…`, 0);
      let pdf;
      try { pdf = await readPdf(file, null); } catch (e) { throw pdfFail(e); }
      const targets = BOOKS.filter((b) => b.pages === pdf.count);
      if (!targets.length) { notes.push(`${file.name}: none of your books has ${pdf.count} pages. If it’s a new book, add it with “Add a new PDF textbook”.`); continue; }
      const up = await lighten(pdf.bytes, (t) => set(`${tag}${t}`, 0));
      for (const b of targets) {
        await uploadPdf(b, up, pdf.toc, (f) => set(`${tag}uploading ${file.name} for ${modName(b.moduleId)}… ${Math.round(f * 100)}%`, f));
        const n = PLAN.chaptersOf(b).length;
        notes.push(`${b.title} (${modName(b.moduleId)}): attached${n ? `, with ${n} chapters` : ', but it has no table of contents, so the plan reads all of it'}.`);
      }
    } catch (e) {
      if (e.login) return;
      notes.push(`${file.name}: not attached. ${e.message}`);
    }
  }
  refreshPlan(true); saveState();
  paneRefresh(m, 'books');
  const o = out() || $('#prog');
  if (o) o.innerHTML = `<ul class="small notes">${notes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
  toast('Finished attaching PDFs');
}
async function runSearch(m, q) {
  const out = $('#sres');
  if (!q.trim()) return;
  out.innerHTML = '<p class="muted">Searching…</p>';
  try {
    const { hits } = await api('GET', `/api/search?moduleId=${encodeURIComponent(m.id)}&q=${encodeURIComponent(q)}`);
    if (!hits.length) { out.innerHTML = '<p class="muted" style="margin-top:10px">No matches.</p>'; return; }
    const terms = [...new Set((q.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length > 1))];
    const re = terms.length ? new RegExp('\\b(' + terms.join('|') + ')', 'gi') : null;
    out.innerHTML = `<ul class="hits">${hits.map((h) => `<li><b>${esc(h.title)} · p. ${esc(h.page)}${h.bookId ? ` <button type="button" class="link" data-readat="${esc(h.bookId)}:${esc(h.page)}">Read this page</button>` : ''}</b>${re ? esc(h.text).replace(re, '<mark>$1</mark>') : esc(h.text)}</li>`).join('')}</ul>`;
  } catch (e) { out.innerHTML = `<p class="warn" style="margin-top:10px">${esc(e.message)}</p>`; }
}

/* ---------- events ---------- */
function arm(btn) {
  if (btn.dataset.arm) return true;
  btn.dataset.arm = '1';
  const t = btn.textContent;
  btn.textContent = 'Click again to confirm';
  setTimeout(() => { if (btn.isConnected) { delete btn.dataset.arm; btn.textContent = t; } }, 3500);
  return false;
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('button,a');
  if (!t) return;
  const m = cur();
  if (t.id === 'tbtn') return toggleTimer();
  if (t.id === 'aicheck') return checkAi();
  if (t.id === 'signout') return signOut();
  if (t.id === 'reboot') return retryBoot();
  if (t.id === 'netretry') return reconnect();
  if (t.dataset.keep && m) { const b = BOOKS.find((x) => x.id === t.dataset.keep); return b && keepBook(m, b); }
  if (t.dataset.unkeep && m) return dropKept(t.dataset.unkeep).then(() => { paneRefresh(m, 'books'); toast('Removed from this device. It can still be read online.'); });
  if (t.id === 'installbtn') return install();
  if (t.dataset.club) return setClub(t.dataset.club);
  if (t.dataset.go) { tab = t.dataset.go; return; }
  // reader and textbooks
  if (t.dataset.read && m) return openReader(m, t.dataset.read);
  if (t.dataset.readat && m) { const [id, pg] = t.dataset.readat.split(':'); return openReader(m, id, Number(pg)); }
  if (t.dataset.rgo && m && RD) return turn(m, RD.page + Number(t.dataset.rgo));
  if (t.id === 'rretry' && m) return drawPane(m);
  if (t.id === 'rdone' && m) {
    const k = S.plan?.date === today() && S.plan.tasks.find((x) => x.key === RD?.task);
    if (k) { setDone(k.key, true); toast(`Well done. Your bookmark is now at p. ${k.to + 1}.`); }
    return drawPane(m);
  }
  if (t.id === 'rask' && m) {
    const b = readerBook(m);
    if (!b) return;
    ASK_AT[m.id] = { bookId: b.id, page: RD.page };
    tab = 'tutor'; drawPane(m);
    const q = $('#q');
    if (q) { q.value = `Explain page ${RD.page} of “${b.title}” step by step, in simple words.`; q.focus(); }
    return;
  }
  if (t.dataset.up && m) {
    const ids = PLAN.moduleBooks(S, BOOKS, m.id).map((b) => b.id), i = ids.indexOf(t.dataset.up);
    if (i > 0) [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
    S.order[m.id] = ids; refreshPlan(true); saveState();
    return drawPane(m);
  }
  if (t.dataset.chapall || t.dataset.chapnone) {
    const id = t.dataset.chapall || t.dataset.chapnone;
    document.querySelectorAll(`[data-chap="${id}"]`).forEach((x) => { x.checked = !!t.dataset.chapall; });
    return chapChanged(id);
  }
  if (t.id === 'psimilar' && m && PS.prob) { newProblem(PS.prob.topic); return drawPane(m); }
  if (t.matches('.brand,.back')) tab = 'tutor';
  if (t.dataset.tick) { const k = S.plan.tasks[+t.dataset.tick]; if (k) setDone(k.key, !k.done); return route(); }
  if (t.dataset.start) { const k = S.plan.tasks[+t.dataset.start]; if (k) startTask(k); return; }
  if (t.dataset.deldate) { if (!arm(t)) return; S.dates = S.dates.filter((d) => d.id !== t.dataset.deldate); refreshPlan(true); saveState(); return route(); }
  if (t.id === 'replan') { refreshPlan(true); route(); return toast('Today’s plan rebuilt'); }
  if (t.dataset.ptopic && m) { PS.topic = t.dataset.ptopic; PS.ladder = !!t.closest('.ladder'); nextProblem(); return drawPane(m); }
  if (t.id === 'phint' && m) { PS.hints = Math.min(PS.prob.steps.length, (PS.hints || 0) + 1); return drawPane(m); }
  if ((t.id === 'pnext' || t.id === 'pskip') && m) { nextProblem(); return drawPane(m); }
  if (t.id === 'pshow' && m) { PS.shown = true; return drawPane(m); }
  if (t.id === 'pcard' && m && PS.prob) {
    const c = newCard(m.id, PS.prob.q, `Answer: $${PS.prob.ansTex}$\n\n${PS.prob.steps.join('\n')}`);
    CARDS.push(c); putCard(c); REV = null; PS.carded = true;
    t.disabled = true; t.textContent = 'Saved as a flashcard';
    return;
  }
  if (t.dataset.tab && m) { tab = t.dataset.tab; return drawPane(m); }
  if (t.dataset.status && m) {
    m.status = t.dataset.status; saveState();
    document.querySelectorAll('[data-status]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.status === m.status));
    return toast(`${m.name}: ${STAT[m.status]}`);
  }
  if (t.dataset.preset) { const q = $('#q'); q.value = PRESETS[+t.dataset.preset][1]; q.focus(); q.setSelectionRange(q.value.length, q.value.length); return; }
  if (t.dataset.q && m && !ctl) return ask(m, t.dataset.q, null);
  if (t.id === 'clearchat' && m) { if (!arm(t)) return; CHAT[m.id] = []; send('DELETE', '/api/chat/' + m.id); LOCAL?.set('get:/api/chat/' + m.id, { chat: [] }).catch(() => {}); return drawPane(m); }
  if (t.id === 'stop') return ctl?.abort();
  if (t.dataset.qi && m) {
    const Q = QUIZ[m.id]; Q.picks[+t.dataset.qi] = +t.dataset.oj;
    if (Q.task && Q.picks.every((x) => x != null)) setDone(Q.task, true);
    const y = scrollY; drawPane(m); scrollTo(0, y); return;
  }
  if (t.id === 'mk2cards' && m) {
    const Q = QUIZ[m.id];
    const cs = Q.qs.filter((q, i) => Q.picks[i] !== q.answer).map((q) => newCard(m.id, q.q, q.options[q.answer] + (q.why ? '\n\n' + q.why : '')));
    CARDS.push(...cs); cs.forEach(putCard); REV = null;
    t.disabled = true; t.textContent = `Added ${cs.length} card${cs.length === 1 ? '' : 's'}`;
    return;
  }
  if (t.id === 'show') { REV.show = true; return drawPane(m); }
  if (t.dataset.grade && m) {
    const c = CARDS.find((x) => x.id === REV.queue[0]);
    if (!c) return;
    const g = +t.dataset.grade;
    Object.assign(c, sched(c, g)); putCard(c);
    REV.queue.shift(); if (g === 0) REV.queue.push(c.id);
    REV.done++; REV.show = false; drawPane(m);
    const tb = document.querySelector('[data-tab=cards]');
    if (tb) tb.textContent = `Flashcards (${dueCards(m.id).length} due)`;
    return;
  }
  if (t.dataset.delcard && m) { if (!arm(t)) return; const id = t.dataset.delcard; CARDS = CARDS.filter((c) => c.id !== id); send('DELETE', '/api/cards/' + id); return drawPane(m); }
  if (t.dataset.delbook && m) {
    if (!arm(t)) return;
    const id = t.dataset.delbook;
    BOOKS = BOOKS.filter((b) => b.id !== id);
    delete S.chap[id]; delete RDPOS[id]; LS.set('mt_rd', RDPOS);
    for (const k of Object.keys(S.order)) S.order[k] = S.order[k].filter((x) => x !== id);
    if (RD?.bookId === id) RD = null;
    if (PDFDOC?.key.startsWith(id + ':')) closePdfs();
    refreshPlan(true); saveState();
    send('DELETE', '/api/books/' + id); dropKept(id);
    return route();
  }
  if (t.dataset.delmod) {
    if (!arm(t)) return;
    const id = t.dataset.delmod;
    BOOKS.filter((b) => b.moduleId === id).forEach((b) => dropKept(b.id));
    S.modules = S.modules.filter((x) => x.id !== id);
    CARDS = CARDS.filter((c) => c.moduleId !== id); BOOKS = BOOKS.filter((b) => b.moduleId !== id); delete CHAT[id];
    S.dates = S.dates.filter((d) => d.moduleId !== id); delete S.read[id];
    if (S.plan) S.plan.tasks = S.plan.tasks.filter((k) => k.mid !== id);
    saveState(); send('DELETE', `/api/modules/${id}/data`); LOCAL?.set('get:/api/chat/' + id, { chat: [] }).catch(() => {});
    route(); $('.edit')?.setAttribute('open', '');
  }
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target, m = cur();
  if (f.id === 'loginf') return signIn();
  if (f.id === 'askf' && m) {
    const q = $('#q'), text = q.value.trim(), img = $('#img')?.files?.[0] || null;
    if (!text && !img) return q.focus();
    if (ctl) return;
    q.value = '';
    if ($('#img')) { $('#img').value = ''; $('#imgname').textContent = 'Attach a photo of a problem'; }
    return ask(m, text, img);
  }
  if (f.id === 'qzf' && m) return makeQuiz(m, $('#qt').value.trim(), +$('#qn').value, $('#qs').value);
  if (f.id === 'genc' && m) return genCards(m, $('#gt').value.trim(), e.submitter?.dataset.src || 'book');
  if (f.id === 'addc' && m) {
    const c = newCard(m.id, $('#cq').value.trim(), $('#ca').value.trim());
    if (!c.q || !c.a) return;
    CARDS.push(c); putCard(c); REV = null; toast('Card added');
    return drawPane(m);
  }
  if (f.id === 'sf' && m) return runSearch(m, $('#sq').value);
  if (f.id === 'pf' && m) { PS.input = $('#pa').value; return checkPractice(m); }
  if (f.id === 'adddate') {
    const date = $('#ddate').value, moduleId = $('#dmod').value, label = $('#dlab').value.trim().slice(0, 60) || 'Exam';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !moduleId) return;
    S.dates.push({ id: rid(), moduleId, label, date });
    refreshPlan(true); saveState(); route(); toast(`Added: ${label} for ${modName(moduleId)} on ${date}`);
    return;
  }
  if (f.id === 'addmod') {
    const name = $('#newname').value.trim();
    if (!name) return;
    S.modules.push({ id: 'mod-' + rid(), name: name.slice(0, 120), year: +$('#newyear').value, status: 'todo' });
    saveState(); route(); $('.edit')?.setAttribute('open', ''); toast('Module added');
  }
});
document.addEventListener('change', (e) => {
  const t = e.target, m = cur();
  if (t.id === 'pdf' && m && t.files[0]) return addBook(m, t.files[0]);
  if (t.id === 'attach' && m && t.files.length) return attachPdfs(m, [...t.files]);
  if (t.dataset.chap) return chapChanged(t.dataset.chap);
  if (t.id === 'rpage' && m) return turn(m, Number(t.value));
  if (t.id === 'rtoc' && m && t.value) return turn(m, Number(t.value));
  if (t.id === 'rbook' && m) return openReader(m, t.value);
  if (t.id === 'rtext' && m && RD) { RD.text = t.checked; LS.set('mt_rdtext', t.checked); return drawPane(m); }
  if (t.id === 'img') { $('#imgname').textContent = t.files[0] ? t.files[0].name : 'Attach a photo of a problem'; return; }
  if (t.dataset.week || t.id === 'pace' || t.dataset.readpage || t.dataset.readbook) {
    const n = Math.round(Number(t.value));
    if (t.dataset.week) S.week[+t.dataset.week] = Number.isFinite(n) ? Math.min(600, Math.max(0, n)) : 0;
    else if (t.id === 'pace') S.pace = Number.isFinite(n) ? Math.min(30, Math.max(1, n)) : 4;
    else if (t.dataset.readbook) S.read[t.dataset.readbook] = { book: t.value, page: 1 };
    else {
      const pos = PLAN.readingPos(S, BOOKS, t.dataset.readpage);
      if (pos) S.read[t.dataset.readpage] = { book: pos.book.id, page: Math.min(pos.book.pages + 1, Math.max(1, Number.isFinite(n) ? n : 1)) };
    }
    refreshPlan(true); saveState(); return route();
  }
  if (t.dataset.f) {
    const x = S.modules.find((y) => y.id === t.dataset.id);
    if (!x) return;
    const f = t.dataset.f;
    if (f === 'name') { const v = t.value.trim(); if (!v) { t.value = x.name; return; } x.name = v.slice(0, 120); }
    else if (f === 'year') x.year = +t.value;
    else x.status = t.value;
    saveState(); route(); $('.edit')?.setAttribute('open', '');
  }
});
// Remember whether the lesson and topic list are open when the pane redraws.
document.addEventListener('toggle', (e) => {
  if (e.target.id === 'lesson' && PS.prob) (PS.lessons ??= {})[PS.prob.topic] = e.target.open;
  else if (e.target.classList?.contains('ladder')) PS.ladder = e.target.open;
}, true);
document.addEventListener('input', (e) => { if (e.target.id === 'pa') { PS.input = e.target.value; drawPreview(); } });
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'q' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('#askf').requestSubmit(); return; }
  // Left and right arrows turn the page in the reader.
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && tab === 'read' && RD && !e.altKey && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target.tagName)) {
    const m = cur();
    if (m && $('#rview')) { e.preventDefault(); turn(m, RD.page + (e.key === 'ArrowLeft' ? -1 : 1)); }
  }
});

/* ---------- installing it as an app (sw.js, manifest.webmanifest) ---------- */
// Service workers need https or localhost; elsewhere the app just isn't installable.
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
// Chrome and Edge offer to install it; Safari has no prompt (Share > Add to Home Screen).
let installAsk = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installAsk = e; $('#install').hidden = false; });
addEventListener('appinstalled', () => { installAsk = null; $('#install').hidden = true; });
async function install() {
  if (!installAsk) return;
  const ask = installAsk;
  installAsk = null;
  $('#install').hidden = true;
  await ask.prompt();
}

boot();
}
