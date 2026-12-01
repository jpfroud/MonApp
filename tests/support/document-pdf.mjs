export async function inspectDocumentPdf(bytes) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = getDocument({ data: new Uint8Array(bytes), disableFontFace: true });
  try {
    const pdf = await loading.promise;
    const pages = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const content = await page.getTextContent({ disableNormalization: true });
      const items = content.items.filter(item => Object.hasOwn(item, 'str') && item.str.trim());
      pages.push({ width: page.view[2], height: page.view[3], items,
        text: items.map(item => item.str).join(' ').replace(/\s+/gu, ' ') });
    }
    return pages;
  } finally { await loading.destroy(); }
}
