// Start My Teacher: node server.js   (add --open to open the browser)
// On Vercel this file is the entry point: it exports the app instead of listening.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createApp } from './lib/app.js';
import { aiStatus } from './lib/ai.js';
import { supabaseConfig } from './lib/supabase.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  // No .env file: fine, settings can come from the environment.
}

// With Supabase settings the data lives online and needs a sign-in; without
// them it stays in the data folder on this computer.
const supabase = supabaseConfig();
const app = express();
app.use(createApp(supabase ? { supabase } : process.env.VERCEL ? {} : { dataDir: process.env.DATA_DIR || path.join(ROOT, 'data') }));
export default app;

if (!process.env.VERCEL) {
  const port = Number(process.env.PORT) || 3000;
  // Listen on this computer only unless HOST says otherwise (see README).
  const host = process.env.HOST || '127.0.0.1';
  const server = app.listen(port, host, () => {
    const url = `http://localhost:${port}`;
    console.log(`My Teacher is running at ${url}`);
    console.log(supabase ? `Data: online in Supabase (${new URL(supabase.url).host}); sign in with your email.` : 'Data: the data folder on this computer.');
    aiStatus({ fresh: true }).then((st) => {
      if (st.available) console.log(`Free local AI: ${st.model} (via Ollama)`);
      else console.log('No local AI found: running in textbook mode. Open Ollama for explained answers (see README).');
    });
    console.log('Press Ctrl+C to stop.');
    if (process.argv.includes('--open')) {
      const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
      spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    }
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') console.error(`Port ${port} is already in use. Set another PORT in .env, or close the other copy of My Teacher.`);
    else console.error(err);
    process.exit(1);
  });
}
