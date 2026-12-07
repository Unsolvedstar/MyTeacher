// The textbook import script: text clean-up, page splitting, and a whole
// Sphinx book followed through its table of contents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { htmlToText, chunk } from '../scripts/import-book.mjs';

const run = promisify(execFile);

test('import: web pages become clean text', () => {
  const t = htmlToText('<html><head><title>x</title></head><body><script>bad()</script><h1>Routing</h1><p>Link&nbsp;state &amp; distance&#x2d;vector.</p><ul><li>one</li><li>two</li></ul></body></html>');
  assert.equal(t, 'Routing\nLink state & distance-vector.\n\n- one\n- two');
});

test('import: long text is split at paragraph breaks', () => {
  const paras = Array.from({ length: 30 }, (_, i) => `Paragraph ${i} ` + 'word '.repeat(40));
  const pages = chunk(paras.join('\n\n'), 1000);
  assert.ok(pages.length > 5);
  assert.ok(pages.every((p) => p.length <= 1600));
  assert.ok(pages[0].startsWith('Paragraph 0'));
  assert.equal(pages.join(' ').match(/Paragraph \d+/g).length, 30);
});

test('import: a Sphinx book is read in table-of-contents order', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mt-import-'));
  try {
    await fs.mkdir(path.join(dir, 'book', 'ch1'), { recursive: true });
    await fs.writeFile(path.join(dir, 'book', 'index.rst'), 'My Book\n=======\n\n.. toctree::\n   :maxdepth: 2\n\n   intro.rst\n   ch1\n');
    await fs.writeFile(path.join(dir, 'book', 'intro.rst'), 'Intro\n-----\n\nThe introduction explains why networks matter. '.repeat(5) + '\n\n.. admonition:: Key Takeaway\n\n   Layers hide detail.\n');
    await fs.writeFile(path.join(dir, 'book', 'ch1.rst'), 'Chapter 1\n=========\n\n.. toctree::\n\n   ch1/links\n');
    await fs.writeFile(path.join(dir, 'book', 'ch1', 'links.rst'), 'Links carry bits between nodes, see :ref:`framing <sec-framing>`. '.repeat(10));
    const data = path.join(dir, 'data');
    const { stdout } = await run(process.execPath, ['scripts/import-book.mjs', '--data', data, '--module', 'netsec', '--title', 'Test Book', path.join(dir, 'book', 'index.rst')]);
    assert.match(stdout, /Added “Test Book” to Network Security/);
    const [book] = JSON.parse(await fs.readFile(path.join(data, 'books.json'), 'utf8'));
    const text = JSON.parse(await fs.readFile(path.join(data, 'books', book.id + '.json'), 'utf8')).pages.join('\n');
    assert.ok(text.indexOf('introduction') < text.indexOf('Links carry bits'));
    assert.match(text, /Key Takeaway:/);
    assert.match(text, /see framing\./);
    assert.doesNotMatch(text, /toctree|:ref:|=====/);
    // Running it again with --replace keeps one copy.
    await run(process.execPath, ['scripts/import-book.mjs', '--data', data, '--module', 'netsec', '--title', 'Test Book', '--replace', path.join(dir, 'book', 'index.rst')]);
    assert.equal(JSON.parse(await fs.readFile(path.join(data, 'books.json'), 'utf8')).length, 1);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
