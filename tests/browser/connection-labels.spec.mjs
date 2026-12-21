import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { registerWithLegacyCanvasLayout as register, share, showBoardOptionsGroup } from './support.mjs';

async function exportedLabel(view, label) {
  await view.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  await showBoardOptionsGroup(view, 'Exporter');
  const [svg] = await Promise.all([
    view.waitForEvent('download'), view.getByRole('button', { name: 'Exporter en SVG', exact: true }).click(),
  ]);
  const xml = await readFile(await svg.path(), 'utf8');
  return view.evaluate(({ xml, label }) => {
    const document = new DOMParser().parseFromString(xml, 'image/svg+xml');
    const match = [...document.querySelectorAll('text')].find(node => node.textContent === label);
    if (!match) return null;
    const positioned = match.querySelector('tspan') ?? match;
    return { x: Number(positioned.getAttribute('x')), y: Number(positioned.getAttribute('y')) };
  }, { xml, label });
}

test('a connection label edits on the canvas, follows its linked ends and remains searchable', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const email = await register(reader, 'Julie Laurent');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await register(page, 'Amir Simon');
    const from = { id: randomUUID(), type: 'rect', x: 40, y: 40, w: 150, h: 90, text: 'Source de la demande' };
    const to = { ...from, id: randomUUID(), x: 520, text: 'Validation finale' };
    const line = { id: randomUUID(), type: 'connector', x: 115, y: 85, w: 480, h: 0, fromId: from.id, toId: to.id };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Circuit des demandes', objects: [from, to, line] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const path = `/api/boards/${board.id}`;
    const url = `/?board=${board.id}`;
    await page.goto(url);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, email, 'viewer');
    await reader.goto(url);
    await expect(reader.locator('#connection-status')).toContainText('En direct');

    await page.getByRole('button', { name: 'Ajuster au contenu (0)', exact: true }).click();
    const canvas = page.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();
    await canvas.dblclick({ position: { x: box.width / 2, y: box.height / 2 } });
    const inline = page.getByTestId('canvas-text-editor');
    await expect(inline).toBeFocused();
    const label = 'Contrôle requis';
    await inline.fill(label);
    await inline.press('Control+Enter');
    await expect(inline).toHaveCount(0);
    const state = async view => (await (await view.request.get(path)).json()).objects;
    await expect.poll(async () => (await state(reader)).find(object => object.id === line.id).text).toBe(label);
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(async () => (await state(reader)).find(object => object.id === line.id).text).toBe('');
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await expect.poll(async () => (await state(reader)).find(object => object.id === line.id).text).toBe(label);
    const find = async () => {
      await reader.keyboard.press('Control+f');
      const query = reader.getByRole('searchbox', { name: 'Rechercher un objet' });
      await query.fill('controle requis');
      await query.press('Enter');
    };
    await find();
    const properties = reader.getByRole('complementary', { name: 'Propriétés' });
    const text = properties.getByRole('textbox', { name: 'Texte', exact: true });
    await expect(text).toHaveValue(label);
    const before = await exportedLabel(reader, label);
    expect(before).not.toBeNull();

    await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
    await page.locator('.outline-list').getByRole('button', { name: /^Validation finale/ }).click();
    const position = page.getByRole('spinbutton', { name: 'Position horizontale' });
    await position.fill('760');
    await position.blur();
    await expect.poll(async () => (await state(reader)).find(object => object.id === to.id).x).toBe(760);
    await reader.getByRole('button', { name: 'Rechercher', exact: true }).click();
    await reader.getByRole('searchbox', { name: 'Rechercher un objet' }).fill('');
    await reader.locator('.outline-list').getByRole('button', { name: /^Validation finale/ }).click();
    await expect(reader.getByRole('spinbutton', { name: 'Position horizontale' })).toHaveValue('760');
    const after = await exportedLabel(reader, label);
    expect(after).not.toBeNull();
    expect(after.x - before.x).toBeCloseTo(120, 1);
    expect(after.y).toBeCloseTo(before.y, 1);

    await find();
    await expect(text).toHaveValue(label);
    await expect(text).not.toBeEditable();
    const found = await reader.request.post('/api/search', { data: { query: 'controle requis' } });
    expect(await found.json()).toMatchObject({ results: [{ kind: 'object', sourceId: line.id }] });
    await reader.goto(`${url}#object=${line.id}`);
    await expect(text).toHaveValue(label);
  } finally { await context.close(); }
});
