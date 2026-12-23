import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, presentationOutlinePanel, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const object = (type, text, x, y = -300) => ({ id: randomUUID(), type, text, x, y, w: type === 'sticky' ? 140 : 300, h: type === 'sticky' ? 140 : 200 });
const names = plan => plan.getByRole('list', { name: 'Étapes du plan de présentation', exact: true }).locator('.presentation-row-label strong');

async function importBoard(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Composer le plan', objects } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

for (const [size, viewport] of [['grand écran', { width: 1440, height: 900 }], ['téléphone', { width: 390, height: 844 }]]) {
  test(`le volet vide ajoute les zones, une par une ou toutes, sur ${size}`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await registerByApi(page, 'Lou Animation');
    const zones = [object('frame', 'Ouverture', -500), object('frame', 'Débat', -100), object('frame', 'Débat', 300)];
    const id = await importBoard(page, zones);
    await openAtStartView(page, id);
    if (viewport.width < 840) {
      await page.getByRole('button', { name: /^Plus de commandes/u }).click();
      await page.getByRole('menuitem', { name: 'Plan de présentation', exact: true }).click();
    } else await button(page, 'Plan de présentation').click();
    const plan = presentationOutlinePanel(page);
    await expect(plan.getByText('Aucune étape dans le plan de présentation.', { exact: true })).toBeVisible();
    if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('volet-vide.png') });

    // Au clavier : le menu s’ouvre sur les zones absentes du plan, et rend le focus à son bouton.
    const add = button(plan, 'Ajouter une étape');
    await add.press('Enter');
    const menu = page.getByRole('menu', { name: 'Ajouter une étape', exact: true });
    await expect(menu.getByRole('menuitem')).toHaveText(['Toutes les zones (3)', 'Ouverture', 'Débat', 'Débat (2)']);
    await page.keyboard.press('Escape');
    await expect(add).toBeFocused();
    await add.click();
    await menu.getByRole('menuitem', { name: 'Débat', exact: true }).click();
    await expect(names(plan)).toHaveText(['Débat']);
    await add.click();
    await expect(menu.getByRole('menuitem')).toHaveText(['Toutes les zones (2)', 'Ouverture', 'Débat']);
    await menu.getByRole('menuitem', { name: 'Toutes les zones (2)', exact: true }).click();
    await expect(names(plan)).toHaveText(['Débat', 'Ouverture', 'Débat']);
    await expect(plan.getByText('2 étapes ajoutées au plan.', { exact: true })).toBeVisible();
    // Plus rien à proposer : le bouton dit quoi faire.
    await add.click();
    await expect(plan.getByText('Choisissez d’abord une zone ou un objet sur le tableau.', { exact: true })).toBeVisible();
    if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('volet-rempli.png') });
  });
}

test('le volet ajoute ce qui est sélectionné sur le tableau, et seulement à qui prépare le plan', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Lou Animation');
  const [idea, other] = [object('sticky', 'Une idée', -300, -80), object('sticky', 'Une autre', 0, -80)];
  const id = await importBoard(page, [idea, other]);
  await openAtStartView(page, id);
  await button(page, 'Plan de présentation').click();
  const plan = presentationOutlinePanel(page);
  await expect(button(plan, 'Ajouter une étape')).toBeVisible();
  const { width, height } = await page.getByTestId('board-canvas').boundingBox();
  const pick = item => page.getByTestId('board-canvas').click({ position: { x: width / 2 + item.x + 70, y: height / 2 + item.y + 100 } });
  await pick(idea);
  await button(plan, 'Ajouter la sélection').click();
  await expect(names(plan)).toHaveText(['Une idée']);
  // Déjà dans le plan : elle ne s’ajoute pas deux fois.
  await expect(button(plan, 'Ajouter une étape')).toBeVisible();
  await pick(other);
  await button(plan, 'Ajouter la sélection').click();
  await expect(names(plan)).toHaveText(['Une idée', 'Une autre']);

  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    await grantByApi(page, id, await registerByApi(editor, 'Ari Équipe'), 'editor');
    await editor.goto(`/?board=${id}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await button(editor, 'Plan de présentation').click();
    await expect(names(presentationOutlinePanel(editor))).toHaveText(['Une idée', 'Une autre']);
    await expect(editor.getByRole('button', { name: /^Ajouter (une étape|la sélection)$/u })).toHaveCount(0);
  } finally { await context.close(); }
});
