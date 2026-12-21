import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerWithLegacyCanvasLayout as register, registerByApiWithLegacyCanvasLayout as registerByApi, share, showObjectProperties } from './support.mjs';

test('a board object stores a deliberate external link and its reader follows it in a separate tab', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const email = await register(reader, 'Joël Maillard');
    await register(page, 'Aïcha Bernard');
    const object = { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 190, h: 140, text: 'Référence de chantier' };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Revue des références', objects: [object] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const path = `/api/boards/${board.id}`;
    const boardUrl = `/?board=${board.id}`;
    await page.goto(boardUrl);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, email, 'viewer');
    await page.locator('.outline-list').getByRole('button', { name: /^Référence de chantier/ }).click();
    const actionSection = 'Étiquettes, liens et actions';
    const ownerProperties = await showObjectProperties(page, actionSection);
    const box = ownerProperties.getByRole('region', { name: 'Lien associé', exact: true });
    const input = box.getByRole('textbox', { name: 'Lien associé' });
    const save = box.getByRole('button', { name: 'Enregistrer le lien' });
    await input.fill('file:///documents/fiche.pdf');
    await save.click();
    await expect(box.getByRole('alert')).toContainText('HTTP ou HTTPS');

    const destination = 'https://figure.example.test/ouvrage?ref=monapp';
    let opens = 0;
    await context.route('https://figure.example.test/**', async route => {
      opens++;
      expect((await route.request().allHeaders()).referer).toBeUndefined();
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<title>Fiche de recette</title>' });
    });
    await input.fill(destination);
    await save.click();
    const persisted = async () => {
      const response = await page.request.get(path, { maxRetries: 1 });
      expect(response.status()).toBe(200);
      return (await response.json()).objects[0].linkUrl;
    };
    await expect.poll(persisted).toBe(destination);
    await reader.goto(`${boardUrl}#object=${object.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const readerProperties = await showObjectProperties(reader, actionSection);
    const link = readerProperties.getByRole('link', { name: /^Ouvrir le lien associé/ });
    await expect(link).toHaveAttribute('href', destination);
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(reader.getByRole('textbox', { name: 'Lien associé' })).toHaveCount(0);
    expect(opens).toBe(0);
    const popup = reader.waitForEvent('popup');
    await link.click();
    const opened = await popup;
    await expect(opened).toHaveTitle('Fiche de recette');
    expect(await opened.evaluate(() => Boolean(window.opener))).toBe(false);
    expect(opens).toBe(1);
    await opened.close();

    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(persisted).toBeNull();
    await expect(link).toHaveCount(0);
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await expect.poll(persisted).toBe(destination);
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(reader, actionSection);
    await expect(link).toHaveAttribute('href', destination);
    await box.getByRole('button', { name: 'Retirer le lien' }).click();
    await expect.poll(persisted).toBeNull();
    await expect(link).toHaveCount(0);
  } finally { await context.close(); }
});

test('a focused modifiable object opens its link editor by Control or Command plus Alt', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Membre des références'), registerByApi(reader, 'Lecture des références')]);
    const object = { id: randomUUID(), type: 'sticky', text: 'Référence', x: -180, y: 0, w: 160, h: 120 };
    const second = { ...object, id: randomUUID(), text: 'Autre référence', x: 30 };
    const locked = { ...object, id: randomUUID(), text: 'Référence verrouillée', x: 230, locked: true };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Liens au clavier', objects: [object, second, locked] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const canvas = page.getByTestId('board-canvas');
    const dialog = page.getByRole('dialog', { name: 'Lien du post-it', exact: true });
    const input = dialog.getByRole('textbox', { name: 'Lien associé', exact: true });
    const palette = page.getByRole('dialog', { name: 'Palette de commandes', exact: true });
    await canvas.press('Control+Alt+KeyK');
    await expect(dialog).toHaveCount(0);
    await expect(palette).toHaveCount(0);
    await canvas.press('Alt+Home');
    const ignored = await canvas.evaluate(surface => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ctrlKey: true, altKey: true, code: 'KeyK', key: 'k' });
      Object.defineProperty(event, 'getModifierState', { value: key => key === 'AltGraph' });
      return surface.dispatchEvent(event);
    });
    expect(ignored).toBe(true);
    await expect(dialog).toHaveCount(0);
    await expect(palette).toHaveCount(0);
    await canvas.press('Control+Alt+KeyK');
    await expect(input).toBeFocused();
    const destination = 'https://links.example.test/parcours';
    await input.fill(destination);
    await input.press('Meta+Alt+KeyK');
    await expect(input).toHaveValue(destination);
    await expect(palette).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Enregistrer le lien' }).click();
    const readBoard = actor => actor.request.get(`/api/boards/${board.id}`).then(response => response.json());
    await expect.poll(async () => (await readBoard(page)).objects.find(item => item.id === object.id)?.linkUrl).toBe(destination);
    await expect(canvas).toBeFocused();
    await canvas.press('Meta+Alt+KeyK');
    await expect(input).toHaveValue(destination);
    await input.press('Escape');
    await expect(dialog).toHaveCount(0);
    for (const modifier of ['Control', 'Meta']) {
      await canvas.press(`${modifier}+KeyK`);
      await expect(palette).toBeVisible();
      await page.keyboard.press('Escape');
    }
    await canvas.press('Control+KeyA');
    await canvas.press('Control+Alt+KeyK');
    await expect(dialog).toHaveCount(0);
    await expect(palette).toHaveCount(0);
    await canvas.press('Alt+End');
    await canvas.press('Control+Alt+KeyK');
    await expect(dialog).toHaveCount(0);
    await expect(palette).toHaveCount(0);

    await reader.goto(`/?board=${board.id}#object=${object.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.getByTestId('board-canvas').press('Meta+Alt+KeyK');
    await expect(reader.getByRole('dialog', { name: 'Lien du post-it', exact: true })).toHaveCount(0);
    await expect(reader.getByRole('dialog', { name: 'Palette de commandes', exact: true })).toHaveCount(0);
  } finally { await context.close(); }
});
