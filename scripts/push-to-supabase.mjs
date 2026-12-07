// Copy everything in the local data folder into Supabase, so the online
// version starts with the same textbooks, flashcards, chats and progress.
//
//   npm run push-to-supabase -- --email you@example.com
//
// It asks for your password (or reads MT_PASSWORD). Needs SUPABASE_URL and
// SUPABASE_PUBLISHABLE_KEY in .env. Safe to run again: books already online
// (same module and title) are skipped, and flashcards are merged.
// Options: --replace-state  overwrite the online progress and module list
//          --data <folder>  read another data folder (default: ./data)
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createStore, normState } from '../lib/store.js';
import { supabaseConfig, signInWithPassword, restClient, createSupabaseStore } from '../lib/supabase.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  // Settings can also come from the environment.
}

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.startsWith(question)) process.stdout.write(question);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function main() {
  const cfg = supabaseConfig();
  if (!cfg) throw new Error('Put SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in .env first (see README).');
  const email = opt('--email') || process.env.MT_EMAIL;
  if (!email) throw new Error('Say which account: npm run push-to-supabase -- --email you@example.com');
  const password = process.env.MT_PASSWORD || (await askHidden(`Password for ${email}: `));

  const auth = await signInWithPassword(cfg, email, password);
  if (!auth.ok) throw new Error(`Could not sign in: ${auth.message}`);
  const { access_token: token, user } = auth.data;
  const db = restClient(cfg, token);
  const online = createSupabaseStore(db, user.id);
  const local = createStore(path.resolve(opt('--data') || path.join(ROOT, 'data')));

  // Progress and module list.
  const has = await db.select('app_state', { select: 'user_id' });
  if (!has.length || args.includes('--replace-state')) {
    await online.saveState(normState(await local.getState()));
    console.log('Progress and module list: copied.');
  } else {
    console.log('Progress and module list: already online, left as they are (add --replace-state to overwrite).');
  }

  const cards = await local.getCards();
  for (let i = 0; i < cards.length; i += 500) await online.upsertCards(cards.slice(i, i + 500));
  console.log(`Flashcards: ${cards.length} copied.`);

  const state = await local.getState();
  let chats = 0;
  for (const m of state.modules) {
    const chat = await local.getChat(m.id);
    if (chat.length) {
      await online.saveChat(m.id, chat);
      chats++;
    }
  }
  console.log(`Tutor chats: ${chats} copied.`);

  const already = new Set((await online.getBooks()).map((b) => `${b.moduleId}\n${b.title}`));
  for (const b of await local.getBooks()) {
    if (already.has(`${b.moduleId}\n${b.title}`)) {
      console.log(`  ${b.title}: already online`);
      continue;
    }
    const pages = (await local.getPages(b, 1, b.pages)).map((p) => p.text);
    process.stdout.write(`  ${b.title} (${pages.length} pages)… `);
    await online.deleteBook(b.id); // a half-finished copy from an earlier run
    await online.addBook({ ...b }, pages);
    console.log('done');
  }
  console.log('Everything is online. Sign in on your Vercel site to see it.');
}

main().catch((e) => {
  console.error('Error:', e.message);
  process.exit(1);
});
