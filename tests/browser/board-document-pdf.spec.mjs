import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { inspectDocumentPdf } from '../support/document-pdf.mjs';
import { grantByApi, registerByApi, expectedDownloadFilename } from './support.mjs';

const exportLabel = 'Exporter le document publié en PDF';
const titleField = dialog => dialog.getByRole('textbox', { name: 'Titre du document', exact: true });
const exportButton = dialog => dialog.getByRole('button', { name: exportLabel, exact: true });

async function seed(owner, title, source) {
  const object = { id: randomUUID(), type: 'document', x: 30, y: 50, w: 430, h: 278,
    text: encodeBoardDocument({ title, blocks: [{ id: 'checked', kind: 'checklist', text: source, checked: true },
      { id: 'last', kind: 'paragraph', text: 'Fin du document' }] }) };
  const imported = await owner.request.post('/api/boards/import', { data: { name: 'Export du document', objects: [object] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  return { path: '/api/boards/' + board.id, url: '/?board=' + board.id + '#object=' + object.id,
    boardId: board.id, endpoint: '/api/boards/' + board.id + '/document-export/' + object.id };
}

async function documentDialog(page, mode, url) {
  if (url) await page.goto(url);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await properties.getByRole('button', { name: mode + ' le document', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Document', exact: true });
  await expect(dialog).toBeVisible();
  await expect(exportButton(dialog)).toBeEnabled();
  return dialog;
}

async function transferPdf(page, dialog) {
  const action = exportButton(dialog);
  await action.focus();
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  const pages = await inspectDocumentPdf(await readFile(await download.path()));
  await expect(action).toBeFocused();
  return { download, pages, text: pages.map(page => page.text).join(' ') };
}

async function installResponseHold(page, endpoint, holdConditionalRead) {
  await page.evaluate(({ endpoint, holdConditionalRead }) => {
    const fetch = window.fetch.bind(window);
    const createObjectURL = URL.createObjectURL.bind(URL);
    const gate = Promise.withResolvers();
    const receipt = { status: 0, delivered: false, urls: 0, release: gate.resolve };
    window.documentExportReceipt = receipt;
    window.fetch = async (input, options) => {
      const response = await fetch(input, options);
      if (receipt.status || new URL(input, location.href).pathname !== endpoint
        || new Headers(options?.headers).has('If-Match') !== holdConditionalRead) return response;
      receipt.status = response.status;
      await gate.promise;
      receipt.delivered = true;
      return response;
    };
    URL.createObjectURL = value => {
      if (value.type === 'application/pdf') receipt.urls++;
      return createObjectURL(value);
    };
  }, { endpoint, holdConditionalRead });
}

async function releaseResponse(page) {
  return page.evaluate(async () => {
    const receipt = window.documentExportReceipt;
    receipt.release();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { delivered: receipt.delivered, urls: receipt.urls };
  });
}

test('the published PDF is selectable for two accounts and excludes the editor draft', async ({ browserName, page: owner, browser, baseURL }, testInfo) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Sacha Édition'), registerByApi(reader, 'Camille Lecture')]);
    const title = 'Œuvre publiée — Česky και Київ';
    const beginning = 'Échéance à 23 € — compte rendu «\u00a0accepté\u202f». Άλφα µ μ Σ σ ς. е\u0308 Ё.';
    const typography = 'Relevé A‑3 · −12 ℃ · 8 ‰ · № 18 · 30 ₴, 45 ₺, 55 ₽.';
    const lines = Array.from({ length: 49 }, (_, index) => (index + 1) + '. Καλημέρα — український текст.');
    const source = [beginning, typography, ...lines].join('\n');
    const board = await seed(owner, title, source);
    await grantByApi(owner, board.boardId, email, 'viewer');
    const requests = [];
    const domains = [owner, reader];
    for (const page of domains) {
      await page.route('**/*', route => {
        const requested = new URL(route.request().url());
        if (requested.origin !== new URL(baseURL).origin) {
          requests.push(requested.origin);
          return route.abort();
        }
        return route.continue();
      });
    }
    const before = await (await owner.request.get(board.path)).json();
    const [editor, reading] = await Promise.all([documentDialog(owner, 'Modifier', board.url), documentDialog(reader, 'Lire', board.url)]);
    await titleField(editor).fill('Titre non publié');
    await editor.getByRole('textbox', { name: 'Texte du bloc 1', exact: true }).fill('Texte non publié');

    const fromOwner = await transferPdf(owner, editor);
    const fromReader = await transferPdf(reader, reading);
    for (const result of [fromOwner, fromReader]) {
      expect(result.download.suggestedFilename()).toBe(expectedDownloadFilename(title + '.pdf', browserName));
      const expected = [title, '[x]', beginning.replace(/\s+/gu, ' '), typography, ...lines, 'Fin du document'].join(' ').normalize('NFC');
      expect(result.text).toBe(expected);
      expect(result.pages.length).toBeGreaterThan(1);
    }
    expect(requests).toEqual([]);
    const after = await (await owner.request.get(board.path)).json();
    expect(after.revision).toBe(before.revision);
    expect(after.objects).toEqual(before.objects);
    await fromOwner.download.saveAs(testInfo.outputPath('document-publie.pdf'));
    await testInfo.attach('document publié', { path: testInfo.outputPath('document-publie.pdf'), contentType: 'application/pdf' });

    await editor.getByRole('button', { name: 'Enregistrer le document', exact: true }).press('Enter');
    await expect(editor).toHaveCount(0);
    await expect(reading.getByText('Texte non publié', { exact: true })).toBeVisible();
    const committed = await transferPdf(reader, reading);
    expect(committed.download.suggestedFilename()).toBe(expectedDownloadFilename('Titre non publié.pdf', browserName));
    expect(committed.text).toContain('Titre non publié [x] Texte non publié');
    expect(committed.text).not.toContain('Œuvre publiée');
  } finally { await context.close(); }
});

test('closing the document suppresses a held final confirmation and permits a fresh export', async ({ page }) => {
  await registerByApi(page, 'René Fermeture');
  const board = await seed(page, 'Document fermé', 'Source confirmée');
  const dialog = await documentDialog(page, 'Modifier', board.url);
  await installResponseHold(page, board.endpoint, true);
  await exportButton(dialog).click();
  await expect.poll(() => page.evaluate(() => window.documentExportReceipt.status)).toBe(204);
  await expect(dialog.getByRole('status')).toContainText('Préparation du PDF');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await releaseResponse(page)).toEqual({ delivered: true, urls: 0 });
  const reopened = await documentDialog(page, 'Modifier');
  expect((await transferPdf(page, reopened)).text).toContain('Source confirmée');
});

test('a confirmed change after final PDF verification requires a new export unless the published text returns', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Sacha Publication'), registerByApi(reader, 'Camille Consultation')]);
    const initial = 'Contenu publié initial';
    const current = 'Contenu publié ensuite';
    const board = await seed(owner, 'Publication concurrente', initial);
    await grantByApi(owner, board.boardId, email, 'viewer');
    const [editor, reading] = await Promise.all([documentDialog(owner, 'Modifier', board.url), documentDialog(reader, 'Lire', board.url)]);

    async function publish(document, value) {
      await document.getByRole('textbox', { name: 'Texte du bloc 1', exact: true }).fill(value);
      await document.getByRole('button', { name: 'Enregistrer le document', exact: true }).press('Enter');
      await expect(document).toHaveCount(0);
      await expect(reading.getByText(value, { exact: true })).toBeVisible();
    }

    await test.step('Block a stale download after a confirmed publication', async () => {
      await installResponseHold(reader, board.endpoint, true);
      await exportButton(reading).click();
      await expect.poll(() => reader.evaluate(() => window.documentExportReceipt.status)).toBe(204);
      await publish(editor, current);
      expect(await releaseResponse(reader)).toEqual({ delivered: true, urls: 0 });
      await expect(reading.getByRole('alert')).toContainText('Le document publié a changé.');
      const fresh = await transferPdf(reader, reading);
      expect(fresh.text).toContain(current);
      expect(fresh.text).not.toContain(initial);
    });

    await test.step('Keep the download if the confirmed text returns to the verified content', async () => {
      await installResponseHold(reader, board.endpoint, true);
      await exportButton(reading).click();
      await expect.poll(() => reader.evaluate(() => window.documentExportReceipt.status)).toBe(204);
      await publish(await documentDialog(owner, 'Modifier'), initial);
      await publish(await documentDialog(owner, 'Modifier'), current);
      const [download, receipt] = await Promise.all([reader.waitForEvent('download'), releaseResponse(reader)]);
      expect(receipt).toEqual({ delivered: true, urls: 1 });
      expect((await inspectDocumentPdf(await readFile(await download.path()))).map(page => page.text).join(' ')).toContain(current);
    });
  } finally { await context.close(); }
});

test('a removed reader receives no download after a held initial publication', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Emma Retrait'), registerByApi(reader, 'Loïc Lecture')]);
    const board = await seed(owner, 'Publication contrôlée', 'Contenu canonique');
    await grantByApi(owner, board.boardId, email, 'viewer');
    const dialog = await documentDialog(reader, 'Lire', board.url);
    await installResponseHold(reader, board.endpoint, false);
    await exportButton(dialog).click();
    await expect.poll(() => reader.evaluate(() => window.documentExportReceipt.status)).toBe(200);
    expect((await owner.request.delete(board.path + '/share?email=' + encodeURIComponent(email))).status()).toBe(200);
    expect((await reader.request.get(board.path)).status()).toBe(404);
    await expect(dialog).toHaveCount(0);
    expect(await releaseResponse(reader)).toEqual({ delivered: true, urls: 0 });
  } finally { await context.close(); }
});

test('a character outside the repertoire can still be downloaded as Markdown', async ({ page }) => {
  await registerByApi(page, 'Alex Unicode');
  const source = 'q\u0301 et un emoji 🧪 demeurent dans le Markdown';
  const board = await seed(page, 'Document Unicode', source);
  const dialog = await documentDialog(page, 'Modifier', board.url);
  const pdfDownloads = [];
  page.on('download', file => { if (file.suggestedFilename().endsWith('.pdf')) pdfDownloads.push(file); });
  await installResponseHold(page, board.endpoint, true);
  await exportButton(dialog).press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('U+0301');
  await expect(dialog.getByRole('alert')).toContainText('Markdown');
  const [markdown] = await Promise.all([page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Exporter en Markdown', exact: true }).click()]);
  expect(await readFile(await markdown.path(), 'utf8')).toContain(source);
  expect(pdfDownloads).toEqual([]);
  expect(await page.evaluate(() => window.documentExportReceipt.urls)).toBe(0);
  expect(await page.evaluate(() => window.documentExportReceipt.status)).toBe(0);
});
