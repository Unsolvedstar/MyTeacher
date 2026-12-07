// Pull the text out of a PDF, one string per page, using Mozilla's pdf.js.
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';

export async function extractPages(buffer, onPage = () => {}) {
  const doc = await getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: VerbosityLevel.ERRORS,
  }).promise;
  const pages = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let s = '';
      for (const item of content.items) {
        s += item.str || '';
        s += item.hasEOL ? '\n' : ' ';
      }
      pages.push(s.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim());
      page.cleanup();
      onPage(n, doc.numPages);
    }
  } finally {
    await doc.destroy();
  }
  return pages;
}
