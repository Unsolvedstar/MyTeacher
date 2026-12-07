// Sign-in for the online version (Supabase Auth, email and password).
// The browser never sees the tokens: they live in HttpOnly cookies, and each
// API request gets a store that queries Supabase as that user.
import { signInWithPassword, refreshSession, signOut, restClient, tokenClaims, createSupabaseStore, AuthError } from './supabase.js';

const AT = 'mt_at'; // access token, valid about an hour
const RT = 'mt_rt'; // refresh token, swapped for a new access token when that runs out
const MONTH = 30 * 24 * 3600 * 1000;

function readCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try {
        out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        // A cookie that isn't ours and isn't valid: ignore it.
      }
    }
  }
  return out;
}

const cookieOpts = (req) => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: req.secure || req.get('x-forwarded-proto') === 'https',
  path: '/',
  maxAge: MONTH,
});

function keepSession(req, res, session) {
  res.cookie(AT, session.access_token, cookieOpts(req));
  res.cookie(RT, session.refresh_token, cookieOpts(req));
}
export function endSession(req, res) {
  const { maxAge, ...o } = cookieOpts(req);
  res.clearCookie(AT, o);
  res.clearCookie(RT, o);
}

// The signed-in user's access token, refreshed if it is about to run out; null if signed out.
async function sessionToken(cfg, req, res) {
  const c = readCookies(req);
  if (c[AT] && (tokenClaims(c[AT]).exp || 0) * 1000 > Date.now() + 60000) return c[AT];
  if (!c[RT]) return null;
  const r = await refreshSession(cfg, c[RT]);
  if (!r.ok) {
    if (r.status === 0 || r.status >= 500) throw new Error(r.message); // Supabase unreachable: not the user's fault
    return null;
  }
  keepSession(req, res, r.data);
  return r.data.access_token;
}

export function authRoutes(app, cfg, { json, wrap, bad }) {
  app.post('/api/login', json, wrap(async (req, res) => {
    const email = String(req.body?.email || '').trim().slice(0, 200);
    const password = String(req.body?.password || '').slice(0, 200);
    if (!email || !password) return bad(res, 'Type your email address and password.');
    const r = await signInWithPassword(cfg, email, password);
    if (!r.ok) {
      const msg = /invalid login/i.test(r.message) ? 'Wrong email address or password.' : /not confirmed/i.test(r.message) ? 'This email address isn’t confirmed yet. Confirm it in Supabase (Authentication > Users).' : r.message;
      return bad(res, msg, r.status === 429 ? 429 : r.status === 0 || r.status >= 500 ? 503 : 400);
    }
    keepSession(req, res, r.data);
    res.json({ ok: true });
  }));

  app.post('/api/logout', wrap(async (req, res) => {
    const token = readCookies(req)[AT];
    endSession(req, res);
    if (token) {
      // Also end the session at Supabase, so the refresh token stops working.
      await signOut(cfg, token);
    }
    res.json({ ok: true });
  }));

  // Everything else under /api needs a signed-in user.
  app.use('/api', wrap(async (req, res, next) => {
    const token = await sessionToken(cfg, req, res);
    if (!token) throw new AuthError('Please sign in.');
    const claims = tokenClaims(token);
    req.user = { id: claims.sub, email: claims.email || '' };
    req.store = createSupabaseStore(restClient(cfg, token), claims.sub);
    next();
  }));
}
