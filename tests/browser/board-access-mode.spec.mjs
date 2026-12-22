import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

test('sur téléphone, un lecteur et un commentateur voient leur accès près du titre sans rien recouvrir', async ({ page, browser, baseURL }, testInfo) => {
  await registerByApi(page, 'Propriétaire du tableau');
  const boardId = await createBoardByApi(page, 'Atelier de cadrage du trimestre');
  await page.goto('/?board=' + boardId);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.board-access-mode')).toHaveCount(0);
  for (const [role, label] of [['viewer', 'Lecture seule'], ['commenter', 'Commentaire']]) {
    const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
    try {
      const guest = await context.newPage();
      await grantByApi(page, boardId, await registerByApi(guest, 'Invité ' + role), role);
      await guest.goto('/?board=' + boardId);
      await expect(guest.locator('#connection-status')).toContainText('En direct');
      const banner = guest.getByRole('banner');
      const mode = banner.getByText(label, { exact: true });
      for (const width of [320, 360, 390, 768]) {
        await guest.setViewportSize({ width, height: 844 });
        await expect(mode).toBeVisible();
        const boxes = await banner.locator('.board-bar').evaluateAll(bars => bars.map(bar => {
          const { left, right, bottom } = bar.getBoundingClientRect();
          return { left, right, bottom, overflow: bar.scrollWidth - bar.clientWidth };
        }));
        const badge = await mode.boundingBox();
        const [identity, ...others] = boxes;
        expect(identity.overflow).toBeLessThanOrEqual(1);
        // La pastille tient dans la barre du titre, donc hors du tableau et des autres barres.
        expect(badge.x).toBeGreaterThanOrEqual(identity.left);
        expect(badge.x + badge.width).toBeLessThanOrEqual(identity.right);
        expect(badge.y + badge.height).toBeLessThanOrEqual(identity.bottom);
        const state = await banner.locator('#connection-status > span').boundingBox();
        expect(state.x + state.width).toBeLessThanOrEqual(identity.right - 4);
        for (const other of others) {
          expect(other.left).toBeGreaterThanOrEqual(identity.right);
          expect(other.right).toBeLessThanOrEqual(width);
        }
        expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        if (testInfo.project.name === 'chromium') await guest.screenshot({ path: testInfo.outputPath(`acces-${role}-${width}.png`) });
      }
    } finally { await context.close(); }
  }
});
