import { expect, test } from '@playwright/test';
import { areaBoard, item } from './area-board-support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

for (const zoom of [0.6, 0.45, 0.31, 0.22]) test(`à ${Math.round(zoom * 100)} %, étiquettes et titres de zone restent écrits, comme le texte des post-it`, async ({ page }) => {
  await page.addInitScript(() => {
    const { clearRect, fillText } = CanvasRenderingContext2D.prototype;
    window.__written = new Set();
    CanvasRenderingContext2D.prototype.clearRect = function (...args) { clearRect.apply(this, args); if (this.canvas.dataset.testid === 'board-canvas') window.__written = new Set(); };
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) { fillText.call(this, text, ...args); window.__written.add(text); };
  });
  const area = item('frame', 'Priorités', -500, -400, 900, 700);
  await areaBoard(page, { objects: [area, item('sticky', 'Idée', -400, -250, 200, 200, { tags: ['Urgent'], frameParentId: area.id })] }, { x: 0, y: 0, zoom });
  await expect.poll(() => page.evaluate(() => ['Idée', 'Urgent', 'Priorités'].filter(text => window.__written.has(text)))).toEqual(['Idée', 'Urgent', 'Priorités']);
  await page.screenshot({ path: test.info().outputPath(`loin-${Math.round(zoom * 100)}.png`) });
});
