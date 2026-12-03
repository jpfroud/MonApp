import { expect, test } from '@playwright/test';
import { makeBoard, register, registerByApi, share } from './support.mjs';

for (const width of [390, 1280]) {
  test(`a new user creates and shares a board from the normal interface at ${width}px`, async ({ page, browser, baseURL }) => {
    await page.setViewportSize({ width, height: 844 });
    const readerContext = await browser.newContext({ baseURL, viewport: { width, height: 844 } });
    try {
      const reader = await readerContext.newPage();
      const readerEmail = await registerByApi(reader, 'Camille Lecture');
      await register(page, 'Lou Première visite');
      await expect(page).toHaveTitle(/Canevif/);
      const boardId = await makeBoard(page, 'Préparer notre atelier');
      const canvas = page.getByTestId('board-canvas');

      const canvasPoint = async (x, y) => {
        const bounds = await canvas.boundingBox();
        return { x: Math.round(bounds.width * x), y: Math.round(bounds.height * y) };
      };
      await canvas.click({ position: await canvasPoint(.26, .34), button: 'right' });
      await page.getByRole('menuitem', { name: 'Ajouter une note', exact: true }).click();
      const note = page.getByTestId('canvas-text-editor');
      await expect(note).toBeFocused();
      await page.keyboard.type('Décider ensemble');
      await note.press('Control+Enter');

      await page.getByRole('toolbar', { name: 'Outils de tableau', exact: true })
        .getByRole('button', { name: 'Ajouter', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Carte', exact: true }).click();
      await canvas.click({ position: await canvasPoint(.44, .68) });
      await share(page, readerEmail, 'viewer');

      await reader.goto(`/?board=${boardId}`);
      await expect(reader.locator('#connection-status')).toContainText('En direct');
      await reader.locator('#share-board').click();
      const permissions = reader.getByRole('dialog', { name: 'Partager le tableau' });
      await expect(permissions.getByText('Votre rôle Lecteur', { exact: true })).toBeVisible();
      await expect(permissions.getByRole('button', { name: 'Donner accès', exact: true })).toHaveCount(0);
      await expect(reader.getByRole('toolbar', { name: 'Outils de tableau', exact: true })
        .getByRole('button', { name: 'Ajouter', exact: true })).toHaveCount(0);
      await expect.poll(async () => {
        const response = await reader.request.get(`/api/boards/${boardId}`);
        expect(response.ok()).toBe(true);
        return (await response.json()).objects;
      }).toMatchObject([
        { type: 'sticky', text: 'Décider ensemble' },
        { type: 'card' },
      ]);
    } finally { await readerContext.close(); }
  });
}
