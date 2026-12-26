import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApiWithLegacyCanvasLayout as registerByApi } from './support.mjs';

test('une légende s’écrit depuis la barre ou le clic droit, se masque et se modifie', async ({ page }, info) => {
  await registerByApi(page, 'Camille');
  const url = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 60, height: 40 });
    const context = canvas.getContext('2d');
    context.fillStyle = '#2f7d6d';
    context.fillRect(0, 0, 60, 40);
    return canvas.toDataURL('image/png');
  });
  const object = { id: randomUUID(), type: 'image', x: -150, y: -100, w: 300, h: 200, url };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Légendes', objects: [object] } })).json();
  await openAtStartView(page, board.id);
  const scene = async () => (await page.request.get(`/api/boards/${board.id}`)).json();
  const read = async () => (await scene()).objects[0];
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = [box.x + box.width / 2, box.y + box.height / 2];
  // Bandeau clair en bas à gauche de l’image, vert sans légende.
  const corner = async () => {
    const shot = await page.screenshot({ clip: { x: at[0] - 146, y: at[1] + 92, width: 2, height: 2 } });
    return page.evaluate(async data => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, 1, 1).data[0] > 200 ? 'clair' : 'image';
    }, shot.toString('base64'));
  };

  await page.mouse.click(...at);
  await page.getByRole('button', { name: 'Ajouter une légende' }).click();
  await expect(page.getByRole('textbox', { name: 'Légende' })).toBeFocused();
  await page.keyboard.type('Façade nord');
  await page.getByRole('textbox', { name: 'Description' }).fill('Un mur vert');
  await page.keyboard.press('Enter');
  await expect.poll(read).toMatchObject({ text: 'Façade nord', imageAlt: 'Un mur vert' });
  await expect.poll(corner).toBe('clair');
  await page.screenshot({ path: info.outputPath('legende.png') });

  await page.getByRole('button', { name: 'Masquer la légende' }).click();
  await expect.poll(corner).toBe('image');
  expect((await read()).text).toBe('Façade nord');
  await page.getByRole('button', { name: 'Afficher la légende' }).click();
  await expect.poll(corner).toBe('clair');

  // Clic droit, puis un clic dehors enregistre ; Échap abandonne.
  await page.mouse.click(...at, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Ajouter du contenu' }).click();
  await page.getByRole('menuitem', { name: 'Modifier la légende' }).click();
  await page.getByRole('textbox', { name: 'Légende' }).fill('Façade sud');
  await page.mouse.click(at[0] + 300, at[1] + 200);
  await expect.poll(async () => (await read()).text).toBe('Façade sud');
  await page.mouse.click(...at);
  await page.getByRole('button', { name: 'Modifier la légende' }).click();
  await page.getByRole('textbox', { name: 'Légende' }).fill('Oubliée');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Légende' })).toHaveCount(0);
  // Une écriture suivante, une seule révision plus loin : la légende abandonnée n’est jamais partie.
  const { x } = await read();
  const { revision } = await scene();
  await page.getByTestId('board-canvas').press('ArrowRight');
  await expect.poll(async () => (await read()).x).toBeGreaterThan(x);
  expect((await scene()).revision).toBe(revision + 1);
  expect((await read()).text).toBe('Façade sud');
});
