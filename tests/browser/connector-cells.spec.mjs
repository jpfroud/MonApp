import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { areaBoard, item } from './area-board-support.mjs';
import { chooseCellCommand, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const view = { x: 0, y: 0, zoom: 1 };
const grid = serializeTableText(['Étape', 'Test', 'Livraison'].map(name => [name, '', '']));
const scene = () => [item('table', grid, -500, -250, 600, 360), item('sticky', 'Risque', 300, -100, 120, 120)];
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

async function connector(page, board, from, to) {
  await page.keyboard.press('Escape');
  await page.getByTestId('board-canvas').press('l');
  await page.mouse.move(...await board.point(from));
  await page.mouse.down();
  await page.mouse.move(...await board.point(to), { steps: 6 });
  await shot(page, 'cellule-visee');
  await page.mouse.up();
}
/** Cellules visées par la liaison : colonne et ligne à partir de 1, ou rien. */
const cells = async board => {
  const line = (await board.archive()).objects.find(({ type }) => type === 'connector');
  return line && (line.points.length === 6 ? line.points.slice(4).map(({ x, y }) => x ? `${'ABC'[x - 1]}${y}` : '') : line.points.length);
};
async function command(page, board, place, name) {
  await page.keyboard.press('Escape');
  await page.mouse.click(...await board.point(place), { button: 'right' });
  await chooseCellCommand(page, name);
}

test('une liaison tirée vers une cellule la suit quand les lignes changent, et s’annule avec elles', async ({ page }) => {
  const board = await areaBoard(page, { objects: scene() }, view);
  await connector(page, board, { x: 360, y: -20 }, { x: 0, y: -60 });
  await expect.poll(() => cells(board)).toEqual(['', 'C2']);
  await shot(page, 'liee');
  await command(page, board, { x: -400, y: -190 }, 'Insérer une ligne au-dessous');
  await expect.poll(() => cells(board)).toEqual(['', 'C3']);
  await shot(page, 'ligne-inseree');
  await board.undo();
  await expect.poll(() => cells(board)).toEqual(['', 'C2']);
  await command(page, board, { x: -400, y: -70 }, 'Supprimer la ligne');
  // La ligne partie, la liaison garde le tableau entier ; annuler lui rend sa cellule.
  await expect.poll(() => cells(board)).toBe(2);
  await board.undo();
  await expect.poll(() => cells(board)).toEqual(['', 'C2']);
});

test('une liaison part d’une cellule, et son bout se déplace vers une autre ou vers le bord du tableau', async ({ page }) => {
  const board = await areaBoard(page, { objects: scene() }, view);
  await connector(page, board, { x: 0, y: -190 }, { x: 360, y: -20 });
  await expect.poll(() => cells(board)).toEqual(['C1', '']);
  const drag = async (from, to) => {
    await page.mouse.move(...await board.point(from));
    await page.mouse.down();
    await page.mouse.move(...await board.point(to), { steps: 6 });
    await page.mouse.up();
  };
  // Le bout part du milieu du bord droit de la cellule C1. La main s’y pose avant d’appuyer : le trait du tableau ne la prend pas.
  await page.mouse.move(...await board.point({ x: 60, y: -170 }));
  await page.mouse.move(...await board.point({ x: 98, y: -189 }));
  await page.waitForTimeout(500);
  await drag({ x: 100, y: -190 }, { x: -200, y: 50 });
  await expect.poll(() => cells(board)).toEqual(['B3', '']);
  await board.undo();
  await expect.poll(() => cells(board)).toEqual(['C1', '']);
  await drag({ x: 100, y: -190 }, { x: -200, y: 109 });
  await expect.poll(() => cells(board)).toBe(4);
  expect((await board.archive()).objects.find(({ type }) => type === 'table')).toMatchObject({ x: -500, y: -250, w: 600, h: 360 });
  // Un clic dans le tableau le choisit, et ses traits reviennent.
  await page.keyboard.press('Escape');
  await page.mouse.move(...await board.point({ x: -300, y: -60 }));
  await expect(page.getByTestId('table-edge-column-end')).toBeAttached();
});

test('la ligne s’annule même si une autre personne a supprimé la liaison entre-temps, et deux insertions rapides passent', async ({ page, request, baseURL }) => {
  const board = await areaBoard(page, { objects: scene() }, view);
  await connector(page, board, { x: 360, y: -20 }, { x: 0, y: -60 });
  await expect.poll(() => cells(board)).toEqual(['', 'C2']);
  const lines = async () => JSON.parse((await board.archive()).objects.find(({ type }) => type === 'table').text.split('\n')[1]).length;
  for (let count = 0; count < 2; count += 1) {
    await page.mouse.click(...await board.point({ x: -400, y: -190 }), { button: 'right' });
    await chooseCellCommand(page, 'Insérer une ligne au-dessous');
  }
  await expect.poll(lines).toBe(5);
  await expect.poll(() => cells(board)).toEqual(['', 'C4']);
  const other = await board.guest(request, baseURL);
  const { objects } = await board.archive();
  await other.change({ kind: 'delete', objectId: objects.find(({ type }) => type === 'connector').id });
  await expect.poll(() => cells(board)).toBeUndefined();
  await board.undo();
  await expect.poll(lines).toBe(4);
  await board.undo();
  await expect.poll(lines).toBe(3);
  await board.redo();
  await expect.poll(lines).toBe(4);
});
