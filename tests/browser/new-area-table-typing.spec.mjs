import { expect, test } from '@playwright/test';
import { createBoardByApi, openAtStartView, registerByApi, slowReceipts, undoReady } from './support.mjs';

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

for (const [name, initial] of [['Zone libre', 'Zone'], ['Zone en grille', 'Zone en grille']]) {
  test(`${name} : le titre reçoit la frappe dès la pose`, async ({ page }) => {
    const { texts } = await open(page);
    await button(page, 'Tableaux et zones').click();
    await button(panel(page), name).click();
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
  await button(page, 'Tableaux et zones').click();
  network.hold();
  await button(panel(page), 'Zone en grille').click();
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
  const tile = await button(panel(page), 'Zone libre').boundingBox();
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

test('N juste après « Annuler » reprend l’outil, même si la réponse du serveur tarde', async ({ page }) => {
  const late = [];
  let holding = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    socket.connectToServer().onMessage(message => { if (holding) late.push(() => socket.send(message)); else socket.send(message); });
  });
  const { texts } = await open(page);
  await page.keyboard.press('n');
  await page.mouse.click(700, 420);
  await expect(title(page)).toBeFocused();
  await undoReady(page);
  holding = true;
  await page.keyboard.press('Control+z');
  await expect.poll(texts).toEqual([]);
  await page.keyboard.press('n');
  await expect(page.getByRole('group', { name: 'Créer un post-it', exact: true })).toBeVisible();
  holding = false;
  for (const send of late.splice(0)) send();
  await page.mouse.click(700, 420);
  await expect(title(page)).toBeFocused();
  await page.keyboard.type('Idée');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Idée']);
});
