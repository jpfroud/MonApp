import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openExport, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const words = 'Un texte assez long pour dépasser largement du bas de cette petite note';
const item = (type, text, x, extra = {}) => ({ id: randomUUID(), type, text, x, y: -80, w: 160, h: 160, ...extra });

async function board(page, objects) {
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Lecture', objects } });
  expect(imported.status(), await imported.text()).toBe(201);
  const { board } = await imported.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const object = async text => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(entry => entry.text === text);
  // Le tableau s’ouvre centré sur son contenu, dans l’espace laissé par les barres.
  const left = Math.min(...objects.map(({ x }) => x)), right = Math.max(...objects.map(({ x, w }) => x + w));
  return { object, at: (x, y) => [750 + x - (left + right) / 2, 452 + y] };
}

/** Encre sombre d’une bande du canevas, de 0 à 1. */
const darkest = (page, x, y, w, h) => page.getByTestId('board-canvas').evaluate((canvas, { x, y, w, h }) => {
  const box = canvas.getBoundingClientRect();
  const ratio = canvas.width / box.width;
  const { data } = canvas.getContext('2d').getImageData((x - box.x) * ratio, (y - box.y) * ratio, w * ratio, h * ratio);
  let least = 255;
  for (let index = 0; index < data.length; index += 4) least = Math.min(least, data[index]);
  return least;
}, { x, y, w, h });

test('une taille va jusqu’à 256 ; un texte trop long s’estompe et « Taille automatique » le remet entier', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const { object, at } = await board(page, [item('sticky', words, -200, { fontSize: 24 }), item('text', 'Titre', 0)]);
  await expect.poll(() => darkest(page, ...at(-180, -60), 120, 20)).toBeLessThan(90);
  // Le bas de la dernière ligne visible se fond dans le papier.
  const bottom = -80 + 14.4 + 4 * 24 * 1.24;
  expect(await darkest(page, ...at(-180, bottom - 26), 120, 8)).toBeLessThan(110);
  expect(await darkest(page, ...at(-180, bottom - 7), 120, 5)).toBeGreaterThan(150);

  await page.mouse.click(...at(-120, 0));
  const size = page.getByRole('spinbutton', { name: 'Taille du texte de la note' });
  await size.fill('256');
  await size.press('Enter');
  await expect.poll(async () => (await object(words)).fontSize).toBe(256);
  await size.fill('257');
  await size.press('Enter');
  expect((await object(words)).fontSize).toBe(256);
  await page.screenshot({ path: test.info().outputPath('note-256.png') });

  await page.getByRole('button', { name: 'Taille automatique' }).click();
  await expect.poll(async () => (await object(words)).fontSize).toBeUndefined();
  await expect(page.getByRole('button', { name: 'Taille automatique' })).toHaveCount(0);

  // Un paragraphe à sa taille d’origine passe par un autre contrôle du serveur.
  await page.keyboard.press('Escape');
  await page.mouse.click(...at(30, -60));
  const paragraph = page.getByRole('spinbutton', { name: 'Taille du texte', exact: true });
  await paragraph.fill('200');
  await paragraph.press('Enter');
  await expect.poll(async () => (await object('Titre')).fontSize).toBe(200);
});

test('la barre d’un post-it zoome sur lui et montre son dernier éditeur, que le CSV reprend', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const { object, at } = await board(page, [item('sticky', 'Idée', -80)]);
  await page.mouse.click(...at(0, 0));
  await page.getByRole('spinbutton', { name: 'Taille du texte de la note' }).fill('30');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await object('Idée')).fontSize).toBe(30);

  await page.getByRole('button', { name: 'Afficher le dernier éditeur' }).click();
  await expect(page.getByRole('button', { name: 'Masquer le dernier éditeur' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Zoomer sur le post-it' }).click();
  // La note remplit la vue : son papier est loin du centre.
  await expect.poll(() => darkest(page, ...at(-200, -200), 2, 2)).toBeGreaterThan(200);
  await page.screenshot({ path: test.info().outputPath('zoom-editeur.png') });

  const dialog = await openExport(page, 'Exporter en CSV');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Exporter en CSV', exact: true }).click();
  const csv = await readFile(await (await download).path(), 'utf8');
  expect(csv).toContain('Dernier éditeur');
  expect(csv).toMatch(/Idée.*Camille/u);
});

test('l’opacité d’un fond se règle sans fermer la palette et reste quand la teinte change', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const { object, at } = await board(page, [item('rect', 'Forme', -80, { fill: '#2f66e8', stroke: '#1d2a35' })]);
  await page.mouse.click(...at(0, 0));
  await page.getByRole('button', { name: 'Couleur de remplissage' }).click();
  const slider = page.getByRole('slider', { name: 'Opacité' });
  await slider.focus();
  await page.keyboard.press('Home');
  await expect.poll(async () => (await object('Forme')).fill).toBe('#2f66e80d');
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await object('Forme')).fill).toBe('#2f66e81a');
  await expect(slider).toBeFocused();
  await page.screenshot({ path: test.info().outputPath('opacite.png') });
  await page.getByRole('group', { name: 'Palette' }).getByRole('button').nth(20).click();
  await expect.poll(async () => (await object('Forme')).fill).toMatch(/^#(?!2f66e8)[\da-f]{6}1a$/u);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await object('Forme')).fill).toBe('#2f66e81a');
  expect((await object('Forme')).stroke).toBe('#1d2a35');
});

test('X maintenu agrandit l’objet sur place', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const { at } = await board(page, [item('sticky', 'Au milieu', -80)]);
  await page.getByTestId('board-canvas').focus();
  await page.mouse.move(...at(50, 40));
  await page.keyboard.down('x');
  const preview = page.getByTestId('canvas-object-preview');
  await expect(preview).toBeVisible();
  const box = await preview.boundingBox();
  const [x, y] = at(0, 0);
  expect(box.width).toBeGreaterThan(160 * 1.4);
  expect(Math.abs(box.x + box.width / 2 - x)).toBeLessThan(6);
  expect(Math.abs(box.y + box.height / 2 - y)).toBeLessThan(6);
  await page.screenshot({ path: test.info().outputPath('x.png') });
  await page.keyboard.up('x');
  await expect(preview).toBeHidden();
});

test('des objets de teintes mêlées gardent chacun leur opacité', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const { object, at } = await board(page, [item('sticky', 'Un', -200, { fill: '#2f66e880' }), item('sticky', 'Deux', 0, { fill: '#2f9e5b' })]);
  await page.mouse.click(...at(-120, 0));
  await page.keyboard.down('Shift');
  await page.mouse.click(...at(80, 0));
  await page.keyboard.up('Shift');
  await page.getByRole('button', { name: 'Couleur des post-it' }).click();
  await page.getByRole('button', { name: 'Appliquer la couleur Violet', exact: true }).click();
  await expect.poll(async () => [(await object('Un')).fill, (await object('Deux')).fill]).toEqual(['#7b52d380', '#7b52d3']);
});
