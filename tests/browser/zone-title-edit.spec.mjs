import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

// Celle du texte peint. Une autre police déplacerait le texte au début de la saisie, mais seulement sur un ordinateur où les deux diffèrent.
// Firefox rend ce nom sans guillemets.
const paintedFont = /^Inter, ("Segoe UI"|Segoe UI), sans-serif$/u;

for (const [size, zoom] of [[14, 1], [40, 1], [20, 0.5]]) test(`le titre d’une zone reste en place pendant sa saisie (${size} à ${zoom * 100} %)`, async ({ page }) => {
  const fontSize = size * zoom;
  await registerByApi(page, 'Camille');
  const area = { id: randomUUID(), type: 'frame', text: 'HHHH', x: -300, y: -100, w: 600, h: 300, fontSize: size, stroke: '#00000000', strokeWidth: 0, fill: '#ffffff' };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Titre', objects: [area] } })).json();
  await openAtStartView(page, board.id, { x: 0, y: 0, zoom });
  const box = await page.getByTestId('board-canvas').boundingBox();
  const origin = { x: box.x + box.width / 2 - 300 * zoom, y: box.y + box.height / 2 - 100 * zoom };
  // Étendue verticale de l’encre dans la bande du titre, à l’intérieur du champ.
  const ink = async () => {
    const shot = await page.screenshot({ clip: { x: origin.x + 12, y: origin.y - fontSize * 1.35 - 3, width: fontSize * 2, height: fontSize * 1.35 } });
    return page.evaluate(async data => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), char => char.charCodeAt(0))]));
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
      const rows = [];
      for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
        if (pixels[4 * (y * image.width + x)] < 170) { rows.push(y); break; }
      }
      return [rows[0], rows.at(-1)];
    }, shot.toString('base64'));
  };
  const painted = await ink();
  await page.mouse.dblclick(origin.x + 8 + fontSize, origin.y - fontSize * 0.7 - 4);
  await expect(page.locator('.canevif-canvas__editor')).toBeFocused();
  await expect(page.locator('.canevif-canvas__editor')).toHaveCSS('font-family', paintedFont);
  await page.keyboard.press('End');
  const edited = await ink();
  if (process.env.SHOW) console.log(JSON.stringify({ painted, edited }));
  for (const side of [0, 1]) expect(Math.abs(edited[side] - painted[side])).toBeLessThanOrEqual(1);
});

test('le libellé d’une ligne se saisit dans la police où il est peint', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const line = { id: randomUUID(), type: 'connector', x: -200, y: 0, w: 400, h: 0, text: 'Suite', fontSize: 24 };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Libellé', objects: [line] } })).json();
  await openAtStartView(page, board.id, { x: 0, y: 0, zoom: 1 });
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  const field = page.getByRole('textbox', { name: 'Libellé de la ligne', exact: true });
  await expect(field).toBeFocused();
  await expect(field).toHaveCSS('font-family', paintedFont);
});
