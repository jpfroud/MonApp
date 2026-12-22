import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, registerByApi, undoReady } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const selectionMenu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const note = (text, geometry) => ({ id: randomUUID(), type: 'sticky', text, w: 100, h: 50, ...geometry });

async function openBoard(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Disposition de recette', objects } });
  expect(response.status()).toBe(201);
  const { id } = (await response.json()).board;
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await page.getByTestId('board-canvas').press('Control+a');
  return id;
}

async function showSelectionProperties(page) {
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(selectionMenu(page), 'Propriétés');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties).toBeVisible();
  return properties;
}

async function snapshot(page, id) {
  const response = await page.request.get(`/api/boards/${id}`);
  expect(response.status()).toBe(200);
  return response.json();
}

test('all four packing commands produce the expected layout and are undone action', async ({ page }) => {
  await registerByApi(page, 'Anne Rangement');
  const objects = [
    note('A', { x: 120, y: 0 }),
    note('B', { type: 'rect', x: 10, y: 60, w: 40, h: 70 }),
    note('C', { x: 80, y: 45, w: 60, h: 40 }),
    note('D', { type: 'rect', x: 220, y: 110, w: 110, h: 25 }),
  ];
  const board = await openBoard(page, objects);
  const currentPositions = async () => {
    const stored = new Map((await snapshot(page, board)).objects.map(object => [object.id, object]));
    return objects.map(({ id }) => [stored.get(id).x, stored.get(id).y]);
  };
  const initial = objects.map(({ x, y }) => [x, y]);
  const byType = [[10, 0], [10, 98], [134, 0], [74, 98]];
  const properties = await showSelectionProperties(page);
  const actions = properties.getByRole('group', { name: 'Ranger la sélection', exact: true });
  for (const [label, expected] of [
    ['Ranger en rangée', [[158, 0], [10, 0], [74, 0], [282, 0]]],
    ['Ranger en colonne', [[10, 0], [10, 138], [10, 74], [10, 232]]],
    ['Ranger en grille', [[10, 0], [10, 74], [134, 0], [134, 74]]],
    ['Ranger par type', byType],
  ]) {
    await expect(button(actions, label)).toBeEnabled();
    await button(actions, label).press('Enter');
    await expect.poll(currentPositions).toEqual(expected);
    await expect(page.getByRole('status').filter({ hasText: 'Sélection rangée.' })).toBeVisible();
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(currentPositions).toEqual(initial);
    await expect(button(page, 'Rétablir (Ctrl+Maj+Z)')).toBeEnabled();
  }
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(currentPositions).toEqual(byType);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await page.reload();
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  expect(await currentPositions()).toEqual(byType);
});

test('packing is available from the selection toolbar by keyboard and pointer without opening Properties', async ({ page }) => {
  await registerByApi(page, 'Anne Rangement direct');
  const first = note('A', { x: -180, y: -70 });
  const second = note('B', { x: -10, y: 30 });
  const board = await openBoard(page, [first, second]);
  const before = await snapshot(page, board);
  const canvas = page.getByTestId('board-canvas');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties).toHaveCount(0);
  const trigger = button(page, 'Ranger la sélection');
  await trigger.press('Enter', { timeout: 5000 });
  const menu = page.getByRole('menu', { name: 'Ranger la sélection', exact: true });
  const choices = menu.getByRole('menuitem');
  await expect(choices).toHaveText(['Ranger en rangée', 'Ranger en colonne', 'Ranger en grille', 'Ranger par type',
    'Regrouper par couleur', 'Regrouper par étiquette', 'Regrouper par auteur', 'Regrouper par mots-clés']);
  await expect(choices.first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();

  await canvas.press('Shift+F10');
  const context = selectionMenu(page);
  await expect(context).toBeVisible();
  await expect(context.getByRole('menuitem', { name: 'Ranger la sélection', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(context).toHaveCount(0);
  await trigger.click();
  await expect(choices.first()).toHaveText('Ranger en rangée');
  await choices.first().click();
  await expect(menu).toHaveCount(0);
  await expect(properties).toHaveCount(0);
  await expect.poll(() => snapshot(page, board)).toMatchObject({
    revision: before.revision + 1,
    objects: [expect.objectContaining({ id: first.id, x: -180, y: -70 }), expect.objectContaining({ id: second.id, x: -56, y: -70 })],
  });
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(() => snapshot(page, board)).toMatchObject({ objects: before.objects });
});

test('alignment and spacing are accessible on the canvas and undo as a single action', async ({ page }) => {
  await registerByApi(page, 'Anne Alignement direct');
  const first = note('A', { x: -180, y: -70 });
  const second = note('B', { x: -45, y: 30 });
  const third = note('C', { x: 150, y: 130 });
  const board = await openBoard(page, [first, second, third]);
  const before = await snapshot(page, board);
  const canvas = page.getByTestId('board-canvas');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties).toHaveCount(0);
  const trigger = button(page, 'Aligner la sélection');
  await trigger.press('Enter', { timeout: 5000 });
  const alignment = page.getByRole('menu', { name: 'Aligner la sélection', exact: true });
  await expect(alignment.getByRole('menuitem')).toHaveText(['Aligner à gauche', 'Aligner au centre', 'Aligner à droite', 'Espacer horizontalement',
    'Aligner en haut', 'Aligner au milieu', 'Aligner en bas', 'Espacer verticalement']);
  await alignment.getByRole('menuitem', { name: 'Aligner en haut', exact: true }).press('Enter');
  await expect(trigger).toBeFocused();
  await expect.poll(() => snapshot(page, board)).toMatchObject({
    revision: before.revision + 2, objects: before.objects.map(object => ({ ...object, y: -70 })),
  });
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(() => snapshot(page, board)).toMatchObject({ objects: before.objects });
  await trigger.click();
  await alignment.getByRole('menuitem', { name: 'Espacer horizontalement', exact: true }).press('Enter');
  await expect(properties).toHaveCount(0);
  await expect.poll(() => snapshot(page, board)).toMatchObject({
    objects: before.objects.map(object => object.id === second.id ? { ...object, x: -15 } : object),
  });
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(() => snapshot(page, board)).toMatchObject({ objects: before.objects });
});

test('packing moves a populated frame without detaching its contents or rewriting external connectors', async ({ page }) => {
  await registerByApi(page, 'Camille Rangement');
  const outside = note('À côté', { x: 0, y: 0 });
  const frame = note('Zone liée', { type: 'frame', x: 300, y: 80, w: 200, h: 160 });
  const child = note('Dans la zone', { x: 330, y: 100, frameParentId: frame.id });
  const link = note('Trajet', { type: 'connector', x: 45, y: 25, fromId: outside.id, toId: child.id });
  const board = await openBoard(page, [outside, frame, child, link]);
  const before = await snapshot(page, board);
  const properties = await showSelectionProperties(page);
  await button(properties, 'Ranger en rangée').click();
  const arranged = before.objects.map(object => [frame.id, child.id].includes(object.id)
    ? { ...object, x: object.x - 176, y: object.y - 80 } : object);
  await expect.poll(() => snapshot(page, board)).toMatchObject({ revision: before.revision + 2, objects: arranged });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(() => snapshot(page, board)).toMatchObject({ revision: before.revision + 4, objects: before.objects });

  const lockedBoard = await openBoard(page, [outside, frame, { ...child, locked: true }]);
  const lockedBefore = await snapshot(page, lockedBoard);
  await showSelectionProperties(page);
  const controls = properties.getByRole('group', { name: 'Ranger la sélection', exact: true });
  await expect(controls.getByRole('button')).toHaveCount(4);
  for (const control of await controls.getByRole('button').all()) await expect(control).toBeDisabled();
  expect(await snapshot(page, lockedBoard)).toEqual(lockedBefore);
});
