import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { isPlannerColumn, newPlanner } from '../../server/planner.mjs';
import { chooseBarCommand, chooseExport, grantByApi, openExport, openFacilitation, presentTogether, registerByApi, showBoardOptionsGroup, showVersion, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

/** Un tableau qui porte un planificateur, posé comme par la page. */
async function openPlanner(page) {
  await registerByApi(page, 'Anne Colonnes');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Suivi', objects: [] } });
  const { board: { id, ownerId } } = await imported.json();
  const path = `/api/boards/${id}`;
  const read = async () => (await page.request.get(path)).json();
  const { zone, columns } = newPlanner({ x: 0, y: 0 }, randomUUID);
  const laid = await page.request.post(`${path}/scene-placements`, { headers: { 'X-Canevif-Account': ownerId }, data: { id: randomUUID(), draftScope: (await read()).draftScope, action: 'place', scene: {
    objects: [zone, ...columns].map(({ gridArea, ...object }) => gridArea ? { ...object, fill: '#d62032' } : object), gridAreas: columns.map(({ id: objectId }) => ({ objectId, noteIds: [] })) } } });
  expect(laid.status()).toBe(201);
  expect((await page.request.put(`${path}/start-view`, { data: { x: 340, y: 280, zoom: .8 } })).status()).toBe(200);
  const count = async () => { const { objects } = await read(); return [objects.length, objects.filter(isPlannerColumn).length]; };
  const open = async () => {
    await page.goto(`/?board=${id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
  };
  return { id, ownerId, path, zone, columns, count, open };
}

test('un planificateur se récupère depuis une version, avec ses colonnes', async ({ page }) => {
  const { path, count, open } = await openPlanner(page);
  expect((await page.request.post(`${path}/versions`, { data: { name: 'Avant' } })).status()).toBe(201);
  await open();
  const canvas = page.getByTestId('board-canvas');
  await canvas.press('Control+a');
  await canvas.press('Delete');
  const choice = page.getByRole('dialog').getByRole('button', { name: 'Zone et son contenu' });
  await expect.poll(async () => (await count())[0] === 0 || await choice.isVisible()).toBe(true);
  if (await choice.isVisible()) await choice.click();
  await expect.poll(count).toEqual([0, 0]);
  const history = await showVersion(page, 'Avant');
  const frozen = history.getByRole('region', { name: 'Canevas de la version', exact: true });
  await expect(frozen).toHaveAttribute('aria-busy', 'false');
  await frozen.getByTestId('board-canvas').press('Control+a');
  await button(history, 'Récupérer').click();
  await button(page, 'Placer au centre').click();
  await expect.poll(count).toEqual([4, 3]);
  await page.keyboard.press('Control+z');
  await expect.poll(count).toEqual([0, 0]);
});

test('les copies d’un atelier reçoivent les colonnes du planificateur', async ({ page }) => {
  const { zone, count, open } = await openPlanner(page);
  await open();
  await page.getByTestId('board-canvas').press('Escape');
  await openFacilitation(page, 'Groupes d’atelier');
  const groups = page.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
  await groups.getByText('Créer des copies d’une zone', { exact: true }).click();
  await groups.getByRole('combobox', { name: 'Zone à copier', exact: true }).selectOption(zone.id);
  await groups.getByRole('spinbutton', { name: 'Nombre de copies', exact: true }).fill('2');
  await button(groups, 'Créer les copies').click();
  await expect.poll(count).toEqual([12, 9]);
});

/** Part de rouge, couleur des colonnes, dans une image montrée par la page. */
const redShare = image => image.evaluate(async node => {
  await node.decode();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [node.naturalWidth, node.naturalHeight];
  const context = canvas.getContext('2d');
  context.drawImage(node, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let red = 0;
  for (let index = 0; index < data.length; index += 4) if (data[index] > 160 && data[index] > data[index + 1] + 70) red += 1;
  return red / (data.length / 4);
});

test('l’export d’un planificateur choisi montre ses colonnes', async ({ page }) => {
  const { open } = await openPlanner(page);
  await open();
  // Le titre de la zone, seul : ses colonnes ne sont pas choisies.
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2 + (80 - 340) * .8, box.y + box.height / 2 + (35 - 280) * .8);
  const dialog = await openExport(page, 'Exporter en SVG');
  await chooseExport(dialog, 'Exporter la sélection en SVG');
  const [file] = await Promise.all([page.waitForEvent('download'), button(dialog, 'Exporter la sélection en SVG').click()]);
  const svg = await readFile(await file.path(), 'utf8');
  expect(svg.match(/#d62032/gu)?.length).toBeGreaterThanOrEqual(3);
});

test('la couverture prise sur un planificateur montre ses colonnes', async ({ page }) => {
  const { zone, open } = await openPlanner(page);
  await open();
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Affichage');
  await button(page, 'Couverture du tableau').click();
  const dialog = page.getByRole('dialog', { name: 'Couverture du tableau', exact: true });
  await dialog.getByRole('combobox', { name: 'Zone du tableau', exact: true }).selectOption(zone.id);
  await button(dialog, 'Capturer l’aperçu').click();
  const image = dialog.getByRole('img', { name: 'Aperçu de la couverture', exact: true });
  await expect(image).toHaveAttribute('src', /^data:image\/jpeg;base64,/u);
  expect(await redShare(image)).toBeGreaterThan(.2);
});

test('en présentation, les commentaires de la zone comptent ceux de ses colonnes', async ({ page, browser, baseURL }) => {
  const { id, ownerId, path, columns, open } = await openPlanner(page);
  const noted = await page.request.post(`${path}/comments`, { headers: { 'X-Canevif-Account': ownerId }, data: { text: 'À trier ensemble', objectId: columns[0].id } });
  expect(noted.ok(), await noted.text()).toBe(true);
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const participant = await context.newPage();
    await withoutGuides(participant);
    const email = await registerByApi(participant, 'Camille Commentaires');
    await grantByApi(page, id, email, 'commenter');
    await open();
    await participant.goto(`/?board=${id}`);
    await expect(participant.locator('#connection-status')).toContainText('En direct');
    await presentTogether(page);
    await button(participant, 'Rejoindre la présentation').click();
    await chooseBarCommand(page, 'Commentaires des participants');
    await button(participant, 'Commentaires de la zone').click();
    await expect(participant.getByRole('region', { name: 'Commentaires de la zone', exact: true }).getByText('À trier ensemble', { exact: true })).toBeVisible();
  } finally { await context.close(); }
});
