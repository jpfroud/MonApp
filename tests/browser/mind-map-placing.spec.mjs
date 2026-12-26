import { expect, test } from '@playwright/test';
import { createBoardByApi, openAtStartView, registerByApi } from './support.mjs';

const tool = page => page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).getByRole('button', { name: 'Carte mentale', exact: true });
const canvas = page => page.getByTestId('board-canvas');
const editor = page => page.getByTestId('canvas-text-editor');
const preview = page => page.getByTestId('placement-preview');

async function open(page) {
  await registerByApi(page, 'Anne Racine');
  const id = await createBoardByApi(page, 'Poser une carte mentale');
  await openAtStartView(page, id);
  const area = await canvas(page).boundingBox();
  return {
    objects: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects,
    at: (x, y) => [Math.round(area.x + area.width / 2) + x, Math.round(area.y + area.height / 2) + y],
  };
}

test('le nœud suit le pointeur, se pose où l’on clique et attend un texte', async ({ page }) => {
  const { objects, at } = await open(page);
  await tool(page).click();
  await expect(tool(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status').filter({ hasText: 'Carte mentale' })).toBeVisible();
  expect(await objects()).toEqual([]);
  await page.mouse.move(...at(-210, 130), { steps: 4 });
  await expect(preview(page)).toBeVisible();
  await page.mouse.click(...at(-210, 130));
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveAttribute('placeholder', 'Sujet');
  await expect(preview(page)).toHaveCount(0);
  await expect(tool(page)).not.toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await objects()).map(({ x, y, w, h, text }) => [Math.round(x + w / 2), Math.round(y + h / 2), text])).toEqual([[-210, 130, '']]);
  await page.keyboard.type('Projet');
  await page.keyboard.press('Tab');
  await expect(editor(page)).toHaveAttribute('placeholder', 'Idée');
  await expect(editor(page)).toHaveValue('');
  await page.keyboard.type('Étape');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await objects()).map(({ text }) => text)).toEqual(['Projet', 'Étape']);
  // Le texte d’attente ne s’enregistre jamais.
  await page.mouse.click(...at(300, -250));
  expect(await objects()).toHaveLength(2);
});

test('Échap, le même bouton ou un autre outil abandonnent la pose sans rien créer', async ({ page }) => {
  const { objects, at } = await open(page);
  for (const leave of [
    () => page.keyboard.press('Escape'),
    () => tool(page).click(),
    () => page.getByRole('button', { name: 'Texte (T)', exact: true }).click(),
  ]) {
    await tool(page).click();
    await page.mouse.move(...at(100, 100), { steps: 3 });
    await expect(preview(page)).toBeVisible();
    await leave();
    await expect(preview(page)).toHaveCount(0);
    await expect(tool(page)).not.toHaveAttribute('aria-pressed', 'true');
  }
  await page.keyboard.press('Escape');
  await page.mouse.click(...at(100, 100));
  expect(await objects()).toEqual([]);
});

test('Espace déplace la vue pendant que le nœud attend, sans rien poser', async ({ page }) => {
  const { objects, at } = await open(page);
  await tool(page).click();
  await page.mouse.move(...at(-100, 60), { steps: 3 });
  await expect(preview(page)).toBeVisible();
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(...at(20, 60), { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await expect(tool(page)).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(...at(0, 60));
  await expect(editor(page)).toBeFocused();
  // La vue a glissé de 120 px : le nœud est sous le pointeur, donc à −120 dans le tableau.
  await expect.poll(async () => (await objects()).map(({ x, w }) => Math.round(x + w / 2))).toEqual([-120]);
});

test('au clavier et au téléphone, le nœud se pose au milieu, déjà en saisie', async ({ page }) => {
  const { objects } = await open(page);
  await tool(page).press('Enter');
  await expect(editor(page)).toBeFocused();
  await expect.poll(async () => (await objects()).map(({ x, w }) => Math.round(x + w / 2))).toEqual([0]);
  await page.keyboard.type('Clavier');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Plus d’outils', exact: true }).click();
  await page.getByRole('button', { name: 'Carte mentale', exact: true }).click();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('Téléphone');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await objects()).map(({ text }) => text)).toEqual(['Clavier', 'Téléphone']);
});
