import { expect, test } from '@playwright/test';
import { registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

test('a board moves to another workspace after a preview that says what it leaves', async ({ page }) => {
  await registerByApi(page, 'Nora Propriétaire');
  const rooms = [];
  for (const name of ['Atelier Nord', 'Atelier Sud']) {
    const { organization } = await (await page.request.post('/api/organizations', { data: { name } })).json();
    rooms.push((await (await page.request.post(`/api/organizations/${organization.id}/spaces`, { data: { name: `Salon ${name}` } })).json()).space);
  }
  const { board } = await (await page.request.post('/api/boards', { data: { name: 'Voyageur', spaceId: rooms[0].id } })).json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Accès et collaboration');
  await button(page, 'Déplacer vers un autre salon').click();
  const dialog = page.getByRole('dialog', { name: 'Déplacer vers un autre salon', exact: true });
  await dialog.getByRole('combobox', { name: 'Salon de destination', exact: true }).selectOption(rooms[1].id);
  await button(dialog, 'Examiner l’impact').click();
  await expect(dialog.getByText('Salon Atelier Sud, dans Atelier Sud', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/L’ancien espace n’y a plus accès/u)).toBeVisible();
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await shot(page, `deplacer-${width}`);
  }
  await button(dialog, 'Confirmer le déplacement').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Tableau déplacé.', { exact: true })).toBeVisible();
  expect((await (await page.request.get(`/api/boards/${board.id}?metadata=1`)).json()).board.spaceId).toBe(rooms[1].id);
});
