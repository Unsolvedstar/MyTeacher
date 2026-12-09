// Set up the online version's Supabase project in one go:
//
//   npm run setup-supabase
//
// It asks for a Supabase access token (make one at
// https://supabase.com/dashboard/account/tokens; typing is hidden), then:
//  1. creates a free project called "my-teacher" in London (or reuses it),
//  2. runs supabase/schema.sql and checks the tables, privacy rules, search
//     and the private bucket for textbook PDFs (this also updates an older project),
//  3. turns off new sign-ups, so only accounts made here can sign in,
//  4. writes SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY into .env,
//  5. makes your sign-in account (asks for email and password),
//  6. copies the data folder up (scripts/push-to-supabase.mjs).
// Safe to run again: every step skips what is already done.
// The email and password can also come from MT_EMAIL and MT_PASSWORD.
// Options: --skip-account  don't make an account
//          --skip-data     don't copy the data folder
//          --region <code> another Supabase region (default eu-west-2, London)
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV = path.join(ROOT, '.env');
const NAME = 'my-teacher';
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
// London is the nearest Supabase region to South Africa.
const REGION = opt('--region') || 'eu-west-2';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- .env ----
let env = '';
try {
  env = await fs.readFile(ENV, 'utf8');
} catch {
  env = await fs.readFile(path.join(ROOT, '.env.example'), 'utf8').catch(() => '');
}
const getEnv = (k) => new RegExp(`^${k}=(.*)$`, 'm').exec(env)?.[1]?.trim();
const setEnv = (k, v) => {
  const re = new RegExp(`^#? *${k}=.*$`, 'm');
  env = re.test(env) ? env.replace(re, `${k}=${v}`) : env.trimEnd() + `\n${k}=${v}\n`;
};
// Drop the one-time token slot (and its comment) if an earlier setup left it in .env.
const dropToken = () => {
  env = env.replace(/(^#[^\n]*\n)*^SUPABASE_ACCESS_TOKEN=.*(\n|$)/m, (block) =>
    block.split('\n').filter((l) => !/access token|SUPABASE_ACCESS_TOKEN|Claude removes|account\/tokens/i.test(l)).join('\n'),
  );
};
const saveEnv = () => fs.writeFile(ENV, env);

// ---- prompts ----
function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => {
        if (s.startsWith(question)) process.stdout.write(question);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

// ---- Supabase Management API ----
let token = process.env.SUPABASE_ACCESS_TOKEN || getEnv('SUPABASE_ACCESS_TOKEN');
async function api(method, p, body) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch('https://api.supabase.com' + p, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      if (attempt < 3) {
        await sleep(5000);
        continue;
      }
      throw new Error(`Could not reach Supabase (${e.cause?.code || e.message}). Check the internet connection.`);
    }
    const text = await res.text();
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await sleep(res.status === 429 ? 15000 : 5000);
      continue;
    }
    if (res.status === 401) throw new Error('Supabase did not accept the access token. Make a new one and try again.');
    if (!res.ok) {
      let msg = text;
      try {
        msg = JSON.parse(text).message || text;
      } catch {
        // not JSON
      }
      const e = new Error(`${method} ${p.split('?')[0]}: ${res.status} ${String(msg).slice(0, 400)}`);
      e.status = res.status;
      throw e;
    }
    return text ? JSON.parse(text) : null;
  }
}
const step = (s) => console.log(`\n${s}`);

async function main() {
  if (!token) {
    console.log('Make an access token at https://supabase.com/dashboard/account/tokens');
    console.log('("Generate new token", any name), copy it, and paste it here. Typing is hidden.');
    token = await ask('Access token: ', true);
  }
  if (!token) throw new Error('No access token given.');

  step('1. Project');
  let orgs = await api('GET', '/v1/organizations');
  if (!orgs.length) {
    await api('POST', '/v1/organizations', { name: 'My Teacher' }).catch((e) => {
      throw new Error(`This Supabase account has no organization, and making one failed (${e.message}). Make one on supabase.com, then run this again.`);
    });
    orgs = await api('GET', '/v1/organizations');
    console.log('   made an organization called My Teacher');
  }
  const projects = await api('GET', '/v1/projects');
  let project = projects.find((p) => p.name === NAME);
  if (project) {
    console.log(`   using the existing project ${NAME} (${project.region})`);
  } else {
    if (orgs.length > 1) console.log(`   more than one organization: using ${orgs[0].name}`);
    const dbPass = crypto.randomBytes(24).toString('base64url');
    try {
      project = await api('POST', '/v1/projects', {
        name: NAME,
        organization_slug: orgs[0].slug,
        db_pass: dbPass,
        region_selection: { type: 'specific', code: REGION },
      });
    } catch (e) {
      if (/limit|maximum|free project/i.test(e.message)) throw new Error(`The free plan allows 2 active projects. Pause or delete one on supabase.com, then run this again. (${e.message})`);
      throw e;
    }
    // The app never needs the database password; keep it here in case it is ever wanted.
    setEnv('SUPABASE_DB_PASSWORD', dbPass);
    await saveEnv();
    console.log(`   made the project ${NAME} in ${project.region || REGION}`);
  }
  const ref = project.ref;

  for (let i = 0; ; i++) {
    const p = await api('GET', `/v1/projects/${ref}`);
    if (/INACTIVE|PAUSED/.test(p.status)) throw new Error('The project is paused. Open it on supabase.com, press Restore, then run this again.');
    if (/FAILED|REMOVED/.test(p.status)) throw new Error(`The project is in state ${p.status}. Delete it on supabase.com and run this again.`);
    let health = null;
    try {
      health = await api('GET', `/v1/projects/${ref}/health?services=db&services=rest&services=auth`);
    } catch {
      // Older or newer API shape: go by the project status alone.
    }
    const ok = p.status === 'ACTIVE_HEALTHY' && (!Array.isArray(health) || health.every((h) => h.status === 'ACTIVE_HEALTHY'));
    if (ok) break;
    if (i % 4 === 0) console.log(`   waiting for the project to start (${p.status.toLowerCase().replace(/_/g, ' ')}); a new one takes a few minutes`);
    if (i > 80) throw new Error('The project took more than 20 minutes to start. Check it on supabase.com, then run this again.');
    await sleep(15000);
  }
  console.log('   running');

  step('2. Tables, privacy rules and search');
  const schema = await fs.readFile(path.join(ROOT, 'supabase', 'schema.sql'), 'utf8');
  for (let attempt = 0; ; attempt++) {
    try {
      await api('POST', `/v1/projects/${ref}/database/query`, { query: schema });
      break;
    } catch (e) {
      if (attempt >= 4 || (e.status && e.status < 500 && e.status !== 408)) throw e;
      await sleep(10000); // the database can need a moment after start-up
    }
  }
  const tables = await api('POST', `/v1/projects/${ref}/database/query`, {
    query: `select c.relname as t, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'r' order by 1`,
  });
  const want = ['app_state', 'book_pages', 'books', 'cards', 'chats'];
  for (const t of want) {
    const row = tables.find((r) => r.t === t);
    if (!row) throw new Error(`Table ${t} is missing after running the schema.`);
    if (!row.rls) throw new Error(`Table ${t} has no row level security. Don't use this project until that is fixed.`);
  }
  const fn = await api('POST', `/v1/projects/${ref}/database/query`, { query: `select count(*)::int as n from pg_proc where proname = 'search_pages'` });
  if (fn[0]?.n !== 1) throw new Error('The search_pages function is missing after running the schema.');
  const pdfs = await api('POST', `/v1/projects/${ref}/database/query`, {
    query: `select (select count(*)::int from storage.buckets where id = 'books' and not public) as bucket,
                   (select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'own book files') as policy,
                   (select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'books' and column_name in ('toc', 'pdf')) as cols`,
  });
  if (pdfs[0]?.bucket !== 1 || pdfs[0]?.policy !== 1 || pdfs[0]?.cols !== 2) throw new Error('The private "books" bucket for textbook PDFs is missing after running the schema.');
  console.log(`   ${want.join(', ')}: present, each readable only by its owner`);
  console.log('   textbook search: present');
  console.log('   textbook PDFs: a private bucket, each file readable only by its owner');

  step('3. Sign-ups');
  await api('PATCH', `/v1/projects/${ref}/config/auth`, { disable_signup: true });
  const auth = await api('GET', `/v1/projects/${ref}/config/auth`);
  if (!auth.disable_signup) throw new Error('Could not turn off new sign-ups.');
  console.log('   off: only accounts made here or in the dashboard can sign in');

  step('4. Settings in .env');
  const keys = await api('GET', `/v1/projects/${ref}/api-keys?reveal=true`);
  const pub = keys.find((k) => k.type === 'publishable' && k.api_key?.startsWith('sb_publishable_')) || keys.find((k) => k.name === 'anon' && k.api_key);
  if (!pub) throw new Error('The project has no publishable key. Make one under Project Settings > API Keys, then run this again.');
  const url = `https://${ref}.supabase.co`;
  setEnv('SUPABASE_URL', url);
  setEnv('SUPABASE_PUBLISHABLE_KEY', pub.api_key);
  await saveEnv();
  console.log(`   SUPABASE_URL=${url}`);
  console.log(`   SUPABASE_PUBLISHABLE_KEY=${pub.api_key}`);

  let email = '';
  let password = '';
  if (!args.includes('--skip-account')) {
    step('5. Your sign-in account');
    // Admin calls need the project's secret key. It is used here only and never saved.
    const legacy = keys.find((k) => k.name === 'service_role' && k.api_key?.startsWith('ey'));
    const secret = keys.find((k) => k.type === 'secret' && k.api_key?.startsWith('sb_secret_'));
    const adminHeaders = legacy
      ? { apikey: legacy.api_key, Authorization: `Bearer ${legacy.api_key}` }
      : secret
        ? { apikey: secret.api_key }
        : null;
    if (!adminHeaders) throw new Error('No secret key found to make the account. Add the user in the dashboard (Authentication > Users > Add user, tick Auto Confirm User), then run this with --skip-account.');
    email = process.env.MT_EMAIL || (await ask('   Email address to sign in with: '));
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('That does not look like an email address.');
    password = process.env.MT_PASSWORD || '';
    while (!password) {
      const first = await ask('   Choose a password (at least 8 characters, hidden): ', true);
      if (first.length < 8) {
        console.log('   Too short. Try again.');
        continue;
      }
      if ((await ask('   Type it again: ', true)) === first) password = first;
      else console.log('   The two did not match. Try again.');
    }
    const res = await fetch(`${url}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { ...adminHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      console.log(`   made the account ${email}`);
    } else if (res.status === 422 && /already|exists/i.test(body.msg || body.message || body.error_code || '')) {
      console.log(`   ${email} already has an account; its password was left as it was`);
    } else {
      throw new Error(`Could not make the account: ${res.status} ${body.msg || body.message || JSON.stringify(body).slice(0, 300)}`);
    }
  }

  if (!args.includes('--skip-data')) {
    step('6. Copying the data folder up');
    if (!email) email = process.env.MT_EMAIL || (await ask('   Email address of the account to copy into: '));
    if (!password) password = process.env.MT_PASSWORD || (await ask(`   Password for ${email} (hidden): `, true));
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'push-to-supabase.mjs'), '--email', email], {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, MT_PASSWORD: password },
    });
    if (r.status !== 0) throw new Error('Copying the data stopped. Run "npm run push-to-supabase -- --email ' + email + '" to try again; it skips what is already online.');
  }

  const partial = args.includes('--skip-account') || args.includes('--skip-data');
  if (partial && !process.env.SUPABASE_ACCESS_TOKEN && getEnv('SUPABASE_ACCESS_TOKEN')) {
    console.log(`
The project is ready. The access token stays in .env until the rest is done:
run "npm run setup-supabase" again (no options) to make your account and copy your data.`);
    return;
  }
  dropToken();
  await saveEnv();
  console.log(`
All set. Supabase is ready, and start.bat now uses it (it asks you to sign in).

For Vercel, add these two environment variables:
   SUPABASE_URL              ${url}
   SUPABASE_PUBLISHABLE_KEY  ${pub.api_key}

Last step: revoke the access token at https://supabase.com/dashboard/account/tokens.
It gives full control of your Supabase account and nothing needs it any more.`);
}

main().catch((e) => {
  console.error('\nError:', e.message);
  process.exit(1);
});
