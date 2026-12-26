import { zlibSync } from 'fflate';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { drawingOffset } from '../../server/icons/color.mjs';
import { iconRows } from '../../server/icons/drawing.mjs';
import { iconPaths } from '../../server/icons/library.mjs';
import { iconDrawing } from '../../server/icons/png.mjs';
import { firstIcon, libraryIcon } from '../support/icons.mjs';
import { openAtStartView, openExport, registerByApi } from './support.mjs';

const ink = '#243e52';
const icon = (url, w, more) => ({ id: 'repere', type: 'image', imageAlt: 'Repère', x: -w / 2, y: -w / 2, w, h: w, url, fill: '#00000000', strokeWidth: 0, ...more });
const tracings = '**/api/icons?*';
// Sous WebKit, un service worker ferait les demandes à la place de la page, hors de portée des essais.
test.use({ serviceWorkers: 'block' });

async function open(page, objects, zoom = 1) {
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Repères', objects: [objects].flat() } });
  expect(imported.status()).toBe(201);
  await openAtStartView(page, (await imported.json()).board.id, { x: 0, y: 0, zoom });
}
test.beforeEach(async ({ page }) => { await registerByApi(page, 'Atelier des icônes'); });
/** Points de la ligne du milieu, tels qu’affichés : ceux à l’encre de l’icône, et ceux à mi-chemin du fond, qui font un bord flou. */
async function middle(page) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  return softness(page, await page.screenshot({ clip: { x: box.x + 70, y: Math.floor(box.y + box.height / 2), width: box.width - 80, height: 1 } }));
}
/** La même mesure sur la ligne du milieu d’une image. */
const softness = (page, bytes) => page.evaluate(async source => {
  const picture = new Image();
  picture.src = source;
  await picture.decode();
  const surface = document.createElement('canvas');
  surface.width = picture.naturalWidth;
  surface.height = 1;
  const context = surface.getContext('2d');
  context.drawImage(picture, 0, -Math.floor(picture.naturalHeight / 2));
  const { data } = context.getImageData(0, 0, surface.width, 1);
  let solid = 0, soft = 0;
  for (let at = 0; at < data.length; at += 4) {
    // Rouge : 0x24 pour l’encre, au moins 242 pour le fond ; ses points restent sous 0,3.
    const part = (242 - data[at]) / (242 - 0x24);
    if (part > .97) solid += 1;
    else if (part > .3) soft += 1;
  }
  return { solid, soft };
}, 'data:image/png;base64,' + bytes.toString('base64'));

for (const density of [1, 2]) test.describe(`densité ${density}`, () => {
  test.use({ deviceScaleFactor: density });

  test('une icône reste nette de 5 à 400 % et à 2 000 px', async ({ page }) => {
    // « square » montre deux traits verticaux au milieu : quatre bords, donc quatre points mêlés au plus, huit avec l’arrondi du navigateur.
    for (const [url, w, zoom] of [[libraryIcon('square', ink), 2_000, .5], [firstIcon('house', ink), 200, 4], [libraryIcon('square', ink), 400, 1], [libraryIcon('square', ink), 2_000, .05]]) {
      await open(page, icon(url, w), zoom);
      await expect.poll(async () => (await middle(page)).solid).toBeGreaterThan(zoom < .1 ? 4 : 20);
      await expect.poll(async () => (await middle(page)).soft, { message: `${w} unités à ${zoom * 100} %` }).toBeLessThanOrEqual(8);
    }
  });
});

test('sans les tracés, ou si l’image a été retouchée, le tableau montre l’image d’origine', async ({ page }) => {
  await page.route(tracings, route => route.fulfill({ status: 404, json: {} }));
  const refused = page.waitForResponse(tracings);
  await open(page, icon(libraryIcon('square', ink), 1_200));
  expect((await refused).status()).toBe(404);
  await expect.poll(async () => (await middle(page)).solid).toBeGreaterThan(100);
  expect((await middle(page)).soft).toBeGreaterThan(8);

  await page.unroute(tracings);
  const rows = iconRows(iconPaths.get('square'));
  rows[20 * 97 + 48] ^= 0xff;
  const retouched = libraryIcon('square', ink).slice(0, drawingOffset) + iconDrawing('square', zlibSync(rows));
  const given = page.waitForResponse(tracings);
  await open(page, icon(retouched, 1_200));
  expect((await given).status()).toBe(200);
  await expect.poll(async () => (await middle(page)).solid).toBeGreaterThan(100);
  await page.waitForTimeout(300);
  expect((await middle(page)).soft).toBeGreaterThan(8);
});

test('une icône reste nette pendant qu’on la déplace et vue en grand', async ({ page }) => {
  const asked = [];
  page.on('request', request => { if (request.url().includes('/api/icons')) asked.push(new URL(request.url()).searchParams.get('ids')); });
  await open(page, icon(libraryIcon('square', ink), 500));
  await expect.poll(async () => (await middle(page)).soft).toBeLessThanOrEqual(8);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 10, { steps: 4 });
  await expect.poll(async () => (await middle(page)).solid).toBeGreaterThan(20);
  expect((await middle(page)).soft).toBeLessThanOrEqual(12); // Le cadre de sélection passe aussi sur cette ligne.
  await page.mouse.up();
  await page.mouse.dblclick(x + 60, y + 10);
  await expect(page.getByRole('dialog', { name: 'Image en grand' }).locator('img')).toHaveAttribute('src', /^data:image\/svg\+xml,/u);
  expect(asked).toEqual(['square']);
});

test('les exports portent le tracé : SVG et PDF vectoriels, PNG net à sa taille', async ({ page }) => {
  const note = { id: 'note', type: 'sticky', x: 700, y: 0, w: 200, h: 200, text: 'Devant' };
  await open(page, [icon(libraryIcon('square', ink), 1_000), { ...icon(libraryIcon('star', '#d03a54'), 200), id: 'couverte', x: 700, y: 0 }, note]);
  const download = async command => {
    const dialog = await openExport(page, command);
    const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: command, exact: true }).click()]);
    return readFile(await file.path());
  };
  const svg = (await download('Exporter en SVG')).toString();
  expect(svg).toContain('<path d="' + iconPaths.get('square'));
  expect(svg).toContain('<path d="' + iconPaths.get('star'));
  expect(svg).not.toContain('<image');
  // L’icône sous le post-it reste dans l’image de la page : tracée, elle passerait devant lui.
  const pdf = (await download('Exporter en PDF')).toString('latin1');
  expect(pdf.match(/^S$/gmu)).toHaveLength(1);
  const png = await softness(page, await download('Exporter en PNG'));
  expect(png.solid).toBeGreaterThan(100);
  expect(png.soft).toBeLessThanOrEqual(8);
});

test('un PDF par zone écarte l’icône posée juste à côté', async ({ page }) => {
  const zone = { id: 'zone', type: 'frame', x: -300, y: -200, w: 400, h: 400, text: 'Zone' };
  await open(page, [zone, { ...icon(libraryIcon('square', ink), 100), id: 'dedans', x: -200 }, { ...icon(libraryIcon('star', ink), 100), id: 'dehors', x: 120 }]);
  const dialog = await openExport(page, 'Exporter les zones en PDF');
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Exporter les zones en PDF', exact: true }).click()]);
  expect((await readFile(await file.path())).toString('latin1').match(/^S$/gmu)).toHaveLength(1);
});

test('les tracés se lisent sans compte, un à un, et rien d’autre', async ({ playwright, baseURL }) => {
  const anonymous = await playwright.request.newContext({ baseURL });
  const given = await anonymous.get('/api/icons?ids=square');
  expect(await given.json()).toEqual({ paths: { square: iconPaths.get('square') } });
  expect(given.headers()['cache-control']).toContain('immutable');
  for (const path of ['/api/icons', '/api/icons?ids=', '/api/icons?ids=../../x']) expect((await anonymous.get(path)).status()).toBe(404);
  await anonymous.dispose();
});
