import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { choosePaletteCommand, openCommandPalette, createBoardByApi, gridAreaByApi, openAtStartView, registerByApi, showObjectProperties, slowReceipts, undoReady } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const title = page => page.getByTestId('canvas-text-editor');
const cell = page => page.getByTestId('table-cell-editor');
const panel = page => page.getByRole('group', { name: 'Tableaux et zones', exact: true });

async function open(page) {
  await registerByApi(page, 'Anne Zones');
  const id = await createBoardByApi(page, 'Zones et tableaux neufs');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, id);
  const objects = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  return {
    texts: async () => (await objects()).map(({ text }) => text),
    firstCells: async () => (await objects()).map(({ text }) => text && JSON.parse(text.slice(text.indexOf('\n')))[0]),
  };
}

for (const [name, initial] of [['Zone', 'Zone'], ['Zone en grille', 'Zone en grille']]) {
  test(`${name} : le titre reçoit la frappe dès la pose`, async ({ page }) => {
    const { texts } = await open(page);
    if (name === 'Zone') {
      await button(page, 'Tableaux et zones').click();
      await button(panel(page), name).click();
    } else await choosePaletteCommand(page, name);
    await expect(title(page)).toBeFocused();
    await expect(title(page)).toHaveValue(initial);
    // « f » et « n » sont aussi des raccourcis d’outil.
    await page.keyboard.type('finances');
    await expect(title(page)).toHaveValue('finances');
    await page.keyboard.press('Escape');
    await expect.poll(texts).toEqual(['finances']);
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(texts).toEqual([initial]);
  });
}

test('la première cellule d’un tableau neuf reçoit la frappe, puis Tab passe à la suivante', async ({ page }) => {
  const { firstCells } = await open(page);
  await button(page, 'Tableaux et zones').click();
  await button(panel(page), 'Tableau').click();
  await expect(cell(page)).toBeFocused();
  await page.keyboard.type('note');
  await page.keyboard.press('Tab');
  await page.keyboard.type('échéance');
  await expect(cell(page)).toHaveValue('échéance');
  await page.keyboard.press('Escape');
  await expect.poll(firstCells).toEqual([['note', 'échéance', '']]);
});

test('Annuler, sans avoir rien écrit, retire le tableau à peine posé ; après une frappe, il revient sur la frappe', async ({ page }) => {
  const { firstCells } = await open(page);
  const add = async () => {
    await button(page, 'Tableaux et zones').click();
    await button(panel(page), 'Tableau').click();
    await expect(cell(page)).toBeFocused();
    await undoReady(page);
  };
  await add();
  await page.keyboard.press('Control+z');
  await expect(cell(page)).toHaveCount(0);
  await expect.poll(firstCells).toEqual([]);
  await add();
  await page.keyboard.type('note');
  await page.keyboard.press('Control+z');
  await expect(cell(page)).toBeFocused();
  await expect(cell(page)).not.toHaveValue('note');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await firstCells()).length).toBe(1);
});

test('Ctrl+F depuis un titre ou une cellule ouverts ouvre la recherche du tableau et garde ce qui est écrit', async ({ page }) => {
  const { texts, firstCells } = await open(page);
  const search = page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
  await page.keyboard.press('n');
  await page.mouse.click(700, 420);
  await expect(title(page)).toBeFocused();
  await page.keyboard.type('Idée');
  await page.keyboard.press('Control+f');
  await expect(search).toBeFocused();
  await expect(title(page)).toHaveCount(0);
  await expect.poll(texts).toEqual(['Idée']);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await page.getByTestId('board-canvas').press('Control+z');
  await expect.poll(texts).toEqual(['']);

  await button(page, 'Tableaux et zones').click();
  await button(panel(page), 'Tableau').click();
  await expect(cell(page)).toBeFocused();
  await page.keyboard.type('note');
  await page.keyboard.press('Control+f');
  await expect(search).toBeFocused();
  await expect.poll(async () => (await firstCells()).at(-1)?.[0]).toBe('note');
});

test('une zone en grille posée alors qu’une note est choisie : la frappe ne va pas à la note', async ({ page }) => {
  const network = await slowReceipts(page);
  const { texts } = await open(page);
  await page.keyboard.press('n');
  await page.mouse.click(420, 640);
  await page.keyboard.type('Avant');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Avant']);
  await undoReady(page);
  const palette = await openCommandPalette(page);
  network.hold();
  await button(palette, 'Zone en grille').click();
  await expect.poll(network.waiting).toBeGreaterThan(0);
  await expect(page.getByTestId('canvas-typing-field')).toHaveCount(0);
  await page.keyboard.type('q');
  await expect(title(page)).toHaveCount(0);
  network.resume();
  await expect(title(page)).toHaveValue('Zone en grille');
  await page.keyboard.type('Suite');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await texts()).sort()).toEqual(['Avant', 'Suite']);
});

test('une zone en grille créée autour de la note choisie : la frappe va au titre, pas à la note', async ({ page }) => {
  const network = await slowReceipts(page);
  const { texts } = await open(page);
  await page.keyboard.press('n');
  await page.mouse.click(420, 640);
  await page.keyboard.type('Avant');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Avant']);
  await undoReady(page);
  const properties = await showObjectProperties(page, 'Disposition et position');
  network.hold();
  await button(properties, 'Créer une zone en grille avec la sélection').click();
  await expect.poll(network.waiting).toBeGreaterThan(0);
  await expect(page.getByTestId('canvas-typing-field')).toHaveCount(0);
  await page.keyboard.type('q');
  await expect(title(page)).toHaveCount(0);
  network.resume();
  await expect(title(page)).toHaveValue('Zone en grille');
  await page.keyboard.type('Suite');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await texts()).sort()).toEqual(['Avant', 'Suite']);
});

test('une note glissée dans une zone en grille alors qu’une autre est choisie : la frappe ne va pas à l’autre', async ({ page }) => {
  const network = await slowReceipts(page);
  await registerByApi(page, 'Anne Grille');
  const note = (id, x, text) => ({ id, type: 'sticky', x, y: -100, w: 200, h: 200, text, color: '#ffeb84', fontSize: 26 });
  const response = await page.request.post('/api/boards/import', { data: { name: 'Note en grille', objects: [note('placed', -500, 'Rangée'), note('chosen', 330, 'Choisie')] } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await gridAreaByApi(page, board.id, ['placed'], { x: -520, y: -160, w: 700, text: 'Zone' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, board.id);
  const area = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
  await page.mouse.click(...at(430, 64));
  await expect(page.getByTestId('canvas-typing-field')).toBeFocused();
  const tool = await button(page, 'Post-it (N)').boundingBox();
  await page.mouse.move(tool.x + tool.width / 2, tool.y + tool.height / 2);
  await page.mouse.down();
  await page.mouse.move(...at(-100, 0), { steps: 6 });
  network.hold();
  await page.mouse.up();
  await expect.poll(network.waiting).toBeGreaterThan(0);
  await expect(page.getByTestId('canvas-typing-field')).toHaveCount(0);
  await page.keyboard.type('q');
  await expect(title(page)).toHaveCount(0);
  network.resume();
  await expect(title(page)).toHaveValue('');
  await page.keyboard.type('Suite');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects
    .filter(({ type }) => type === 'sticky').map(({ text }) => text).sort()).toEqual(['Choisie', 'Rangée', 'Suite']);
});

test('une zone tracée ou posée en glissant s’ouvre par son titre, et Échap le garde tel quel', async ({ page }) => {
  const { texts } = await open(page);
  await page.keyboard.press('f');
  await page.mouse.move(700, 200);
  await page.mouse.down();
  await page.mouse.move(980, 380, { steps: 4 });
  await page.mouse.up();
  await expect(title(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(title(page)).toHaveCount(0);
  await expect.poll(texts).toEqual(['Zone']);

  await button(page, 'Tableaux et zones').click();
  const tile = await button(panel(page), 'Zone').boundingBox();
  await page.mouse.move(tile.x + tile.width / 2, tile.y + tile.height / 2);
  await page.mouse.down();
  await page.mouse.move(700, 520, { steps: 6 });
  await page.mouse.up();
  await expect(title(page)).toBeFocused();
  await page.keyboard.type('Suite');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Zone', 'Suite']);
});

test('Annuler, sans avoir rien écrit, retire la zone ou la note à peine posée ; après une frappe, il revient sur la frappe', async ({ page }) => {
  const { texts } = await open(page);
  await page.keyboard.press('f');
  await page.mouse.move(700, 200);
  await page.mouse.down();
  await page.mouse.move(980, 380, { steps: 4 });
  await page.mouse.up();
  await expect(title(page)).toBeFocused();
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(texts).toEqual([]);
  await expect(title(page)).toHaveCount(0);

  await page.keyboard.press('n');
  await page.mouse.click(700, 420);
  await expect(title(page)).toBeFocused();
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(texts).toEqual([]);

  await page.keyboard.press('n');
  await page.mouse.click(700, 420);
  await page.keyboard.type('Idée');
  await page.keyboard.press('Control+z');
  await expect(title(page)).toBeFocused();
  await expect(title(page)).not.toHaveValue('Idée');
  await expect.poll(async () => (await texts()).length).toBe(1);
});

test('Tableau dynamique : la frappe suit le choix de départ, dans la première tâche ou la première colonne', async ({ page }) => {
  const { texts } = await open(page);
  const cells = async () => (await texts()).map(text => JSON.parse(text.slice(text.indexOf('\n'))));
  for (const [choice, row] of [['Suivre des tâches', 1], ['Partir de zéro', 0]]) {
    await button(page, 'Tableaux et zones').click();
    await panel(page).getByRole('button', { name: /^Tableau dynamique/ }).click();
    await page.getByRole('group', { name: 'Commencer le tableau', exact: true }).getByRole('button', { name: new RegExp(`^${choice}`) }).click();
    await expect(cell(page)).toBeFocused();
    // « b », « t » et « n » sont aussi des raccourcis d’outil.
    await page.keyboard.type('bilan net');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await cells()).at(-1)[row][0]).toBe('bilan net');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
});

test('Tableau dynamique : après « Passer », la saisie suit sa colonne quand quelqu’un en insère une avant', async ({ page, baseURL }) => {
  await open(page);
  const id = new URL(page.url()).searchParams.get('board');
  const table = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects[0];
  const rowsOf = ({ text }) => JSON.parse(text.slice(text.indexOf('\n')));
  await button(page, 'Tableaux et zones').click();
  await panel(page).getByRole('button', { name: /^Tableau dynamique/ }).click();
  await page.getByRole('group', { name: 'Commencer le tableau', exact: true }).getByRole('button', { name: 'Passer', exact: true }).click();
  await expect(cell(page)).toHaveAccessibleName('Cellule A1');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(cell(page)).toHaveAccessibleName('Cellule A3');
  await page.keyboard.type('Alice');

  const session = (await page.context().cookies(baseURL)).find(({ name }) => name === 'monapp_session');
  const other = connectBoard(baseURL, id, `${session.name}=${session.value}`);
  try {
    await other.open;
    const { draftScope } = await other.next(message => message.type === 'snapshot');
    const { id: objectId, text } = await table();
    const op = { id: randomUUID(), kind: 'update', objectId, expectedText: text,
      patch: { text: text.slice(0, text.indexOf('\n') + 1) + JSON.stringify(rowsOf({ text }).map(cells => ['', ...cells])) } };
    other.send({ type: 'op', draftScope, op });
    expect((await other.next(message => message.op?.id === op.id || message.opId === op.id)).type).toBe('op');
    await expect(cell(page)).toHaveAccessibleName('Cellule B3');
    await page.keyboard.press('Enter');
    await expect.poll(async () => rowsOf(await table())[2]).toEqual(['', 'Alice']);
  } finally { await other.close(); }
});
