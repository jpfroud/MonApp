import { expect, test } from '@playwright/test';
import { chooseContextCommand, expectBoardFocused, makeBoard, register, registerByApi, share } from './support.mjs';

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
      const dock = page.getByRole('toolbar', { name: 'Outils de tableau', exact: true });
      await expect(dock).toHaveAttribute('aria-orientation', width === 390 ? 'horizontal' : 'vertical');
      await expect(page.locator('#board-app .side-panel')).toHaveCount(0);
      const freshPreferences = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('canevif.canvas-dock-placement.') || key.startsWith('canevif.canvas-startup-panel.')));
      expect(freshPreferences).toEqual([]);

      const canvasPoint = async (x, y) => {
        const bounds = await canvas.boundingBox();
        return { x: Math.round(bounds.width * x), y: Math.round(bounds.height * y) };
      };
      await canvas.click({ position: await canvasPoint(.26, .34), button: 'right' });
      await chooseContextCommand(page.getByRole('menu', { name: 'Actions du tableau', exact: true }), 'Ajouter un post-it');
      const note = page.getByTestId('canvas-text-editor');
      await expect(note).toBeFocused();
      await page.keyboard.type('Décider ensemble');
      await note.press('Control+Enter');

      await page.getByRole('toolbar', { name: 'Outils de tableau', exact: true })
        .getByRole('button', { name: 'Plus d’outils', exact: true }).click();
      const moreTools = page.getByRole('group', { name: 'Plus d’outils', exact: true });
      await moreTools.getByRole('region', { name: 'Contenus', exact: true }).getByRole('button', { name: /^Carte/u }).click();
      await expect(moreTools).toHaveCount(0);
      if (width === 390) {
        await page.keyboard.press('ControlOrMeta+f');
        const search = page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
        await search.fill('Décider ensemble');
        await search.press('Enter');
        await expectBoardFocused(page);
        const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
        await toolbar.getByRole('button', { name: 'Couleur du post-it', exact: true }).click();
        await toolbar.getByRole('button', { name: 'Appliquer la couleur Lilas', exact: true }).click();
      } else {
        await canvas.press('Control+f');
        const search = page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
        await expect(search).toBeFocused();
        await search.fill('Décider ensemble');
        const plan = page.getByRole('complementary', { name: 'Rechercher', exact: true });
        await expect(plan.locator('.outline-list')).toContainText('Décider ensemble');
        await plan.getByRole('button', { name: 'Fermer le volet', exact: true }).press('Enter');
        await expectBoardFocused(page);
      }
      await share(page, readerEmail, 'viewer');

      await reader.goto(`/?board=${boardId}`);
      await expect(reader.locator('#connection-status')).toContainText('En direct');
      // L’accès se lit près du titre à toutes les largeurs, entier dans l’écran.
      const access = reader.getByRole('banner').getByText('Lecture seule', { exact: true });
      await expect(access).toBeVisible();
      await expect(access).toBeInViewport({ ratio: 1 });
      await expect(reader.getByRole('toolbar', { name: 'Outils de tableau', exact: true })).toHaveAttribute('aria-orientation', width === 390 ? 'horizontal' : 'vertical');
      await expect(reader.locator('#board-app .side-panel')).toHaveCount(0);
      const readerHeader = await reader.getByRole('banner').boundingBox();
      const readerShare = await reader.locator('#share-board').boundingBox();
      expect(readerHeader && readerShare).toBeTruthy();
      expect(readerShare.x + readerShare.width).toBeLessThanOrEqual(readerHeader.x + readerHeader.width);
      await reader.locator('#share-board').click();
      const permissions = reader.getByRole('dialog', { name: /^Partager « /u });
      await expect(permissions.getByText('Votre rôle Lecteur', { exact: true })).toBeVisible();
      await expect(permissions.getByRole('button', { name: 'Inviter', exact: true })).toHaveCount(0);
      const readerTools = reader.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).getByRole('button');
      await expect(readerTools).toHaveCount(2);
      await expect(readerTools.first()).toHaveAccessibleName('Sélection (V)');
      await expect(readerTools.last()).toHaveAccessibleName('Déplacer la vue (H)');
      await expect.poll(async () => {
        const response = await reader.request.get(`/api/boards/${boardId}`);
        expect(response.ok()).toBe(true);
        return (await response.json()).objects;
      }).toMatchObject([
        { type: 'sticky', text: 'Décider ensemble', ...(width === 390 && { fill: '#d8d2fc' }) },
        { type: 'card' },
      ]);
    } finally { await readerContext.close(); }
  });
}
