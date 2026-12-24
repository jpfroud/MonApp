import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { visioExportSelection } from './fixtures/visio-export.mjs';
import { button, english, reads, shoot } from './languages-support.mjs';
import { chooseLibraryImport, registerByApi } from './support.mjs';

const own = ['Ana Stone', 'Roadmap'];
test.use({ actionTimeout: 10_000, acceptDownloads: true });
const json = async (response, status = 200) => { expect(response.status(), response.url()).toBe(status); return response.json(); };
async function look(page, name, scope, written = own) {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await reads(page, written, scope);
    await shoot(page, `files-${name}`);
  }
}
/** Un tableau anglais, avec les formes que l’export Visio accepte. */
async function open(page) {
  await english(page);
  await registerByApi(page, 'Ana Stone');
  const objects = visioExportSelection(() => randomUUID()).slice(0, 4);
  const { board } = await json(await page.request.post('/api/boards/import', { data: { name: 'Roadmap', objects } }), 201);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('Live');
  return { board, objects };
}
const menu = page => page.locator('#board-options-panel');
const option = async (page, name) => { await button(page, 'Board options').click(); await menu(page).getByRole('button', { name }).click(); };
const setting = async (page, section, name) => {
  await option(page, /^Options$/u);
  await button(menu(page), 'Board settings').click();
  await button(page.getByRole('dialog'), section).click();
  await button(page.getByRole('dialog'), name).click();
};

test('every import window reads in English, from home and from the board', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await page.goto('/');
  for (const [format, title] of [['Mermaid', 'Import a Mermaid diagram'], ['PowerPoint', 'Import a PowerPoint presentation'], ['Visio', 'Import a Visio drawing'],
    ['Draw.io', 'Import a Draw.io drawing'], ['PDF', 'Import a PDF'], ['From Mural', 'Import from Mural'], ['Batch of diagrams', 'Import a batch of diagrams']]) {
    await button(page, 'More ways to create').click();
    await page.getByRole('menuitem', { name: 'Import', exact: true }).click();
    await page.getByRole('dialog', { name: 'Choose an import format' }).getByRole('button', { name: format, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: title });
    await expect(dialog).toBeVisible();
    if (format === 'Visio') {
      await dialog.getByLabel('Visio file').setInputFiles({ name: 'Roadmap.vsdx', mimeType: 'application/vnd.ms-visio.drawing', buffer: Buffer.from('Roadmap') });
      await expect(dialog.getByRole('alert')).toBeVisible();
    }
    await look(page, `import-${format}`, dialog);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

test('board import windows read in English', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  for (const title of ['Import an Excel workbook', 'Import a Word document', 'Insert a Mermaid diagram', 'Insert a Draw.io page', 'Import a CSV org chart']) {
    await setting(page, 'Insert and import', title);
    const dialog = page.getByRole('dialog', { name: title });
    await expect(dialog).toBeVisible();
    if (title.endsWith('org chart')) {
      await dialog.getByRole('textbox').fill('Nom;Fonction;Responsable;Identifiant\nAna Stone;Roadmap;;a');
      await button(dialog, 'Preview').click();
      await expect(dialog.getByText('1 person', { exact: true })).toBeVisible();
    }
    await look(page, title, dialog);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

test('files, versions and exports read in English, and an English file opens in a French Canevif', async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  const { board, objects } = await open(page);
  const headers = { 'X-MonApp-Account': (await json(await page.request.get('/api/auth/me'))).user.id };
  await json(await page.request.post(`/api/boards/${board.id}/versions`, { headers, data: { name: 'Roadmap 1' } }), 201);

  await option(page, /^Export/u);
  const window = page.getByRole('dialog', { name: 'Export', exact: true });
  for (const format of ['PNG', 'PDF', 'SVG', 'CSV', 'JSON']) {
    await window.getByRole('radio', { name: format, exact: true }).check();
    await look(page, `export-${format}`, window);
  }
  await page.keyboard.press('Escape');

  await setting(page, 'Insert and import', 'Board files');
  const files = page.locator('.board-attachments').first();
  await expect(page.getByText('No files on this board.')).toBeVisible();
  await page.locator('input[type=file]').last().setInputFiles({ name: 'Roadmap.txt', mimeType: 'text/plain', buffer: Buffer.from('Roadmap') });
  await button(page, 'Add file').click();
  await expect(page.getByText('File added.')).toBeVisible();
  await look(page, 'attachments', await files.count() ? files : page.getByRole('dialog'));
  await page.keyboard.press('Escape');

  await option(page, 'Version history');
  const history = page.getByRole('dialog', { name: 'Version history' });
  await expect(history.getByRole('slider', { name: 'Version shown' })).toBeVisible();
  await history.getByRole('button', { name: 'Previous version' }).click();
  await expect(history.getByRole('button', { name: /^Actions for the version/u })).toBeVisible();
  const written = [...own, ...objects.flatMap(({ text }) => text ? [text] : [])];
  await look(page, 'versions', history, written);
  for (const [name, slug] of [['Version details and sharing', 'details'], ['Rename', 'rename'], ['Delete this version', 'delete']]) {
    await history.getByRole('button', { name: /^Actions for the version/u }).click();
    await page.getByRole('menuitem', { name }).click();
    const dialog = page.getByRole('dialog').last();
    await look(page, `version-${slug}`, dialog, written);
    await page.keyboard.press('Escape');
    await expect(history.getByRole('slider', { name: 'Version shown' })).toBeVisible();
  }
  await page.keyboard.press('Escape');

  // Le dessin Visio et la copie JSON sortent en anglais ; la même personne les rouvre en français.
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('Live');
  await page.getByRole('main').press('ControlOrMeta+a');
  const saved = {};
  for (const [format, command] of [['Visio', 'Export selection as Visio'], ['JSON', /^Export as JSON|^Export the board/u]]) {
    await option(page, /^Export/u);
    await window.getByRole('radio', { name: format, exact: true }).check();
    const [download] = await Promise.all([page.waitForEvent('download'), window.getByRole('button', { name: command }).click()]);
    saved[format] = { name: download.suggestedFilename(), buffer: await readFile(await download.path()) };
    if (await window.isVisible()) await page.keyboard.press('Escape');
  }
  const context = await browser.newContext({ baseURL });
  try {
    const french = await context.newPage();
    await registerByApi(french, 'Ana Stone');
    for (const [format, title, field, name] of [['Visio', 'Importer un dessin Visio', 'Fichier Visio', 'Créer le tableau'], ['Tableau Canevif (JSON)', 'Importer un tableau', undefined, undefined]]) {
      await french.goto('/');
      await chooseLibraryImport(french, format);
      const dialog = french.getByRole('dialog', { name: title });
      const file = saved[format === 'Visio' ? 'Visio' : 'JSON'];
      const input = field ? dialog.getByLabel(field) : dialog.locator('input[type=file]');
      await input.setInputFiles({ name: file.name, mimeType: format === 'Visio' ? 'application/vnd.ms-visio.drawing' : 'application/json', buffer: file.buffer });
      const created = french.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/boards/import');
      await (name ? button(dialog, name) : dialog.getByRole('button', { name: /^(Importer|Créer)/u })).click();
      const { board: imported } = await json(await created, 201);
      const back = (await json(await french.request.get(`/api/boards/${imported.id}`))).objects;
      const texts = list => list.filter(({ type, text }) => type !== 'frame' && text).map(({ text }) => text).sort();
      expect(texts(back)).toEqual(texts(objects));
    }
  } finally { await context.close(); }
});
