import { expect, test } from '@playwright/test';
import { createBoardByApi, openAtStartView, registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const panel = page => page.getByRole('group', { name: 'Tableaux et zones', exact: true });
const zoom = async page => Number((await page.locator('.zoom-percent').getAttribute('aria-label')).match(/\d+/u)[0]);
const title = page => page.getByTestId('canvas-text-editor');

async function open(page, name, wheel = 0) {
  await registerByApi(page, name);
  await openAtStartView(page, await createBoardByApi(page, 'Vue éloignée'));
  if (!wheel) return;
  await page.mouse.move(720, 400);
  await page.keyboard.down('Control');
  for (let index = 0; index < wheel; index++) await page.mouse.wheel(0, 240);
  await page.keyboard.up('Control');
}

for (const reducedMotion of ['no-preference', 'reduce']) test(`une zone posée de loin se rapproche à 40 % et s’ouvre à la saisie (mouvement ${reducedMotion})`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion });
  await open(page, 'Lise Lointain', 12);
  await expect.poll(() => zoom(page)).toBeLessThan(30);
  await button(page, 'Tableaux et zones').click();
  await button(panel(page), 'Zone libre').click();
  await expect.poll(() => zoom(page)).toBe(40);
  await expect(title(page)).toBeFocused();
  await expect(title(page)).toBeInViewport({ ratio: 1 });
  await page.keyboard.type('Priorités');
  await expect(title(page)).toHaveValue('Priorités');
});

for (const [name, tool, tile] of [
  ['un texte', 'Texte (T)', page => page.locator('.text-palette button.tool-tile').first()],
  ['un post-it', 'Post-it (N)', page => page.getByRole('group', { name: 'Créer un post-it', exact: true }).getByRole('button', { name: /^Post-it/u }).first()],
]) test(`${name} posé de loin se rapproche aussi`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'Lise Post-it', 12);
  await expect.poll(() => zoom(page)).toBeLessThan(30);
  await button(page, tool).click();
  await tile(page).click();
  await expect.poll(() => zoom(page)).toBe(40);
});

test('à une échelle déjà lisible, la vue ne bouge pas', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'Lise Proche');
  const before = await zoom(page);
  await button(page, 'Tableaux et zones').click();
  await button(panel(page), 'Tableau').click();
  await expect(page.getByTestId('table-cell-editor')).toBeFocused();
  expect(await zoom(page)).toBe(before);
});
