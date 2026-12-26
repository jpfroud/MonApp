import { expect, test } from '@playwright/test';
import { registerByApi, chooseLibraryImport } from './support.mjs';

const importPath = '/api/boards/import';

// A plain PDF built independently of the application's renderer and PDF export.
export function pdfFixture() {
  const stream = content => `<< /Length ${Buffer.byteLength(content, 'ascii')} >>\nstream\n${content}\nendstream`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /OpenAction 11 0 R >>',
    '<< /Type /Pages /Count 3 /Kids [3 0 R 5 0 R 7 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 360] /Resources << >> /Contents 4 0 R /Annots [9 0 R] >>',
    stream('0.78 0.20 0.24 rg 0 0 240 360 re f\n0.94 0.77 0.14 rg 0 0 32 42 re f'),
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 200] /Resources << >> /Contents 6 0 R >>',
    stream('0.13 0.64 0.29 rg 0 0 360 200 re f'),
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /CropBox [60 40 300 160] /Rotate 90 /Resources << /ExtGState << /Half 10 0 R >> >> /Contents 8 0 R >>',
    stream([
      '0.86 0.04 0.64 rg 0 0 60 300 re f 300 0 100 300 re f 60 0 240 40 re f 60 160 240 140 re f',
      '0.12 0.35 0.72 rg 60 40 84 120 re f',
      'q /Half gs 0 0.20 0.72 rg 146 68 64 64 re f Q',
    ].join('\n')),
    '<< /Type /Annot /Subtype /Link /Rect [104 158 140 200] /Border [0 0 3] /C [0 1 0] /A << /S /URI /URI (https://pdf-asset.example.invalid/canevif-pdf-fixture) >> >>',
    '<< /Type /ExtGState /ca 0.5 /CA 0.5 >>',
    '<< /S /JavaScript /JS (app.alert\\("pdf-open-action-canary"\\);) >>',
  ];
  let file = '%PDF-1.4\n';
  const offsets = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(file, 'ascii'));
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(file, 'ascii');
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) file += `${String(offset).padStart(10, '0')} 00000 n \n`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(file, 'ascii');
}

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const createButton = dialog => button(dialog, 'Créer le tableau');
const previewOf = (dialog, number = 1) => dialog.getByRole('img', {
  name: number === 1 ? 'Aperçu de la première page' : `Aperçu de la page ${number}`, exact: true,
});
const rangeOf = dialog => dialog.getByLabel('Pages à importer', { exact: true });

async function openImport(page) {
  await chooseLibraryImport(page, 'PDF');
  return page.getByRole('dialog', { name: 'Importer un PDF', exact: true });
}

async function load(dialog, buffer, name = 'trois-pages.pdf') {
  await dialog.getByLabel('Fichier PDF', { exact: true }).setInputFiles({ name, mimeType: 'application/pdf', buffer });
}

async function previewReady(dialog, number = 1) {
  const preview = previewOf(dialog, number);
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
  await expect(dialog.getByText(`Page ${number} sur 3`, { exact: true })).toBeVisible();
  return preview;
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

function observeImports(page) {
  const writes = [];
  const outbound = [];
  const browserActions = [];
  page.on('popup', () => browserActions.push('popup'));
  page.on('dialog', dialog => {
    browserActions.push(dialog.type());
    void dialog.dismiss();
  });
  const origin = new URL(page.url()).origin;
  page.context().on('request', request => {
    const url = new URL(request.url());
    if (!['http:', 'https:'].includes(url.protocol)) return;
    if (url.origin !== origin) outbound.push(url.origin);
    if (url.origin === origin && url.pathname === importPath && request.method() === 'POST') writes.push(url.pathname);
  });
  return { writes, outbound, browserActions };
}

async function decodePages(page, urls) {
  return page.evaluate(async srcs => Promise.all(srcs.map(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    const width = canvas.width = image.naturalWidth;
    const height = canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const sample = (x, y) => Array.from(context.getImageData(Math.floor(width * x), Math.floor(height * y), 1, 1).data);
    return { width, height, upper: sample(0.50, 0.12), center: sample(0.50, 0.50), lower: sample(0.08, 0.92) };
  })), urls);
}

function pixelLike(actual, expected) {
  for (const [index, channel] of actual.entries()) expect(Math.abs(channel - expected[index])).toBeLessThan(23);
}

test('selected PDF pages atomically create a private board in document order and replay the same lost receipt', async ({ page, browser, baseURL }, testInfo) => {
  const outsiderContext = await browser.newContext({ baseURL });
  try {
    const outsider = await outsiderContext.newPage();
    await Promise.all([registerByApi(page, 'Louise'), registerByApi(outsider, 'Sacha')]);
    const { user: owner } = await json(await page.request.get('/api/auth/me'));
    await page.goto('/');
    const { writes, outbound, browserActions } = observeImports(page);
    const dialog = await openImport(page);
    const source = pdfFixture();
    await load(dialog, source);
    await previewReady(dialog);
    const name = 'Cadrage importé depuis un PDF';
    await dialog.getByLabel('Nom du tableau', { exact: true }).fill(name);
    await rangeOf(dialog).fill('3,1');
    const navigation = dialog.getByRole('group', { name: 'Navigation de l’aperçu PDF', exact: true });
    const previous = button(navigation, 'Page précédente');
    const next = button(navigation, 'Page suivante');
    await expect(previous).toBeDisabled();

    // The external annotation covers the image center on page one. It cannot be activated.
    const libraryUrl = page.url();
    await previewOf(dialog).click();
    await expect(page).toHaveURL(libraryUrl);
    await expect(dialog.getByRole('link')).toHaveCount(0);
    await next.click();
    const secondPreview = await previewReady(dialog, 2);
    const [secondImage] = await decodePages(page, [await secondPreview.getAttribute('src')]);
    expect(secondImage.width / secondImage.height).toBeCloseTo(1.8, 2);
    pixelLike(secondImage.center, [33, 163, 74, 255]);

    await next.click();
    const thirdPreview = await previewReady(dialog, 3);
    const [thirdImage] = await decodePages(page, [await thirdPreview.getAttribute('src')]);
    expect(thirdImage.width / thirdImage.height).toBeCloseTo(0.5, 2);
    pixelLike(thirdImage.upper, [31, 89, 184, 255]);
    pixelLike(thirdImage.center, [128, 153, 219, 255]);
    await expect(next).toBeDisabled();
    await previous.click();
    await previewReady(dialog, 2);
    await previous.click();
    await previewReady(dialog);
    await expect(previous).toBeDisabled();
    await expect(rangeOf(dialog)).toHaveValue('3,1');
    expect(browserActions).toEqual([]);
    const matchingBoards = async () => (await json(await page.request.get('/api/boards'))).boards
      .filter(board => board.name === name).map(board => board.id);
    expect(await matchingBoards()).toEqual([]);
    expect(writes).toEqual([]);

    // Let the genuine POST commit before simulating the lost reply at the fetch caller.
    await page.evaluate(path => {
      const regularFetch = window.fetch.bind(window);
      window.pdfReceipts = [];
      window.fetch = async (url, init) => {
        const response = await regularFetch(url, init);
        if (init?.method !== 'POST' || new URL(url, location.href).pathname !== path) return response;
        window.pdfReceipts.push({
          account: new Headers(init.headers).get('X-Canevif-Account'),
          submitted: JSON.parse(init.body), status: response.status, payload: await response.clone().json(),
        });
        if (window.pdfReceipts.length === 1) throw new TypeError('Réponse perdue dans la recette PDF.');
        return response;
      };
    }, importPath);
    const create = createButton(dialog);
    await create.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(create).toBeEnabled();
    const receipts = () => page.evaluate(() => window.pdfReceipts);
    const [accepted, extra] = await receipts();
    expect(extra).toBeUndefined();
    expect(accepted).toMatchObject({ account: owner.id, status: 201,
      submitted: { name, importId: expect.stringMatching(/^[0-9a-f-]{36}$/iu) },
      payload: { board: { name, role: 'owner' } },
    });
    const { id } = accepted.payload.board;
    const path = `/api/boards/${id}`;
    expect(accepted.payload.board.organizationId).toBeUndefined();
    expect(await matchingBoards()).toEqual([id]);
    expect((await outsider.request.get(path)).status()).toBe(404);

    await create.click();
    await expect(page).toHaveURL(new RegExp(`[?&]board=${id}(?:&|$)`, 'u'));
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(await receipts()).toEqual([accepted, accepted]);
    expect(writes).toEqual([importPath, importPath]);
    expect(await matchingBoards()).toEqual([id]);

    const committed = await json(await page.request.get(path));
    expect(committed.revision).toBe(0);
    expect(committed.objects.map(object => object.id)).toEqual(accepted.submitted.objects.map(object => object.id));
    expect(committed.objects).toHaveLength(4);
    const frames = committed.objects.filter(object => object.type === 'frame');
    expect(frames.map(frame => frame.text)).toEqual(['Page 1', 'Page 3']);
    const urls = frames.map(frame => {
      const children = committed.objects.filter(object => object.frameParentId === frame.id);
      expect(children).toHaveLength(1);
      const [image] = children;
      expect(image.type).toBe('image');
      expect(image.url).toMatch(/^data:image\/jpeg;base64,/u);
      expect(image).not.toHaveProperty('linkUrl');
      expect(image.x).toBeGreaterThanOrEqual(frame.x);
      expect(image.y).toBeGreaterThanOrEqual(frame.y);
      expect(image.x + image.w).toBeLessThanOrEqual(frame.x + frame.w + 1);
      expect(image.y + image.h).toBeLessThanOrEqual(frame.y + frame.h + 1);
      return image.url;
    });
    expect(JSON.stringify(committed.objects)).not.toMatch(/pdf-asset\.example\.invalid|pdf-open-action-canary/u);
    const [first, third] = await decodePages(page, urls);
    expect(first.width / first.height).toBeCloseTo(2 / 3, 2);
    expect(third.width / third.height).toBeCloseTo(1 / 2, 2);
    pixelLike(first.center, [199, 51, 61, 255]);
    pixelLike(first.lower, [240, 196, 36, 255]);
    pixelLike(third.upper, [31, 89, 184, 255]);
    pixelLike(third.center, [128, 153, 219, 255]);
    pixelLike(third.lower, [255, 255, 255, 255]);
    await testInfo.attach('document-source.pdf', { body: source, contentType: 'application/pdf' });
    for (const [index, number] of [1, 3].entries()) {
      await testInfo.attach(`page-${number}-extraite.jpg`, { body: Buffer.from(urls[index].split(',')[1], 'base64'), contentType: 'image/jpeg' });
    }
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect((await json(await page.request.get(path))).objects).toEqual(committed.objects);
    expect(outbound).toEqual([]);
    expect(browserActions).toEqual([]);
  } finally {
    await outsiderContext.close();
  }
});

test('invalid PDF selections and cancellation leave the library untouched', async ({ page }) => {
  await registerByApi(page, 'Camille');
  await page.goto('/');
  const { writes, outbound } = observeImports(page);
  const dialog = await openImport(page);
  const create = createButton(dialog);
  const source = pdfFixture();
  await load(dialog, source);
  await previewReady(dialog);
  await rangeOf(dialog).fill('0,4');
  await create.click();
  await expect(dialog.getByRole('alert')).toContainText('Choisissez des pages comprises entre 1 et 3.');
  expect(writes).toEqual([]);
  await rangeOf(dialog).fill('1-2');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(create).toBeEnabled();

  await load(dialog, Buffer.from('%PDF-1.4\ncontenu incomplet'), 'incomplet.pdf');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(previewOf(dialog)).toHaveCount(0);
  await expect(create).toBeDisabled();

  await load(dialog, source);
  await previewReady(dialog);
  await button(dialog, 'Annuler').click();
  await expect(dialog).toBeHidden();
  expect(writes).toEqual([]);
  expect(outbound).toEqual([]);
  expect((await json(await page.request.get('/api/boards'))).boards).toEqual([]);
});

test('replacing or cancelling an opening PDF terminates its worker and never sends an import', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    const state = window.pdfOpening = { pauseNext: true, blocked: 0, terminated: 0 };
    window.Worker = new Proxy(NativeWorker, {
      construct(Worker, args) {
        const worker = new Worker(...args);
        const path = new URL(String(args[0]), location.href).pathname;
        if (!state.pauseNext || !/(?:^|\/)pdf\.worker[.-]/u.test(path)) return worker;
        state.pauseNext = false;
        // Keep this real worker suspended before it receives the document bytes.
        worker.postMessage = () => { state.blocked += 1; };
        const terminate = worker.terminate.bind(worker);
        worker.terminate = () => { state.terminated += 1; terminate(); };
        return worker;
      },
    });
  });
  await registerByApi(page, 'Morgan');
  await page.goto('/');
  const { writes } = observeImports(page);
  const dialog = await openImport(page);
  const waitForOpening = async () => {
    await expect(dialog.getByRole('status')).toContainText('Lecture du PDF');
    await expect.poll(() => page.evaluate(() => window.pdfOpening.blocked)).toBeGreaterThan(0);
    await expect(createButton(dialog)).toBeDisabled();
  };
  const source = pdfFixture();
  await load(dialog, source, 'ouverture-en-cours.pdf');
  await waitForOpening();
  await load(dialog, source, 'ouverture-de-remplacement.pdf');
  await previewReady(dialog);
  await expect(dialog.getByLabel('Nom du tableau', { exact: true })).toHaveValue('ouverture-de-remplacement');
  await expect.poll(() => page.evaluate(() => window.pdfOpening.terminated)).toBe(1);
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  await page.evaluate(() => { window.pdfOpening.pauseNext = true; window.pdfOpening.blocked = 0; });
  await load(dialog, source, 'ouverture-annulee.pdf');
  await waitForOpening();
  await button(dialog, 'Annuler').click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.pdfOpening.terminated)).toBe(2);
  expect(writes).toEqual([]);
  expect((await json(await page.request.get('/api/boards'))).boards).toEqual([]);
});
