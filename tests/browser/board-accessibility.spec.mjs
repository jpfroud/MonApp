import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const reportButton = 'Vérifier l’accessibilité';
const dialogOf = page => page.getByRole('dialog', { name: 'Accessibilité du tableau', exact: true });
const resultsOf = dialog => dialog.getByRole('region', { name: 'Résultats de l’analyse', exact: true });
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5R2LQAAAAASUVORK5CYII=';

async function seedBoard(page, objects) {
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Revue d’accessibilité', objects } });
  expect(imported.status()).toBe(201);
  return (await imported.json()).board.id;
}

async function enterBoard(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

test('a reader can check supported findings, refresh a stale report and select an object without editing', async ({ page: owner, browser, baseURL }) => {
  test.setTimeout(70_000);
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(owner, 'Eli Responsable'), registerByApi(reader, 'Léa Lectrice')]);
    const note = { id: randomUUID(), type: 'sticky', x: 28, y: 42, w: 240, h: 120,
      fill: '#ffffff', textColor: '#eeeeee', text: 'Note en gris très clair', fontSize: 17 };
    const boardId = await seedBoard(owner, [
      note,
      { id: randomUUID(), type: 'frame', x: 600, y: 30, w: 270, h: 180 },
      { id: randomUUID(), type: 'image', x: 330, y: 30, w: 160, h: 110, url: pixel },
      { id: randomUUID(), type: 'image', x: 330, y: 250, w: 160, h: 110, url: pixel, imageAlt: '' },
      { id: randomUUID(), type: 'text', x: 610, y: 400, w: 210, h: 45, text: 'Texte sur le fond quadrillé' },
    ]);
    await grantByApi(owner, boardId, readerEmail, 'viewer');
    const boardPath = `/api/boards/${boardId}`;
    const before = await (await owner.request.get(boardPath)).json();
    await enterBoard(reader, boardId);
    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Affichage');
    await button(reader.getByRole('banner'), reportButton).click();

    const dialog = dialogOf(reader);
    const results = resultsOf(dialog);
    await expect(results).toHaveCount(0);
    await button(dialog, 'Analyser le tableau').press('Enter');
    await expect(results.getByText('3 points à vérifier', { exact: true })).toBeVisible();
    await expect(results.getByText('Image sans description', { exact: true })).toHaveCount(1);
    await expect(results.getByText('Cadre sans titre', { exact: true })).toHaveCount(1);
    await expect(results.getByText('Contrastes non mesurés', { exact: true }).locator('..').locator('dd')).toHaveText('1');
    const contrast = results.getByRole('listitem').filter({ hasText: 'Contraste du texte insuffisant' });
    await expect(contrast.getByText(/Rapport estimé \d,\d+:1 · seuil 4,5:1/u)).toBeVisible();
    const locate = contrast.getByRole('button', { name: /^Afficher .+ sur le canevas$/u });

    const appearance = await owner.request.patch(`${boardPath}/appearance`, { data: { background: 'night', draftScope: before.draftScope } });
    expect(appearance.status()).toBe(200);
    const stale = dialog.getByText('Le tableau a changé. Actualisez l’analyse pour vérifier les objets actuels.', { exact: true });
    await expect(stale).toBeVisible();
    await expect(locate).toBeDisabled();
    await button(dialog, 'Actualiser l’analyse').press('Enter');
    await expect(stale).toHaveCount(0);
    await expect(locate).toBeEnabled();
    await locate.press('Enter');
    await expect(dialog).toHaveCount(0);

    const properties = reader.getByRole('complementary', { name: 'Propriétés', exact: true });
    await expect(properties.getByRole('heading', { name: 'Propriétés', exact: true })).toBeFocused();
    const selected = properties.getByRole('textbox', { name: 'Texte', exact: true });
    await expect(selected).toHaveValue(note.text);
    await expect(selected).toHaveAttribute('readonly', '');
    const after = await (await owner.request.get(boardPath)).json();
    expect(after.revision).toBe(before.revision);
    expect(after.objects).toEqual(before.objects);
  } finally { await readerContext.close(); }
});

test('the Plan opens a keyboard-paginated report with at most 36 findings per page', async ({ page }) => {
  await registerByApi(page, 'Noa Vérification');
  const frames = Array.from({ length: 37 }, (_, index) => ({
    id: randomUUID(), type: 'frame', x: index % 7 * 340, y: Math.floor(index / 7) * 240, w: 320, h: 220,
  }));
  const boardId = await seedBoard(page, frames);
  await enterBoard(page, boardId);
  const plan = page.getByRole('complementary', { name: 'Plan du tableau', exact: true });
  if (!await plan.isVisible()) await button(page, 'Rechercher').click();
  const trigger = button(plan, reportButton);
  await trigger.press('Enter');
  const dialog = dialogOf(page);
  await button(dialog, 'Analyser le tableau').press('Enter');
  const results = resultsOf(dialog);
  const pager = results.getByRole('navigation', { name: 'Pages des résultats', exact: true });
  const previous = button(pager, 'Page précédente');
  const next = button(pager, 'Page suivante');
  await expect(results.getByRole('listitem')).toHaveCount(36);
  await expect(pager).toContainText('Page 1 sur 2');
  await expect(previous).toBeDisabled();
  await next.press('Enter');
  await expect(results.getByRole('listitem')).toHaveCount(1);
  await expect(pager).toContainText('Page 2 sur 2');
  await expect(next).toBeDisabled();
  await previous.press('Enter');
  await expect(results.getByRole('listitem')).toHaveCount(36);
  await button(dialog, 'Fermer').press('Enter');
  await expect(trigger).toBeFocused();
});
