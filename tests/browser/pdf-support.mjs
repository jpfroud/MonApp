import { readFile } from 'node:fs/promises';

const site = 'https://lecteur.example.test/';
const library = name => readFile(new URL(`../../node_modules/pdfjs-dist/build/${name}`, import.meta.url));

/** Ouvre un vrai fichier PDF dans un lecteur, pdf.js, sous le moteur testé, sans rien demander au réseau. */
export async function openPdf(browser, bytes) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const files = { '': '<!doctype html><title>Lecteur</title>', 'pdf.min.mjs': await library('pdf.min.mjs'),
      'pdf.worker.min.mjs': await library('pdf.worker.min.mjs'), 'fichier.pdf': bytes };
    const types = { '': 'text/html', 'fichier.pdf': 'application/pdf' };
    await context.route('**/*', route => {
      const name = route.request().url().slice(site.length);
      return name in files ? route.fulfill({ contentType: types[name] ?? 'text/javascript', body: files[name] }) : route.abort();
    });
    const page = await context.newPage();
    await page.goto(site);
    const pages = await page.evaluate(async () => {
      const pdfjs = await import(new URL('pdf.min.mjs', location.href).href);
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', location.href).href;
      const data = new Uint8Array(await (await fetch('fichier.pdf')).arrayBuffer());
      window.reader = await pdfjs.getDocument({ data }).promise;
      const sizes = [];
      for (let number = 1; number <= window.reader.numPages; number++) {
        const { width, height } = (await window.reader.getPage(number)).getViewport({ scale: 1 });
        sizes.push({ width, height });
      }
      return sizes;
    });
    return {
      pages,
      /** Textes que le lecteur sait chercher et copier : leurs mots, et leur place dans l’unité du PDF, du haut de la page. */
      texts: number => page.evaluate(async number => {
        const sheet = await window.reader.getPage(number);
        const { height } = sheet.getViewport({ scale: 1 });
        return (await sheet.getTextContent()).items.filter(({ str }) => str.trim())
          .map(({ str, transform, width }) => ({ text: str, x: transform[4], y: height - transform[5], width }));
      }, number),
      /** Couleurs lues sur la page affichée à `scale`, en des points donnés dans l’unité du PDF. */
      colors: (number, points, scale = 1) => page.evaluate(async ({ number, points, scale }) => {
        const sheet = await window.reader.getPage(number);
        const viewport = sheet.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext('2d', { willReadFrequently: true });
        await sheet.render({ canvas, canvasContext: context, viewport }).promise;
        return points.map(([x, y]) => [...context.getImageData(Math.floor(x * scale), Math.floor(y * scale), 1, 1).data.slice(0, 3)]);
      }, { number, points, scale }),
      close: () => context.close(),
    };
  } catch (error) {
    await context.close();
    throw error;
  }
}
