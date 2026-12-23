import { expect, test } from '@playwright/test';
import { areaBoard, gridOf, item, olderServer } from './area-board-support.mjs';
import { chooseContextCommand } from './support.mjs';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

const bold = basis => ({ version: 1, label: { basis, runs: [{ start: 0, end: basis.length, bold: true }] } });
const notes = ['Un', 'Deux', 'Trois', 'Quatre'];

/** Une zone libre « Sprint », avec un post-it et une grille « Idées » simplement posée dedans. */
function sprint({ x = -450, y = -300, w = 900, h = 620, size = 160, place = { x: 640, y: 420 } } = {}) {
  const zone = item('frame', 'Sprint', x, y, w, h);
  const grid = gridOf('Idées', x + 40, y + 60, 2 * size + 64, notes, { size });
  const free = item('sticky', 'Libre', x + place.x, y + place.y, size, size, { frameParentId: zone.id });
  const step = size + 24;
  const rows = [['Idées', x + 40, y + 60, null, notes], ['Sprint', x, y, null], ['Libre', x + place.x, y + place.y, 'Sprint'],
    ...notes.map((name, index) => [name, x + 60 + index % 2 * step, y + 80 + Math.floor(index / 2) * step, 'Idées'])];
  return { zone, grid, scene: { objects: [zone, free, ...grid.objects], gridAreas: [grid.area] }, rows,
    /** Le bord de la grille, que ne couvre aucun post-it. */
    border: { x: x + 48, y: y + 68 }, outside: { x: x + 20, y: y + h - 20 },
    without: (...names) => rows.filter(([name]) => !names.includes(name)),
    released: rows.filter(([name]) => name !== 'Idées').map(([name, left, top, parent]) => [name, left, top, parent === 'Idées' ? 'Sprint' : parent]) };
}

test.describe('sur un écran large', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const view = { x: 0, y: 0, zoom: 1 };

  test('une grille se supprime seule ou avec ses post-it, comme une zone libre', async ({ page }) => {
    const { scene, rows, border, released, without } = sprint();
    const board = await areaBoard(page, scene, view);
    const dialog = page.getByRole('dialog', { name: 'Supprimer la zone « Idées » ?' });
    const remove = async choice => {
      await board.select(border);
      await page.keyboard.press('Delete');
      await expect(dialog.locator('.dialog-actions').getByRole('button')).toHaveText(['Zone seule', 'Annuler', 'Zone et son contenu']);
      await dialog.getByRole('button', { name: choice, exact: true }).click();
      await expect(dialog).toBeHidden();
    };
    await remove('Annuler');
    await board.expectContents(rows);

    // Seule, elle laisse ses post-it en place, dans la zone qui l’entourait.
    await remove('Zone seule');
    await board.expectContents(released);
    await board.undo();
    await board.expectContents(rows);
    await board.redo();
    await board.expectContents(released);
    await board.undo();
    await board.expectContents(rows);

    await remove('Zone et son contenu');
    await board.expectContents(without('Idées', ...notes));
    await board.undo();
    await board.expectContents(rows);
    await board.redo();
    await board.expectContents(without('Idées', ...notes));
    await board.undo();
    await board.expectContents(rows);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await board.expectContents(rows);
    await expect(page.getByText(/Retirez les post-it/)).toHaveCount(0);
  });

  test('une zone libre part avec la grille posée dedans, ou la laisse sur le tableau', async ({ page }) => {
    const { scene, rows, outside, without } = sprint();
    const board = await areaBoard(page, scene, view);
    const dialog = page.getByRole('dialog', { name: 'Supprimer la zone « Sprint » ?' });
    const remove = async choice => {
      await board.select(outside);
      await page.keyboard.press('Delete');
      await dialog.getByRole('button', { name: choice, exact: true }).click();
      await expect(dialog).toBeHidden();
    };
    // Le titre et le bord haut de la grille : la zone, revenue après elle, ne doit pas les couvrir.
    const heading = { x: -410, y: -280, w: 384, h: 44 };
    const clear = async () => { await page.keyboard.press('Escape'); await page.mouse.move(...await board.point({ x: 0, y: 400 })); };
    await clear();
    const drawn = await board.pixels(heading);
    await remove('Zone et son contenu');
    await board.expectContents([]);
    await board.undo();
    await board.expectContents(rows);
    await clear();
    await expect.poll(() => board.pixels(heading)).toBe(drawn);
    await remove('Zone seule');
    await board.expectContents(without('Sprint').map(([name, x, y, parent, ...rest]) => [name, x, y, parent === 'Sprint' ? null : parent, ...rest]));
    await board.undo();
    await board.expectContents(rows);
    await clear();
    await expect.poll(() => board.pixels(heading)).toBe(drawn);
  });

  test('plusieurs grilles et un post-it partent ensemble, mises en forme comprises, et reviennent', async ({ page }) => {
    const [left, right] = [gridOf('Gauche', -600, -250, 384, ['Un', 'Deux', 'Trois']), gridOf('Droite', -100, -250, 384, ['Quatre', 'Cinq'])];
    const free = item('sticky', 'Libre', 400, -250, 160, 160);
    const textFormats = [{ objectId: left.area.noteIds[1], format: bold('Deux') }, { objectId: right.area.noteIds[0], format: bold('Quatre') }];
    const board = await areaBoard(page, { objects: [...left.objects, ...right.objects, free], gridAreas: [left.area, right.area], textFormats }, view);
    const rows = await board.contents();
    // Avec Maj, une zone s’ajoute à la sélection par son bord ; son fond commence un cadre de sélection.
    await board.select({ x: -600, y: -150 }, { x: -100, y: -150 }, { x: 480, y: -170 });
    await page.keyboard.press('Delete');
    const dialog = page.getByRole('dialog', { name: 'Supprimer 2 zones ?' });
    await dialog.getByRole('button', { name: /et leur contenu$/ }).click();
    await board.expectContents([]);
    await board.undo();
    await board.expectContents(rows);
    expect((await board.archive()).textFormats.map(({ format }) => format.label.basis).sort()).toEqual(['Deux', 'Quatre']);
  });

  test('une grille vide se supprime sans question', async ({ page }) => {
    const grid = gridOf('Vide', -200, -200, 384, []);
    const board = await areaBoard(page, { objects: grid.objects, gridAreas: [grid.area] }, view);
    const rows = await board.contents();
    await board.select({ x: 0, y: -180 });
    await page.keyboard.press('Delete');
    await board.expectContents([]);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await board.undo();
    await board.expectContents(rows);
  });

  test('un serveur ancien retire encore la grille seule, et garde ses post-it', async ({ page }) => {
    await olderServer(page, 'gridAreaRemovals');
    const { scene, rows, border } = sprint();
    const board = await areaBoard(page, scene, view);
    await board.expectContents(rows);
    await board.select(border);
    await page.keyboard.press('Delete');
    await board.expectContents(rows.filter(([name]) => name !== 'Idées').map(([name, x, y, parent]) => [name, x, y, parent === 'Idées' ? null : parent]));
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test.describe('sur un écran étroit', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('une grille se supprime depuis son menu, avec ses post-it, et revient', async ({ page }) => {
    const { scene, rows, border, without } = sprint({ x: -180, y: -300, w: 360, h: 420, size: 80, place: { x: 260, y: 320 } });
    const board = await areaBoard(page, scene, { x: 0, y: 0, zoom: 1 });
    await chooseContextCommand(await board.openMenu(border), 'Supprimer');
    const dialog = page.getByRole('dialog', { name: 'Supprimer la zone « Idées » ?' });
    await dialog.getByRole('button', { name: 'Zone et son contenu', exact: true }).click();
    await board.expectContents(without('Idées', ...notes));
    await board.undo();
    await board.expectContents(rows);
  });
});
