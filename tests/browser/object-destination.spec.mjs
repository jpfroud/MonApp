import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { register, share } from './support.mjs';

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
    const box = page.getByRole('region', { name: 'Lien associé', exact: true });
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
    const link = reader.getByRole('link', { name: /^Ouvrir le lien associé/ });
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
    await expect(link).toHaveAttribute('href', destination);
    await box.getByRole('button', { name: 'Retirer le lien' }).click();
    await expect.poll(persisted).toBeNull();
    await expect(link).toHaveCount(0);
  } finally { await context.close(); }
});
