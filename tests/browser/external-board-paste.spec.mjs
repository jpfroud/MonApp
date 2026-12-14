import { expect, test } from '@playwright/test';
import { parseTableText } from '../../server/table-text.mjs';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const sample = 'Sujet\tOrdre\nNouvelle idée\t=1+2';
const menuOf = page => page.getByRole('menu', { name: 'Collage externe', exact: true });
const canvasOf = page => page.getByTestId('board-canvas');

const excelHtml = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body>'
  + '<table><tr><td>Ignorer ce texte HTML<img src="/absent-excel.png"></td></tr></table></body></html>';

async function snapshot(page, boardId) {
  const response = await page.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  return response.json();
}

async function openEmptyBoard(page, name) {
  const id = await createBoardByApi(page, name);
  const start = await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(start.status()).toBe(200);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = canvasOf(page);
  return { id, canvas };
}

function paste(target, text, { html, image } = {}) {
  return target.evaluate((element, payload) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', payload.text);
    if (payload.html) clipboardData.setData('text/html', payload.html);
    if (payload.image) {
      const sample = document.createElement('canvas');
      sample.width = sample.height = 8;
      sample.getContext('2d').fillRect(0, 0, 8, 8);
      const bytes = Uint8Array.from(atob(sample.toDataURL('image/png').split(',')[1]), letter => letter.charCodeAt(0));
      clipboardData.items.add(new File([bytes], 'recette.png', { type: 'image/png' }));
    }
    const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
    if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  }, { text, html, image });
}

test('external paste previews text, applies one selected native format, and undoes the entire lot', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Jules Collage'), registerByApi(reader, 'Camille Lecture')]);
    const id = await createBoardByApi(page, 'Collage des idées');
    await grantByApi(page, id, email, 'viewer');
    await Promise.all([page.goto(`/?board=${id}`), reader.goto(`/?board=${id}`)]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await page.bringToFront();
    const canvas = canvasOf(page);
    await canvas.focus();
    const baseline = await snapshot(reader, id);
    expect(await paste(canvas, sample, { html: '<a href="https://example.test/absent">Non projeté</a>' })).toBe(true);
    const menu = menuOf(page);
    await expect(menu).toBeVisible();
    await expect(menu).toContainText('Nouvelle idée');
    await expect(page.getByText('Non projeté', { exact: true })).toHaveCount(0);
    expect((await snapshot(reader, id)).revision).toBe(baseline.revision);
    await menu.getByRole('menuitem', { name: 'Coller en grille', exact: true }).press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(canvas).toBeFocused();
    expect((await snapshot(reader, id)).revision).toBe(baseline.revision);

    expect(await paste(canvas, sample)).toBe(true);
    await menu.getByRole('menuitem', { name: 'Un post-it par cellule', exact: true }).click();
    await expect.poll(async () => (await snapshot(reader, id)).objects.map(({ type, text }) => [type, text])).toEqual(
      [['sticky', 'Sujet'], ['sticky', 'Ordre'], ['sticky', 'Nouvelle idée'], ['sticky', '=1+2']],
    );
    expect((await snapshot(reader, id)).revision).toBe(baseline.revision + 4);
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(async () => (await snapshot(reader, id)).objects).toEqual([]);

    expect(await paste(canvas, sample)).toBe(true);
    await menu.getByRole('menuitem', { name: 'Coller en grille', exact: true }).click();
    await expect.poll(async () => (await snapshot(reader, id)).objects.map(object => object.type)).toEqual(['table']);
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    expect(parseTableText((await snapshot(reader, id)).objects[0].text)).toEqual([['Sujet', 'Ordre'], ['Nouvelle idée', '=1+2']]);
    expect(await paste(canvasOf(reader), sample)).toBe(false);
    expect(await paste(canvasOf(reader), 'Interdit', { html: excelHtml })).toBe(false);
    await expect(menuOf(reader)).toHaveCount(0);

    expect(await paste(canvas, sample, { image: true })).toBe(true);
    await expect.poll(async () => (await snapshot(reader, id)).objects.map(object => object.type)).toEqual(['table', 'image']);
    expect(await paste(canvas, 'Texte d’une ligne')).toBe(true);
    await expect.poll(async () => (await snapshot(reader, id)).objects.map(object => object.type)).toEqual(['table', 'image', 'text']);

    await canvas.press('ControlOrMeta+f');
    const search = page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
    await expect(search).toBeFocused();
    expect(await paste(search, sample)).toBe(false);
    expect(await paste(search, 'Recherche', { html: excelHtml })).toBe(false);
    await expect(menu).toHaveCount(0);
  } finally { await context.close(); }
});

test('contextual external paste stays within a small viewport and disappears when edit access is removed', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 680 } });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Jules propriétaire'), registerByApi(editor, 'Camille édition')]);
    const id = await createBoardByApi(page, 'Collage contextuel');
    await grantByApi(page, id, email, 'editor');
    await editor.goto(`/?board=${id}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await editor.bringToFront();
    const canvas = canvasOf(editor);

    await editor.evaluate(text => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => text } });
    }, sample);
    await canvas.click({ button: 'right', position: { x: 330, y: 440 } });
    await editor.getByRole('menu', { name: 'Actions du tableau', exact: true })
      .getByRole('menuitem', { name: 'Coller ici', exact: true }).click();
    const chooser = menuOf(editor);
    await expect(chooser).toBeVisible();
    const bounds = await chooser.boundingBox();
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(680);
    await expect(chooser.getByRole('menuitem', { name: 'Coller en grille', exact: true })).toBeFocused();

    await grantByApi(page, id, email, 'viewer');
    await expect(chooser).toHaveCount(0);
    await expect(editor.getByText('Lecture seule', { exact: true }).first()).toBeVisible();
    expect(await paste(canvas, sample)).toBe(false);
    expect((await snapshot(page, id)).objects).toEqual([]);
  } finally { await context.close(); }
});

test('one Excel cell pastes as a sticky with the literal plain text and undoes in one step', async ({ page }) => {
  await registerByApi(page, 'Jules Cellule');
  const requested = [];
  page.on('request', request => { if (request.url().endsWith('/absent-excel.png')) requested.push(request.url()); });
  const { id, canvas } = await openEmptyBoard(page, 'Cellule isolée');
  await canvas.focus();
  expect(await paste(canvas, '  =1+2  \r\n', { html: excelHtml })).toBe(true);
  await expect.poll(async () => (await snapshot(page, id)).objects.map(({ type, text }) => [type, text]))
    .toEqual([['sticky', '  =1+2  ']]);
  const [note] = (await snapshot(page, id)).objects;
  expect(note.x + note.w / 2).toBeCloseTo(0);
  expect(note.y + note.h / 2).toBeCloseTo(0);
  await expect(menuOf(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(async () => (await snapshot(page, id)).objects).toEqual([]);

  expect(await paste(canvas, 'Avec aperçu', { html: excelHtml, image: true })).toBe(true);
  await expect.poll(async () => (await snapshot(page, id)).objects.map(({ type, text }) => [type, text]))
    .toEqual([['sticky', 'Avec aperçu']]);
  const range = excelHtml.replace('</td>', '</td><td>Autre</td>');
  expect(await paste(canvas, 'A\tB', { html: range, image: true })).toBe(true);
  await expect(menuOf(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menuOf(page)).toHaveCount(0);
  expect(await paste(canvas, 'Une ligne', { html: '<table><tr><td>Simple</td></tr></table>' })).toBe(true);
  await expect.poll(async () => (await snapshot(page, id)).objects.map(object => object.type)).toEqual(['sticky', 'text']);
  expect(await paste(canvas, 'x'.repeat(8193), { html: excelHtml })).toBe(true);
  await expect(page.getByText('Le texte dépasse les 8 192 caractères disponibles par objet.', { exact: true })).toBeVisible();
  expect((await snapshot(page, id)).objects).toHaveLength(2);
  expect(requested).toEqual([]);
});

test('Paste here reads spreadsheet metadata from the plain text item and keeps the contextual point', async ({ page }) => {
  await registerByApi(page, 'Jules Tableur');
  const { id, canvas } = await openEmptyBoard(page, 'Cellule au pointeur');
  const box = await canvas.boundingBox();
  const here = async (x, y) => {
    await canvas.click({ button: 'right', position: { x: Math.round(box.width / 2 + x), y: Math.round(box.height / 2 + y) } });
    await page.getByRole('menu', { name: 'Actions du tableau', exact: true })
      .getByRole('menuitem', { name: 'Coller ici', exact: true }).click();
  };
  await page.evaluate(html => {
    let count = 0;
    const read = async () => [{
      types: ['text/plain', 'text/html'],
      getType: async type => {
        if (type === 'text/plain') return new Blob(['Idée'], { type });
        if (count++) throw new Error('Format indisponible');
        return new Blob([html], { type });
      },
    }];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read } });
  }, excelHtml);

  await here(168, -100);
  await expect.poll(async () => (await snapshot(page, id)).objects.map(object => object.type)).toEqual(['sticky']);
  const [sticky] = (await snapshot(page, id)).objects;
  expect(sticky.text).toBe('Idée');
  expect(Math.abs(sticky.x + sticky.w / 2 - 168)).toBeLessThanOrEqual(1);
  expect(Math.abs(sticky.y + sticky.h / 2 + 100)).toBeLessThanOrEqual(1);
  await here(-180, 90);
  await expect.poll(async () => (await snapshot(page, id)).objects.map(object => object.type)).toEqual(['sticky', 'text']);
});

test('native Chromium clipboard prioritizes an Excel cell over its PNG for Ctrl+V and Paste here', async ({ page, context, browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'Cette recette accorde les permissions natives de Chromium.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin });
  await registerByApi(page, 'Jules Presse-papiers');
  const id = await createBoardByApi(page, 'Cellule Excel avec aperçu');
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = canvasOf(page);
  await page.evaluate(async () => {
    const html = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><!--StartFragment-->'
      + '<table><tr><td x:num="32">32</td></tr></table><!--EndFragment--></body></html>';
    const png = await new Promise(resolve => document.createElement('canvas').toBlob(resolve, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob(['32\r\n'], { type: 'text/plain' }),
      'text/html': new Blob([html], { type: 'text/html' }),
      'image/png': png,
    })]);
  });
  const contents = async () => (await snapshot(page, id)).objects.map(({ type, text }) => [type, text]);
  await canvas.press('ControlOrMeta+v');
  await expect.poll(contents).toEqual([['sticky', '32']]);
  await canvas.click({ button: 'right', position: { x: 310, y: 190 } });
  await page.getByRole('menu', { name: 'Actions du tableau', exact: true })
    .getByRole('menuitem', { name: 'Coller ici', exact: true }).click();
  await expect.poll(contents).toEqual([['sticky', '32'], ['sticky', '32']]);
});
