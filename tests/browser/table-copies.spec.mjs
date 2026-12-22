import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { areaBoard, byName, canvas, gridOf, item, olderServer } from './area-board-support.mjs';
import { chooseContextCommand, createBoardByApi, openAtStartView } from './support.mjs';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

const mime = 'application/x-monapp-selection';

/** Un tableau aux colonnes typées, avec un calcul et une cellule en gras. */
function typedTable(x, y, w, h, fields) {
  const columns = ['text', 'date', 'decimal', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
  columns[3].formula = [{ fieldId: columns[2].id }, '*', { constant: '2' }];
  const rowLayout = { ids: [randomUUID(), randomUUID()], edges: [] };
  const text = serializeTableText([['Tâche', 'Échéance', 'Jours', 'Double'], ['Dessiner', '2027-01-04', '3', '6'], ['Relire', '', '1', '2']]);
  return { object: item('table', text, x, y, w, h, fields), fields: columns, rowLayout, format: { version: 1, cells: [
    { rowId: rowLayout.ids[0], columnId: columns[0].id, format: { basis: 'Dessiner', runs: [{ start: 0, end: 8, bold: true }] } }] } };
}

const complete = { fields: ['text', 'date', 'decimal', 'decimal'], formulas: 1, rows: 2, format: [{ basis: 'Dessiner', runs: [{ start: 0, end: 8, bold: true }] }] };
const shifted = (rows, step) => rows.map(([name, x, y, ...rest]) => [name, x + step, y + step, ...rest]);

/** Une zone, avec dedans une autre zone qui tient un tableau, un post-it, et une grille simplement posée. */
function nestedZone() {
  const zone = item('frame', 'Sprint', -600, -400, 1100, 700);
  const inner = item('frame', 'Suivi', -560, -340, 520, 420, { frameParentId: zone.id });
  const table = typedTable(-530, -280, 440, 220, { frameParentId: inner.id });
  const note = item('sticky', 'Libre', 40, 120, 160, 160, { frameParentId: zone.id });
  const grid = gridOf('Idées', 20, -320, 400, ['Un', 'Deux']);
  const rows = [['Deux', 224, -300, 'Idées'], ['Idées', 20, -320, null, ['Un', 'Deux']], ['Libre', 40, 120, 'Sprint'], ['Sprint', -600, -400, null],
    ['Suivi', -560, -340, 'Sprint'], ['Tableau', -530, -280, 'Suivi', complete], ['Un', 40, -300, 'Idées']];
  return { scene: { objects: [zone, inner, table.object, note, ...grid.objects], tables: [table], gridAreas: [grid.area] }, rows };
}

test.describe('sur un écran large', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('une zone se duplique entière : tableau, zone intérieure et grille, au clavier comme au menu', async ({ page }) => {
    const { scene, rows } = nestedZone();
    const board = await areaBoard(page, scene, { x: -50, y: -50, zoom: 1 });
    await board.expectContents(rows);

    await page.mouse.click(...await board.point({ x: -400, y: 250 }));
    await page.keyboard.press('Control+d');
    const twice = byName([...rows, ...shifted(rows, 28)]);
    await board.expectContents(twice);
    await board.undo();
    await board.expectContents(rows);
    await board.redo();
    await board.expectContents(twice);
    await board.undo();
    await board.expectContents(rows);

    await page.keyboard.press('Escape');
    await chooseContextCommand(await board.openMenu({ x: -400, y: 250 }), 'Dupliquer');
    await board.expectContents(twice);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');

    // La copie, prise seule par son bord, emporte son contenu et sa grille ; l’originale garde les siens.
    const from = await board.point({ x: 512, y: 324 });
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(from[0] + 40, from[1] - 60, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await board.contents()).filter(([name]) => name !== 'Sprint').map(([name, x, y]) => [name, x, y]))
      .toEqual(byName([...rows, ...rows.map(([name, x, y]) => [name, x + 68, y - 32])]).filter(([name]) => name !== 'Sprint').map(([name, x, y]) => [name, x, y]));
  });

  test('un tableau se duplique avec un post-it ou dans sa zone, se supprime et revient tel quel', async ({ page }) => {
    const zone = item('frame', 'Suivi', -600, -300, 560, 420);
    const table = typedTable(-560, -220, 440, 220, { frameParentId: zone.id });
    const board = await areaBoard(page, { objects: [zone, table.object, item('sticky', 'Libre', 100, -200, 160, 160)], tables: [table] }, { x: 0, y: 0, zoom: 1 });
    const rows = [['Libre', 100, -200, null], ['Suivi', -600, -300, null], ['Tableau', -560, -220, 'Suivi', complete]];
    await board.expectContents(rows);
    const cell = { x: -540, y: -20 };

    // Échap quitte la cellule ouverte par le clic : le tableau reste choisi.
    await page.mouse.click(...await board.point(cell));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+d');
    const twice = byName([...rows, ['Tableau', -532, -192, 'Suivi', complete]]);
    await board.expectContents(twice);
    await board.undo();
    await board.expectContents(rows);

    await page.keyboard.press('Escape');
    await page.mouse.click(...await board.point({ x: 180, y: -120 }));
    await page.keyboard.down('Shift');
    await page.mouse.click(...await board.point(cell));
    await page.keyboard.up('Shift');
    await chooseContextCommand(await board.openMenu({ x: 180, y: -120 }), 'Dupliquer');
    const both = byName([...rows, ['Libre', 128, -172, null], ['Tableau', -532, -192, null, complete]]);
    await expect.poll(async () => (await board.contents()).map(([name, x, y, parent, ...rest]) => [name, x, y, name === 'Suivi' ? null : parent, ...rest]))
      .toEqual(both.map(([name, x, y, parent, ...rest]) => [name, x, y, x === -532 ? 'Suivi' : parent, ...rest]));
    await board.undo();
    await board.expectContents(rows);

    // Une cellule mise en forme n’empêche plus de supprimer le tableau.
    await page.keyboard.press('Escape');
    await page.mouse.click(...await board.point(cell));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Delete');
    await board.expectContents(rows.slice(0, 2));
    await board.undo();
    await board.expectContents(rows);
    await board.redo();
    await board.expectContents(rows.slice(0, 2));
    await board.undo();
    await board.expectContents(rows);
  });

  test('copié ou coupé, un tableau garde ses colonnes d’un tableau blanc à l’autre', async ({ page }) => {
    const table = typedTable(-400, -200, 440, 220);
    const board = await areaBoard(page, { objects: [table.object, item('sticky', 'Libre', 100, -200, 160, 160)], tables: [table] }, { x: 0, y: 0, zoom: 1 });
    const rows = [['Libre', 100, -200, null], ['Tableau', -400, -200, null, complete]];
    const take = type => canvas(page).evaluate((surface, { type, mime }) => {
      const clipboardData = new DataTransfer();
      const event = new ClipboardEvent(type, { bubbles: true, cancelable: true, clipboardData });
      if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
      surface.dispatchEvent(event);
      return clipboardData.getData(mime);
    }, { type, mime });
    await page.keyboard.press('Control+a');
    const version = content => JSON.parse(content.slice('MonApp/1\n'.length)).version;
    expect(version(await take('copy'))).toBe(4);
    await board.expectContents(rows);
    // Mis en forme, un contenu coupé attend le presse-papiers du système avant de partir.
    await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async text => { window.writtenClipboard = text; } }));
    await take('cut');
    await expect(page.getByText('Sélection coupée.', { exact: true })).toBeVisible();
    await board.expectContents([]);
    const taken = await page.evaluate(() => window.writtenClipboard);
    expect(version(taken)).toBe(4);
    await board.undo();
    await board.expectContents(rows);

    const other = await createBoardByApi(page, 'Destination');
    await openAtStartView(page, other);
    await canvas(page).evaluate((surface, content) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', content);
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData });
      if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
      surface.dispatchEvent(event);
    }, taken);
    await expect.poll(async () => (await board.contents(other)).map(([name, , , parent, ...rest]) => [name, parent, ...rest])).toEqual([['Libre', null], ['Tableau', null, complete]]);
    await board.undo();
    await expect.poll(() => board.contents(other)).toEqual([]);
  });

  test('un serveur ancien garde sa consigne et duplique encore les tableaux seuls', async ({ page }) => {
    await olderServer(page, 'tableLayouts');
    const table = typedTable(-400, -200, 440, 220);
    const board = await areaBoard(page, { objects: [table.object, item('sticky', 'Libre', 100, -200, 160, 160)], tables: [table] }, { x: 0, y: 0, zoom: 1 });
    const rows = [['Libre', 100, -200, null], ['Tableau', -400, -200, null, complete]];
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+d');
    await expect(page.getByText('Sélectionnez uniquement les grilles autonomes pour les dupliquer ensemble.')).toBeVisible();
    await board.expectContents(rows);
    await page.keyboard.press('Escape');
    await chooseContextCommand(await board.openMenu({ x: -380, y: 0 }), 'Dupliquer');
    await board.expectContents([...rows, ['Tableau', -372, -172, null, complete]]);
  });
});

test.describe('sur un écran étroit', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('une zone avec un tableau se duplique depuis son menu et s’annule', async ({ page }) => {
    const zone = item('frame', 'Suivi', -170, -250, 330, 300);
    const table = typedTable(-150, -210, 280, 160, { frameParentId: zone.id });
    const board = await areaBoard(page, { objects: [zone, table.object], tables: [table] }, { x: 0, y: 0, zoom: 1 });
    const rows = [['Suivi', -170, -250, null], ['Tableau', -150, -210, 'Suivi', complete]];
    await chooseContextCommand(await board.openMenu({ x: 0, y: 20 }), 'Dupliquer');
    await board.expectContents(byName([...rows, ...shifted(rows, 28)]));
    await board.undo();
    await board.expectContents(rows);
  });
});
