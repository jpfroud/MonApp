import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const check = (where, name) => where.getByRole('checkbox', { name, exact: true });
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAScARwcAAAAASUVORK5CYII=';

async function open(page, id) {
  page.setDefaultTimeout(7_500);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

test('an active atelier withdraws the pen, palette entries and image paste without blocking post-its', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noa Atelier'), registerByApi(editor, 'Camille Édition')]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Outils de l’atelier', objects: [
      { id: randomUUID(), type: 'sticky', text: 'Post-it de départ', x: -110, y: -70, w: 200, h: 140 },
    ] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'editor');
    await Promise.all([open(page, board.id), open(editor, board.id)]);
    const scene = async () => (await page.request.get(path)).json();
    const before = await scene();

    await button(page, 'Atelier').click();
    const policy = page.getByText('Outils des participants', { exact: true });
    await policy.click();
    const form = page.getByRole('group', { name: 'Outils proposés aux membres', exact: true });
    await check(form, 'Ajouter ou remplacer des images').uncheck();
    await check(form, 'Dessiner au crayon ou au surligneur').uncheck();
    const settings = form.getByRole('button', { name: 'Enregistrer les outils', exact: true });
    const saved = page.waitForResponse(item => new URL(item.url()).pathname === `${path}/workshop/tools` && item.request().method() === 'PATCH');
    await settings.click();
    expect((await (await saved).json()).workshopTools).toEqual({ version: 1, active: false, images: false, drawing: false, shapes: true });
    await expect(button(editor, 'Crayon (P)')).toBeVisible();

    const canvas = editor.getByTestId('board-canvas');
    await canvas.focus();
    await editor.keyboard.press('p');
    await expect(button(editor, 'Crayon (P)')).toHaveAttribute('aria-pressed', 'true');
    const bounds = await canvas.boundingBox();
    const start = { x: bounds.x + bounds.width * .72, y: bounds.y + bounds.height * .45 };
    await editor.mouse.move(start.x, start.y);
    await editor.mouse.down();
    await editor.mouse.move(start.x + 15, start.y + 23, { steps: 3 });
    const activate = await page.request.patch(`${path}/workshop/tools`, { headers: { 'X-MonApp-Account': user.id },
      data: { draftScope: before.draftScope, expectedVersion: 1, active: true, images: false, drawing: false } });
    expect(activate.status()).toBe(200);
    await expect(button(editor, 'Crayon (P)')).toHaveCount(0);
    await expect(button(editor, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
    await editor.mouse.up();
    await canvas.focus();
    await editor.keyboard.press('p');
    await expect(button(editor, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
    await expect(button(editor, 'Gomme (E)')).toBeVisible();
    await button(editor, 'Palette de commandes (Ctrl+K)').click();
    const palette = editor.getByRole('dialog', { name: 'Palette de commandes', exact: true });
    await expect(button(palette, 'Gomme')).toBeVisible();
    await expect(button(palette, 'Crayon')).toHaveCount(0);
    await expect(button(palette, 'Surligneur')).toHaveCount(0);
    await expect(button(palette, 'Importer une image')).toHaveCount(0);
    await editor.keyboard.press('Escape');
    await canvas.focus();
    await canvas.evaluate((surface, base64) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(base64), char => char.charCodeAt(0))], 'recette.png', { type: 'image/png' }));
      surface.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, pixel);
    await expect(editor.getByText('L’animateur a retiré cet outil pendant l’atelier.', { exact: true })).toBeVisible();
    expect((await scene()).revision).toBe(before.revision);
    await button(editor, 'Note (N)').click();
    await canvas.click({ position: { x: bounds.width * .72, y: bounds.height * .56 } });
    await editor.getByTestId('canvas-text-editor').fill('Post-it du participant');
    await editor.getByTestId('canvas-text-editor').press('Control+Enter');
    await expect.poll(async () => (await scene()).objects.filter(item => item.type === 'sticky').length).toBe(2);

    await expect(check(form, 'Appliquer les limites de l’atelier')).toBeChecked();
    await check(form, 'Appliquer les limites de l’atelier').uncheck();
    await settings.click();
    await expect(button(editor, 'Crayon (P)')).toBeVisible();
    await expect(check(form, 'Dessiner au crayon ou au surligneur')).not.toBeChecked();
    await canvas.focus();
    await editor.keyboard.press('p');
    await editor.mouse.move(start.x, start.y);
    await editor.mouse.down();
    await editor.mouse.move(start.x + 18, start.y + 29, { steps: 4 });
    await editor.mouse.move(start.x + 35, start.y + 5, { steps: 4 });
    await editor.mouse.up();
    await expect.poll(async () => (await scene()).objects.filter(item => item.type === 'pen').length).toBe(1);
  } finally { await context.close(); }
});

test('withdrawing shape tools cancels a held gesture and keeps existing content editable', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noa Atelier formes'), registerByApi(editor, 'Jo Formes')]);
    const shape = { id: randomUUID(), type: 'rect', text: 'Repère', x: -110, y: -70, w: 200, h: 140 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Outils de formes', objects: [shape] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'editor');
    await Promise.all([open(page, board.id), open(editor, board.id)]);
    const scene = async () => (await page.request.get(path)).json();
    const before = await scene();
    const canvas = editor.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    await button(editor, 'Rectangle (R)').click();
    await editor.mouse.move(bounds.x + bounds.width * .72, bounds.y + bounds.height * .25);
    await editor.mouse.down();
    await editor.mouse.move(bounds.x + bounds.width * .80, bounds.y + bounds.height * .41, { steps: 4 });

    await button(page, 'Atelier').click();
    await page.getByText('Outils des participants', { exact: true }).click();
    const form = page.getByRole('group', { name: 'Outils proposés aux membres', exact: true });
    const shapes = check(form, 'Ajouter des formes, des lignes ou des connecteurs');
    await expect(shapes).toBeChecked();
    await shapes.uncheck();
    await check(form, 'Appliquer les limites de l’atelier').check();
    await button(form, 'Enregistrer les outils').click();
    await expect(button(editor, 'Rectangle (R)')).toHaveCount(0);
    await expect(button(editor, 'Ellipse (O)')).toHaveCount(0);
    await expect(button(editor, 'Connecteur (L)')).toHaveCount(0);
    await expect(button(page, 'Rectangle (R)')).toBeVisible();
    await editor.mouse.up();
    expect((await scene()).revision).toBe(before.revision);

    await canvas.focus();
    await editor.keyboard.press('r');
    await editor.keyboard.press('l');
    await expect(button(editor, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
    await button(editor, 'Palette de commandes (Ctrl+K)').click();
    const palette = editor.getByRole('dialog', { name: 'Palette de commandes', exact: true });
    for (const name of ['Rectangle', 'Ellipse', 'Connecteur', 'Ligne', 'Flèche', 'Composants de maquette', 'Créer une carte mentale']) {
      await expect(button(palette, name)).toHaveCount(0);
    }
    await expect(button(palette, 'Déplacer la vue')).toBeVisible();
    await editor.keyboard.press('Escape');
    await button(editor, 'Déplacer la vue (H)').click();
    await expect(button(editor, 'Déplacer la vue (H)')).toHaveAttribute('aria-pressed', 'true');
    await button(editor, 'Sélection (V)').click();
    await canvas.dblclick({ position: { x: bounds.width / 2 + shape.x + shape.w / 2, y: bounds.height / 2 + shape.y + shape.h / 2 } });
    const field = editor.getByTestId('canvas-text-editor');
    await field.fill('Repère modifié');
    await field.press('Control+Enter');
    await expect.poll(async () => (await scene()).objects.find(item => item.id === shape.id)?.text).toBe('Repère modifié');
    await canvas.focus();
    await editor.keyboard.press('Delete');
    await expect.poll(async () => (await scene()).objects.length).toBe(0);
    await shapes.check();
    await button(form, 'Enregistrer les outils').click();
    await expect(button(editor, 'Rectangle (R)')).toBeVisible();
  } finally { await context.close(); }
});
