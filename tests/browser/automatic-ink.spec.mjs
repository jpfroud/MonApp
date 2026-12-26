import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { acknowledgePrivateMode, armTool, chooseContextCommand, openFacilitation, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

/** Pixels proches de cette couleur dans cette partie de l’écran. */
const pixels = async (page, clip, color) => count(page, await page.screenshot({ clip }), color);

async function count(page, png, color) {
  const image = png.toString('base64');
  return page.evaluate(async ({ image, color }) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${image}`;
    await picture.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [picture.naturalWidth, picture.naturalHeight];
    const context = canvas.getContext('2d');
    context.drawImage(picture, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const goal = [1, 3, 5].map(offset => Number.parseInt(color.slice(offset, offset + 2), 16));
    let count = 0;
    for (let index = 0; index < data.length; index += 4) if (goal.every((value, channel) => Math.abs(data[index + channel] - value) < 28)) count++;
    return count;
  }, { image, color });
}

async function open(page, objects, background) {
  await registerByApi(page, 'Camille');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Encre', objects, ...(background && { background }) } })).json();
  await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  return { board, at, area: ({ x, y, w, h }) => { const [left, top] = at(x + 8, y + 8); return { x: left, y: top, width: w - 16, height: h - 16 }; } };
}

const words = 'MMMM MMMM MMMM MMMM';

test('l’encre suit le papier : posée, saisie, changée de couleur, choisie puis rendue automatique', async ({ page }) => {
  const dark = { id: randomUUID(), type: 'sticky', text: words, x: -240, y: -80, w: 160, h: 160, fill: '#33404b', fontSize: 24 };
  // Encre écrite en clair par une version précédente.
  const old = { ...dark, id: randomUUID(), x: -40, textColor: '#29263d' };
  const shape = { ...dark, id: randomUUID(), type: 'rect', x: 160 };
  const { at, area } = await open(page, [dark, old, shape]);
  for (const object of [dark, old, shape]) await expect.poll(() => pixels(page, area(object), '#ffffff'), object.type).toBeGreaterThan(150);
  await page.screenshot({ path: test.info().outputPath('encre-automatique.png') });

  // Saisie : le champ, ou l’aperçu peint, garde la même encre.
  await page.mouse.dblclick(...at(-160, 0));
  await expect(page.locator('.canevif-canvas__editor')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await expect.poll(() => pixels(page, area(dark), '#ffffff')).toBeLessThan(200);
  await page.keyboard.type('MMMM MMMM');
  await expect(page.locator('.canevif-canvas__editor')).toHaveValue('MMMM MMMM');
  await expect.poll(() => pixels(page, area(dark), '#ffffff')).toBeGreaterThan(400);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // Forme : le papier change, l’encre aussi ; une couleur choisie reste ; « Automatique » y revient.
  await page.mouse.click(...at(240, 0));
  const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const button = name => bar.getByRole('button', { name, exact: true });
  const paint = async (control, color) => {
    await button(control).click();
    await page.getByRole('group', { name: 'Palette', exact: true }).getByRole('button', { name: `Appliquer la couleur ${color}`, exact: true }).click();
  };
  await paint('Couleur de remplissage', 'Blanc');
  await expect.poll(() => pixels(page, area(shape), '#29263d')).toBeGreaterThan(150);
  await button('Couleur du texte').click();
  const automatic = page.getByRole('button', { name: 'Automatique', exact: true });
  await expect(automatic).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await paint('Couleur du texte', 'Rouge');
  await expect.poll(() => pixels(page, area(shape), '#29263d')).toBeLessThan(20);
  await button('Couleur du texte').click();
  await expect(automatic).toHaveAttribute('aria-pressed', 'false');
  await automatic.click();
  await expect.poll(() => pixels(page, area(shape), '#29263d')).toBeGreaterThan(150);
});

test('sur un tableau sombre, un papier translucide et une cellule colorée restent lisibles', async ({ page }) => {
  const veil = { id: randomUUID(), type: 'sticky', text: words, x: -240, y: -80, w: 160, h: 160, fill: '#ffffff33', fontSize: 24 };
  const table = { id: randomUUID(), type: 'table', text: 'MMMM\tMMMM', x: 0, y: -80, w: 320, h: 160, fill: '#33404b', fontSize: 28 };
  const { area, board } = await open(page, [veil, table]);
  const path = `/api/boards/${board.id}`;
  const { draftScope } = await (await page.request.get(path)).json();
  expect((await page.request.patch(`${path}/appearance`, { data: { background: 'night', draftScope } })).status()).toBe(200);
  await expect.poll(() => pixels(page, area(veil), '#ffffff')).toBeGreaterThan(150);
  await expect.poll(() => pixels(page, area(table), '#ffffff')).toBeGreaterThan(100);
  await page.screenshot({ path: test.info().outputPath('encre-sombre.png') });
});

test('sur une zone sombre, un texte exporté seul reste lisible, et un texte privé s’écrit en clair', async ({ page }) => {
  const zone = { id: randomUUID(), type: 'frame', text: 'Zone', x: -400, y: -250, w: 800, h: 500, fill: '#17242b' };
  const text = { id: randomUUID(), type: 'text', text: 'MMMM MMMM', x: -200, y: -40, w: 300, h: 60, fontSize: 40 };
  const { at, area } = await open(page, [zone, text]);
  await expect.poll(() => pixels(page, area(text), '#ffffff')).toBeGreaterThan(150);
  await page.mouse.click(...at(-150, -10), { button: 'right' });
  const download = page.waitForEvent('download');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Image PNG');
  const png = await readFile(await (await download).path());
  expect(await count(page, png, '#29263d')).toBeGreaterThan(150);

  await acknowledgePrivateMode(page.context());
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await openFacilitation(page, 'Mode privé');
  await page.getByRole('button', { name: 'Lancer le mode privé', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
  await armTool(page, 't');
  await page.mouse.click(...at(-200, 120));
  const field = page.getByRole('textbox', { name: 'Texte privé', exact: true });
  await expect(field).toBeFocused();
  await expect(field).toHaveCSS('color', 'rgb(255, 255, 255)');
});
