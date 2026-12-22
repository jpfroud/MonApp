import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { shapeVertices } from '../../src/shape-geometry.ts';
import { createBoardByApi, grantByApi, openBoardSearch, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

test('diagram shapes are drawn and retargeted on the canvas, then exported as the same polygon', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Lina'), registerByApi(reader, 'Noé')]);
    const id = await createBoardByApi(page, 'Diagramme des flux');
    await grantByApi(page, id, readerEmail, 'viewer');
    await Promise.all([page, reader].map(async view => {
      await view.goto(`/?board=${id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));

    await page.getByRole('button', { name: 'Formes et connecteurs', exact: true }).click();
    const choices = page.getByRole('group', { name: 'Formes et connecteurs', exact: true });
    const shape = await choices.getByRole('button', { name: 'Parallélogramme', exact: true }).first().boundingBox();
    const canvas = page.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    await page.mouse.move(shape.x + shape.width / 2, shape.y + shape.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, { steps: 7 });
    await page.mouse.up();
    const snapshot = async () => (await page.request.get(`/api/boards/${id}`)).json();
    await expect.poll(async () => (await snapshot()).objects[0]?.shape).toBe('parallelogram');
    await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
    const original = (await snapshot()).objects[0];
    expect(original).toMatchObject({ w: 176, h: 104 });
    await openBoardSearch(reader);
    await expect(reader.getByRole('complementary', { name: 'Rechercher', exact: true })
      .getByRole('button', { name: /^Parallélogramme/u })).toBeVisible();

    const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
    if (!await properties.isVisible()) await showObjectProperties(page);
    await properties.locator('summary').filter({ hasText: 'Apparence et format du texte' }).press('Enter');
    await properties.getByRole('combobox', { name: 'Forme', exact: true }).selectOption('block-arrow');
    await expect.poll(async () => (await snapshot()).objects[0]).toMatchObject({ id: original.id, shape: 'block-arrow', x: original.x, y: original.y, w: original.w, h: original.h });
    await expect(reader.getByRole('complementary', { name: 'Rechercher', exact: true })
      .getByRole('button', { name: /^Flèche pleine/u })).toBeVisible();

    await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
    await showBoardOptionsGroup(page, 'Exporter');
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter en SVG', exact: true }).click(),
    ]);
    const svg = await readFile(await download.path(), 'utf8');
    const n = value => Number(value.toFixed(4));
    const points = shapeVertices['block-arrow'].map(([u, v]) => `${n(original.x + u * original.w)},${n(original.y + v * original.h)}`).join(' ');
    expect(svg).toContain(`<polygon points="${points}"`);
  } finally { await context.close(); }
});
