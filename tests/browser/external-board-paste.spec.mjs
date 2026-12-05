import { expect, test } from '@playwright/test';
import { parseTableText } from '../../server/table-text.mjs';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const sample = 'Sujet\tOrdre\nNouvelle idée\t=1+2';
const menuOf = page => page.getByRole('menu', { name: 'Collage externe', exact: true });
const canvasOf = page => page.getByTestId('board-canvas');

async function snapshot(page, boardId) {
  const response = await page.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  return response.json();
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
    await expect(menuOf(reader)).toHaveCount(0);

    expect(await paste(canvas, sample, { image: true })).toBe(true);
    await expect.poll(async () => (await snapshot(reader, id)).objects.map(object => object.type)).toEqual(['table', 'image']);
    expect(await paste(canvas, 'Texte d’une ligne')).toBe(true);
    await expect.poll(async () => (await snapshot(reader, id)).objects.map(object => object.type)).toEqual(['table', 'image', 'text']);

    await canvas.press('ControlOrMeta+f');
    const search = page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
    await expect(search).toBeFocused();
    expect(await paste(search, sample)).toBe(false);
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
