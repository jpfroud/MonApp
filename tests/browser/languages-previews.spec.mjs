import { expect, test } from '@playwright/test';
import { packPreview } from '../../server/board-preview-format.mjs';
import { english } from './languages-support.mjs';
import { createBoardByApi, registerByApi } from './support.mjs';

// WebKit ferait passer la lecture de la tuile par le travailleur de service, hors de portée de l’essai.
test.use({ serviceWorkers: 'block' });

test('the small picture of a board names a hidden step in the language of the reader', async ({ page }) => {
  // La tuile est une image : lire le dessin dont elle est faite.
  await page.addInitScript(() => {
    const NativeBlob = window.Blob;
    window.drawn = [];
    window.Blob = class extends NativeBlob { constructor(parts, options) { super(parts, options); if (/svg/u.test(options?.type ?? '')) window.drawn.push(parts.join('')); } };
  });
  await english(page);
  await registerByApi(page, 'Anne Preview');
  const board = await createBoardByApi(page, 'Hidden step');
  await page.route(`**/api/boards/${board}/preview`, route => route.fulfill({ json: packPreview([
    { id: '_step-0', type: 'frame', x: 0, y: 0, w: 600, h: 400, text: 'Étape masquée', fill: '#dde6eb', stroke: '#a9bac5' }]) }));
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => window.drawn.join(''))).toContain('Hidden step');
  expect(await page.evaluate(() => window.drawn.join(''))).not.toContain('Étape');
});
