// Preparing a textbook PDF for the reader (public/books.js): a PDF that lists
// all its pages in one flat list is regrouped, so opening one page from blocks
// doesn't download the whole book; the pages themselves stay the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as PDFLib from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { openCost, regroupPages, lighten, readToc, openBlocks } from '../public/books.js';

// 40 pages, each with about 3 KB of content that doesn't compress, written
// without object streams: the page entries end up spread through the file.
async function flatBook(n = 40) {
  const doc = await PDFLib.PDFDocument.create();
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  let seed = 7;
  const noise = () => Array.from({ length: 60 }, () => ((seed = (seed * 48271) % 2147483647) % 36).toString(36)).join('');
  for (let i = 1; i <= n; i++) {
    const page = doc.addPage([400, 600]);
    page.drawText(`Page ${i} of the test book`, { x: 40, y: 550, size: 14, font });
    for (let r = 0; r < 50; r++) page.drawText(noise(), { x: 20, y: 520 - r * 10, size: 6, font });
  }
  return doc.save({ useObjectStreams: false });
}
const textOf = async (bytes, n) => {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  try {
    return (await (await doc.getPage(n)).getTextContent()).items.map((x) => x.str).join(' ');
  } finally {
    await doc.destroy();
  }
};

test('books: a flat list of pages is regrouped, and the pages stay the same', async () => {
  const bytes = await flatBook();
  const bs = 4096;
  const before = await openCost(pdfjs, bytes, bs);
  assert.equal(before.pages, 40);
  assert.ok(before.share > 0.5, `expected most blocks to be read, got ${before.share}`);

  const out = await regroupPages(PDFLib, bytes);
  const after = await openCost(pdfjs, out, bs);
  assert.equal(after.pages, 40);
  assert.ok(after.share < before.share / 2, `regrouped: ${after.share} vs ${before.share}`);
  assert.match(await textOf(out, 37), /Page 37 of the test book/);
  assert.match(await textOf(out, 1), /Page 1 of the test book/);
  // Groups of 16: 16 + 16 + 8.
  const re = await PDFLib.PDFDocument.load(out);
  const kids = re.catalog.lookup(PDFLib.PDFName.of('Pages')).lookup(PDFLib.PDFName.of('Kids'));
  assert.deepEqual(kids.asArray().map((k) => re.context.lookup(k).lookup(PDFLib.PDFName.of('Count')).asNumber()), [16, 16, 8]);

  // lighten() does the same when it pays off, and leaves good or small PDFs alone.
  const loadPdfLib = async () => PDFLib;
  const lighter = await lighten(pdfjs, loadPdfLib, bytes, bs);
  assert.notEqual(lighter, bytes);
  assert.equal(await lighten(pdfjs, loadPdfLib, out, bs), out);
  assert.equal(await lighten(pdfjs, loadPdfLib, bytes, 512 * 1024), bytes); // under 8 blocks
  assert.deepEqual(await readToc(await pdfjs.getDocument({ data: out.slice(), verbosity: 0 }).promise), []);
});

test('books: a PDF in blocks opens with only the blocks a page needs', async () => {
  const bytes = await regroupPages(PDFLib, await flatBook());
  const bs = 4096, asked = new Set();
  const getBlock = async (i) => { asked.add(i); return bytes.slice(i * bs, (i + 1) * bs).buffer; };
  const doc = await openBlocks(pdfjs, { pdf: { size: bytes.length, bs } }, getBlock, (e) => assert.fail(e));
  const text = (await (await doc.getPage(30)).getTextContent()).items.map((x) => x.str).join(' ');
  assert.match(text, /Page 30 of the test book/);
  assert.ok(asked.size < Math.ceil(bytes.length / bs) / 2, `read ${asked.size} blocks`);
  await doc.destroy();
});
