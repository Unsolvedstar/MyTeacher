// Textbook PDFs in the browser: the table of contents, preparing a PDF to be
// kept online in blocks, and reading it back. Used by app.js and the tests.

export const BLOCK = 512 * 1024; // the server's block size (PDF_BLOCK in lib/store.js)

/**
 * The PDF's own table of contents (its bookmarks), two levels deep:
 * [{t, p, d}] with the title, the PDF page (from 1) and the depth
 * (0 = chapter, 1 = section), in page order. Empty when the PDF has none.
 * doc is a pdf.js document.
 */
export async function readToc(doc, maxDepth = 2) {
  let items = (await doc.getOutline().catch(() => null)) || [];
  // One bookmark wrapping the whole book (its title): use what is inside it.
  while (items.length === 1 && items[0].items?.length) items = items[0].items;
  const out = [];
  async function walk(list, d) {
    for (const it of list) {
      if (out.length >= 1500) return;
      const t = String(it.title || '').replace(/\s+/g, ' ').trim().slice(0, 160);
      const p = await pageOf(doc, it.dest);
      if (t && p) out.push({ t, p, d });
      if (d + 1 < maxDepth && it.items?.length) await walk(it.items, d + 1);
    }
  }
  await walk(items, 0);
  // Page order (stable, so a chapter stays before its first section), no repeats.
  const seen = new Set();
  return out
    .map((x, i) => ({ x, i }))
    .sort((a, b) => a.x.p - b.x.p || a.i - b.i)
    .map(({ x }) => x)
    .filter((x) => {
      const k = `${x.p}|${x.t}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

async function pageOf(doc, dest) {
  try {
    const d = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(d) || d[0] == null) return 0;
    return (typeof d[0] === 'object' ? await doc.getPageIndex(d[0]) : Number(d[0])) + 1;
  } catch {
    return 0;
  }
}

/**
 * What opening a PDF from blocks costs: {share, pages}, where share is the part
 * of its blocks pdf.js reads to open it and find a page in the middle. Done on
 * the bytes in memory, before uploading.
 */
export async function openCost(pdfjs, bytes, bs) {
  const got = new Set();
  class Memory extends pdfjs.PDFDataRangeTransport {
    requestDataRange(begin, end) {
      const first = Math.floor(begin / bs), last = Math.floor((Math.min(end, bytes.length) - 1) / bs);
      for (let i = first; i <= last; i++) got.add(i);
      const s = first * bs, e = Math.min(bytes.length, (last + 1) * bs);
      setTimeout(() => this.onDataRange(s, bytes.slice(s, e)), 0);
    }
  }
  const doc = await pdfjs.getDocument({ range: new Memory(bytes.length, null), rangeChunkSize: bs, disableAutoFetch: true, disableStream: true, isEvalSupported: false }).promise;
  try {
    await doc.getPage(Math.ceil(doc.numPages / 2));
    return { share: got.size / Math.ceil(bytes.length / bs), pages: doc.numPages };
  } finally {
    await doc.destroy();
  }
}

/**
 * Rewrite a PDF's list of pages as small groups. Some PDFs (OpenStax Calculus,
 * for one) list every page in one flat list, so pdf.js must read every page's
 * entry, spread through the whole file, before it can show any page. With
 * groups of 16 it reads a few small entries instead. PDFLib is pdf-lib.
 */
export async function regroupPages(PDFLib, bytes, group = 16) {
  const { PDFDocument, PDFName, PDFNumber } = PDFLib;
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context, pages = doc.getPages();
  const rootRef = doc.catalog.get(PDFName.of('Pages')), root = ctx.lookup(rootRef);
  // Settings a page inherits from the groups it was in move onto the page itself.
  const inherited = ['Resources', 'MediaBox', 'CropBox', 'Rotate'].map((k) => PDFName.of(k));
  for (const p of pages) {
    for (const k of inherited) {
      if (p.node.get(k)) continue;
      const v = p.node.getInheritableAttribute(k);
      if (v) p.node.set(k, v);
    }
  }
  const groups = [];
  for (let i = 0; i < pages.length; i += group) {
    const kids = pages.slice(i, i + group);
    const ref = ctx.register(ctx.obj({ Type: 'Pages', Kids: kids.map((p) => p.ref), Count: kids.length, Parent: rootRef }));
    for (const p of kids) p.node.set(PDFName.of('Parent'), ref);
    groups.push(ref);
  }
  root.set(PDFName.of('Kids'), ctx.obj(groups));
  root.set(PDFName.of('Count'), PDFNumber.of(pages.length));
  return doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
}

/**
 * The bytes to keep online for a PDF: the PDF as it is, or regrouped when
 * opening it as it is would download most of the file. Regrouping is kept only
 * if it has the same pages and really is cheaper. loadPdfLib() loads pdf-lib.
 */
export async function lighten(pdfjs, loadPdfLib, bytes, bs, onStatus) {
  if (bytes.length < bs * 8) return bytes; // a small file: it's cheap to read anyway
  const before = await openCost(pdfjs, bytes, bs);
  if (before.share < 0.3) return bytes;
  onStatus?.('Arranging the PDF so a page can be opened without downloading the whole book…');
  try {
    const out = await regroupPages(await loadPdfLib(), bytes);
    const after = await openCost(pdfjs, out, bs);
    if (after.pages === before.pages && after.share < before.share / 2) return out;
  } catch {
    // Encrypted or unusual PDFs: keep them as they are.
  }
  return bytes;
}

/**
 * Open a PDF kept online in blocks, fetching only the blocks pdf.js asks for.
 * pdfjs: the pdf.js module. book.pdf: {size, bs, v}. getBlock(i) resolves to
 * an ArrayBuffer. onError(err) is called if a block can't be fetched (pdf.js
 * itself would wait for it forever).
 */
export function openBlocks(pdfjs, book, getBlock, onError) {
  const { size, bs } = book.pdf;
  const cache = new Map();
  const block = (i) => {
    if (!cache.has(i)) cache.set(i, getBlock(i).catch((e) => { cache.delete(i); throw e; }));
    return cache.get(i);
  };
  class Blocks extends pdfjs.PDFDataRangeTransport {
    requestDataRange(begin, end) {
      const first = Math.floor(begin / bs), last = Math.floor((Math.min(end, size) - 1) / bs);
      const want = [];
      for (let i = first; i <= last; i++) want.push(block(i));
      Promise.all(want).then((parts) => {
        const data = new Uint8Array(parts.reduce((a, p) => a + p.byteLength, 0));
        let at = 0;
        for (const p of parts) { data.set(new Uint8Array(p), at); at += p.byteLength; }
        this.onDataRange(first * bs, data);
      }, onError);
    }
  }
  return pdfjs.getDocument({ range: new Blocks(size, null), rangeChunkSize: bs, disableAutoFetch: true, disableStream: true, isEvalSupported: false }).promise;
}
