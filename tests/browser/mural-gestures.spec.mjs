import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { button, card, pin, pins, workshop } from './comment-support.mjs';
import { createBoardByApi, openAtStartView, registerByApi, undoReady } from './support.mjs';

const pinMenu = page => page.getByRole('menu', { name: /^Fil de /u });

test('le clic droit sur une pastille lit, délit, copie, masque et résout sans ouvrir le fil', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
  const other = await context.newPage();
  try {
    const board = await workshop(page, [{ view: other, name: 'Jo Voisin', role: 'editor' }]);
    const first = await board.post(other, { text: 'À revoir ensemble', objectId: board.note.id });
    await board.open(page);
    // Ce qui était là avant la première ouverture ne demande rien.
    await expect(pin(page, first)).toHaveAccessibleName(/1 message, sur « Préparer/u);
    const reply = await board.post(other, { text: 'Des nouvelles ?', parentId: first.id });
    await expect(pin(page, first)).toHaveAccessibleName(/2 messages, non lu/u);
    await page.reload();
    await expect(pin(page, first)).toHaveAccessibleName(/non lu/u);
    await page.screenshot({ path: test.info().outputPath('non-lu.png') });

    await pin(page, first).click({ button: 'right' });
    await expect(card(page)).toHaveCount(0);
    await expect(pinMenu(page).getByRole('menuitem')).toContainText(['Résoudre le fil', 'Marquer comme lu', 'Copier le lien', 'Masquer les commentaires']);
    await page.screenshot({ path: test.info().outputPath('menu.png') });
    await pinMenu(page).getByRole('menuitem', { name: 'Marquer comme lu' }).click();
    await expect(pin(page, first)).not.toHaveAccessibleName(/non lu/u);
    await pin(page, first).click({ button: 'right' });
    await pinMenu(page).getByRole('menuitem', { name: 'Marquer comme non lu' }).click();
    await expect(pin(page, first)).toHaveAccessibleName(/non lu/u);
    // Le lire suffit.
    await pin(page, first).click();
    await expect(card(page)).toContainText(reply.text);
    await page.keyboard.press('Escape');
    await expect(pin(page, first)).not.toHaveAccessibleName(/non lu/u);

    const canvas = page.getByTestId('board-canvas');
    await canvas.focus();
    await canvas.press('Shift+C');
    await expect(pins(page)).toHaveCount(0);
    await expect(page.getByText('Commentaires masqués pour vous.')).toBeVisible();
    // La touche ne prend ni l’outil Commentaire ni le connecteur.
    await expect(page.getByRole('button', { name: 'Sélection (V)' })).toHaveAttribute('aria-pressed', 'true');
    await canvas.press('Shift+C');
    await expect(pins(page)).toHaveCount(1);
    await pin(page, first).click({ button: 'right' });
    await pinMenu(page).getByRole('menuitem', { name: 'Masquer les commentaires' }).click();
    await expect(pins(page)).toHaveCount(0);
    await canvas.press('Shift+C');

    await pin(page, first).click({ button: 'right' });
    await pinMenu(page).getByRole('menuitem', { name: 'Résoudre le fil' }).click();
    await expect.poll(async () => (await board.comments()).find(({ id }) => id === first.id).resolved).toBe(true);
    await expect(pins(page)).toHaveCount(0);
  } finally { await context.close(); }
});

test('« Cadrer le contenu » n’apparaît que loin de tout objet, et y ramène', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Lou Perdue');
  const note = { id: randomUUID(), type: 'sticky', text: 'Ici', x: -80, y: -80, w: 160, h: 160 };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Vue perdue', objects: [note] } })).json();
  await openAtStartView(page, board.id);
  const lost = page.getByRole('button', { name: 'Cadrer le contenu', exact: true });
  const all = page.getByRole('button', { name: 'Tout afficher (0)', exact: true });
  await expect(all).toBeVisible();
  await expect(lost).toHaveCount(0);
  await openAtStartView(page, board.id, { x: 9000, y: 9000, zoom: 1 });
  await expect(lost).toBeVisible();
  await expect(all).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('perdu.png') });
  await lost.click();
  await expect(all).toBeVisible();
  await expect(lost).toHaveCount(0);

  // Un tableau vide n’a rien à cadrer.
  await openAtStartView(page, await createBoardByApi(page, 'Vide'), { x: 9000, y: 9000, zoom: 1 });
  await expect(all).toBeVisible();
  await expect(lost).toHaveCount(0);
});

test('plusieurs post-it prennent un thème, montrent leur dernier éditeur et leur taille, chaque fois en un geste', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Lou Thèmes');
  const note = (x, fill) => ({ id: randomUUID(), type: 'sticky', text: 'Idée', x, y: -80, w: 160, h: 160, fill });
  const notes = [note(-300, '#fff1a5'), note(-100, '#bde9e1'), note(100, '#fff1a5')];
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Thèmes', objects: notes } })).json();
  const path = `/api/boards/${board.id}`;
  const read = async field => (await (await page.request.get(path)).json()).objects.map(object => object[field]);
  await openAtStartView(page, board.id);
  const canvas = page.getByTestId('board-canvas');
  await canvas.focus();
  await page.keyboard.press('ControlOrMeta+a');
  const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  await button(bar, 'Couleur des post-it').click();
  await expect(bar.getByRole('group', { name: 'Thèmes de couleurs' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('themes.png') });
  await button(bar, 'Thème Froid').click();
  await expect.poll(() => read('fill')).toEqual(['#9eddd7', '#93cfe0', '#9eddd7']);
  await button(bar, 'Thème Vif').click();
  await expect.poll(() => read('fill')).toEqual(['#f2b61f', '#ee7a2f', '#f2b61f']);
  await page.keyboard.press('Escape');
  await undoReady(page);
  await canvas.press('ControlOrMeta+z');
  await expect.poll(() => read('fill')).toEqual(['#9eddd7', '#93cfe0', '#9eddd7']);

  await button(bar, 'Afficher le dernier éditeur').click();
  await expect(button(bar, 'Masquer le dernier éditeur')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: test.info().outputPath('editeurs.png') });

  const box = await canvas.boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const size = page.getByTestId('shape-dimensions');
  await expect(size).toBeHidden();
  await page.mouse.move(...at(260, 80));
  await page.mouse.down();
  await page.mouse.move(...at(320, 100), { steps: 5 });
  await expect(size).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('taille.png') });
  const shown = (await size.textContent()).split(' × ').map(value => Number(value.replace(/\s/gu, '').replace(',', '.')));
  await page.mouse.up();
  await expect(size).toBeHidden();
  // La taille annoncée est celle du cadre, du premier post-it au dernier.
  await expect.poll(async () => {
    const [xs, ws, ys, hs] = await Promise.all(['x', 'w', 'y', 'h'].map(read));
    const span = (starts, sizes) => Math.max(...starts.map((start, index) => start + sizes[index])) - Math.min(...starts);
    return Math.max(Math.abs(span(xs, ws) - shown[0]), Math.abs(span(ys, hs) - shown[1]));
  }).toBeLessThan(1);
});

test('deux onglets gardent chacun ce que l’autre a lu', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
  const other = await context.newPage();
  try {
    const board = await workshop(page, [{ view: other, name: 'Jo Voisin', role: 'editor' }]);
    await board.open(page);
    const [first, second] = [await board.post(other, { text: 'Premier', position: { x: -60, y: 170 } }), await board.post(other, { text: 'Second', position: { x: 60, y: 170 } })];
    const tab = await page.context().newPage();
    await board.open(tab);
    for (const [view, thread] of [[page, first], [tab, second]]) {
      await expect(pin(view, thread)).toHaveAccessibleName(/non lu/u);
      await pin(view, thread).click({ button: 'right' });
      await pinMenu(view).getByRole('menuitem', { name: 'Marquer comme lu' }).click();
      await expect(pin(view, thread)).not.toHaveAccessibleName(/non lu/u);
    }
    await page.reload();
    for (const thread of [first, second]) await expect(pin(page, thread)).toHaveAccessibleName(/1 message(?!, non lu)/u);
  } finally { await context.close(); }
});

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('« Cadrer le contenu » laisse leur place aux personnes présentes', async ({ page, browser, baseURL }) => {
    const context = await browser.newContext({ baseURL });
    try {
      const other = await context.newPage();
      const board = await workshop(page, [{ view: other, name: 'Jo Voisin', role: 'editor' }]);
      await board.open(other);
      const id = new URL(other.url()).searchParams.get('board');
      await openAtStartView(page, id, { x: 9000, y: 9000, zoom: 1 });
      const lost = page.getByRole('button', { name: 'Cadrer le contenu', exact: true });
      await expect(lost).toBeVisible();
      await expect(page.locator('.presence-avatar')).toHaveCount(2);
      await page.screenshot({ path: test.info().outputPath('perdu-390.png') });
      const [presence, navigation] = await Promise.all(['.board-presence', '.board-navigation-area'].map(name => page.locator(name).boundingBox()));
      expect(navigation.x + navigation.width).toBeLessThanOrEqual(390);
      expect(presence.x + presence.width).toBeLessThanOrEqual(navigation.x);
      await lost.tap();
      await expect(lost).toHaveCount(0);
    } finally { await context.close(); }
  });
});
