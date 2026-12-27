import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { isPlannerColumn, newPlanner } from '../../server/planner.mjs';
import { openFacilitation, registerByApi, showVersion, withoutGuides } from './support.mjs';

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
    objects: [zone, ...columns].map(({ gridArea, ...object }) => object), gridAreas: columns.map(({ id: objectId }) => ({ objectId, noteIds: [] })) } } });
  expect(laid.status()).toBe(201);
  expect((await page.request.put(`${path}/start-view`, { data: { x: 340, y: 280, zoom: .8 } })).status()).toBe(200);
  const count = async () => { const { objects } = await read(); return [objects.length, objects.filter(isPlannerColumn).length]; };
  const open = async () => {
    await page.goto(`/?board=${id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
  };
  return { path, zone, count, open };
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
