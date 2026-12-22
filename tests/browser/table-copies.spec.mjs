import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { portableTableFields } from '../../server/table-field-data.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { chooseContextCommand, createBoardByApi, openAtStartView, redoReady, registerByApi, undoReady } from './support.mjs';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

const mime = 'application/x-monapp-selection';
const canvas = page => page.getByTestId('board-canvas');
const item = (type, text, x, y, w, h, fields = {}) => ({ id: randomUUID(), type, text, x, y, w, h, ...fields });

/** Un tableau aux colonnes typées, avec un calcul et une cellule en gras. */
function typedTable(x, y, w, h, fields) {
  const columns = ['text', 'date', 'decimal', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
  columns[3].formula = [{ fieldId: columns[2].id }, '*', { constant: '2' }];
  const rowLayout = { ids: [randomUUID(), randomUUID()], edges: [] };
  const text = serializeTableText([['Tâche', 'Échéance', 'Jours', 'Double'], ['Dessiner', '2027-01-04', '3', '6'], ['Relire', '', '1', '2']]);
  return { object: item('table', text, x, y, w, h, fields), fields: columns, rowLayout, format: { version: 1, cells: [
    { rowId: rowLayout.ids[0], columnId: columns[0].id, format: { basis: 'Dessiner', runs: [{ start: 0, end: 8, bold: true }] } }] } };
}

async function setup(page, { objects, tables, gridAreas = [] }, view) {
  await registerByApi(page, 'Camille');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Native-Archive-Cell-Formats': '1' };
  const imported = await page.request.post('/api/boards/import', { headers, data: { format: 'canevif-board', version: 3, name: 'Tableaux à copier',
    scene: { objects, textFormats: [], ...portableTableFields(tables.map(({ object, fields, rowLayout }) => ({ objectId: object.id, fields, rowLayout }))),
      tableTextFormats: tables.map(({ object, format }) => ({ objectId: object.id, format })), gridAreas } } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await openAtStartView(page, board.id, view);

  /** Chaque objet par son nom, sa place et sa zone ; un tableau avec tout ce que son texte ne dit pas ; une grille avec son ordre. */
  const contents = async (id = board.id) => {
    const response = await page.request.get(`/api/boards/${id}/native-archive`, { headers: { ...headers, 'X-MonApp-Native-Archive-Version': '3', 'X-MonApp-Native-Archive-Links': '1' } });
    expect(response.status()).toBe(200);
    const scene = await response.json();
    const byId = new Map(scene.objects.map(object => [object.id, object]));
    const name = id => { const object = byId.get(id); return object ? object.type === 'table' ? 'Tableau' : object.cardMirrorOf ? 'Carte liée' : object.text : null; };
    const sidecar = (entries, id) => entries?.find(entry => entry.objectId === id);
    return scene.objects.map(object => {
      const grid = sidecar(scene.gridAreas, object.id);
      return [name(object.id), Math.round(object.x), Math.round(object.y), name(object.frameParentId),
        ...(object.type === 'table' ? [{ fields: sidecar(scene.tableFields, object.id)?.fields.map(({ kind }) => kind), formulas: sidecar(scene.tableFormulas, object.id)?.formulaFields.length,
          rows: sidecar(scene.tableRowLayouts, object.id)?.rowLayout.ids.length, format: sidecar(scene.tableTextFormats, object.id)?.format.cells.map(cell => cell.format) }] : []),
        ...(grid ? [grid.noteIds.map(name)] : [])];
    }).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]);
  };
  const point = async ({ x, y }) => {
    const box = await canvas(page).boundingBox();
    return [box.x + box.width / 2 + (x - view.x) * view.zoom, box.y + box.height / 2 + (y - view.y) * view.zoom];
  };
  const undo = async () => { await undoReady(page); await page.keyboard.press('Control+z'); };
  const redo = async () => { await redoReady(page); await page.keyboard.press('Control+y'); };
  const openMenu = async place => {
    await page.mouse.click(...await point(place), { button: 'right' });
    return page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  };
  return { id: board.id, contents, point, undo, redo, openMenu, headers,
    expectContents: expected => expect.poll(() => contents()).toEqual(expected) };
}

/** Le presse-papiers sans permission : l’événement est envoyé au canevas, avec son contenu ou pour le recevoir. */
const clipboardEvent = (page, type, content) => canvas(page).evaluate((surface, { type, mime, content }) => {
  const clipboardData = new DataTransfer();
  if (content) clipboardData.setData('text/plain', content);
  const event = new ClipboardEvent(type, { bubbles: true, cancelable: true, clipboardData });
  if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  surface.dispatchEvent(event);
  return clipboardData.getData(mime);
}, { type, mime, content });

const complete = { fields: ['text', 'date', 'decimal', 'decimal'], formulas: 1, rows: 2, format: [{ basis: 'Dessiner', runs: [{ start: 0, end: 8, bold: true }] }] };
const byName = rows => rows.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]);
const shifted = (rows, step) => rows.map(([name, x, y, ...rest]) => [name, x + step, y + step, ...rest]);

/** Une zone, avec dedans une autre zone qui tient un tableau, un post-it, et une grille simplement posée. */
function nestedZone() {
  const zone = item('frame', 'Sprint', -600, -400, 1100, 700);
  const inner = item('frame', 'Suivi', -560, -340, 520, 420, { frameParentId: zone.id });
  const table = typedTable(-530, -280, 440, 220, { frameParentId: inner.id });
  const note = item('sticky', 'Libre', 40, 120, 160, 160, { frameParentId: zone.id });
  const frame = item('frame', 'Idées', 20, -320, 400, 200);
  const notes = ['Un', 'Deux'].map(text => item('sticky', text, 0, 0, 160, 160, { frameParentId: frame.id }));
  const { w, h, placements } = layoutGridArea(frame, notes);
  const objects = [zone, inner, table.object, note, { ...frame, w, h }, ...notes.map((entry, index) => ({ ...entry, x: placements[index].x, y: placements[index].y }))];
  const rows = [['Deux', 224, -300, 'Idées'], ['Idées', 20, -320, null, ['Un', 'Deux']], ['Libre', 40, 120, 'Sprint'], ['Sprint', -600, -400, null],
    ['Suivi', -560, -340, 'Sprint'], ['Tableau', -530, -280, 'Suivi', complete], ['Un', 40, -300, 'Idées']];
  return { scene: { objects, tables: [table], gridAreas: [{ objectId: frame.id, noteIds: notes.map(({ id }) => id) }] }, rows };
}

test.describe('sur un écran large', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('une zone se duplique entière : tableau, zone intérieure et grille, au clavier comme au menu', async ({ page }) => {
    const { scene, rows } = nestedZone();
    const board = await setup(page, scene, { x: -50, y: -50, zoom: 1 });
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
    const board = await setup(page, { objects: [zone, table.object, item('sticky', 'Libre', 100, -200, 160, 160)], tables: [table] }, { x: 0, y: 0, zoom: 1 });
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
    const board = await setup(page, { objects: [table.object, item('sticky', 'Libre', 100, -200, 160, 160)], tables: [table] }, { x: 0, y: 0, zoom: 1 });
    const rows = [['Libre', 100, -200, null], ['Tableau', -400, -200, null, complete]];
    await page.keyboard.press('Control+a');
    const version = content => JSON.parse(content.slice('MonApp/1\n'.length)).version;
    expect(version(await clipboardEvent(page, 'copy'))).toBe(4);
    await board.expectContents(rows);
    // Mis en forme, un contenu coupé attend le presse-papiers du système avant de partir.
    await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async text => { window.writtenClipboard = text; } }));
    await clipboardEvent(page, 'cut');
    await expect(page.getByText('Sélection coupée.', { exact: true })).toBeVisible();
    await board.expectContents([]);
    const taken = await page.evaluate(() => window.writtenClipboard);
    expect(version(taken)).toBe(4);
    await board.undo();
    await board.expectContents(rows);

    const other = await createBoardByApi(page, 'Destination');
    await openAtStartView(page, other);
    await clipboardEvent(page, 'paste', taken);
    await expect.poll(async () => (await board.contents(other)).map(([name, , , parent, ...rest]) => [name, parent, ...rest])).toEqual([['Libre', null], ['Tableau', null, complete]]);
    await board.undo();
    await expect.poll(() => board.contents(other)).toEqual([]);
  });

  test('une zone se coupe avec son tableau mis en forme, revient, et se colle entière', async ({ page }) => {
    const zone = item('frame', 'Suivi', -600, -300, 560, 420);
    const table = typedTable(-560, -220, 440, 220, { frameParentId: zone.id });
    const board = await setup(page, { objects: [zone, table.object, item('sticky', 'Libre', 100, -200, 160, 160)], tables: [table] }, { x: 0, y: 0, zoom: 1 });
    const rows = [['Libre', 100, -200, null], ['Suivi', -600, -300, null], ['Tableau', -560, -220, 'Suivi', complete]];
    await board.expectContents(rows);
    await page.mouse.click(...await board.point({ x: -300, y: 80 }));
    const taken = await clipboardEvent(page, 'cut');
    await board.expectContents(rows.slice(0, 1));
    await board.undo();
    await board.expectContents(rows);
    await board.redo();
    await board.expectContents(rows.slice(0, 1));
    await clipboardEvent(page, 'paste', taken);
    await expect.poll(async () => (await board.contents()).map(([name, , , parent, ...rest]) => [name, parent, ...rest]))
      .toEqual(rows.map(([name, , , parent, ...rest]) => [name, parent, ...rest]));
  });

  test('une carte et son reflet reviennent avec leur zone, où qu’ils soient rangés', async ({ page }) => {
    const zone = item('frame', 'Suivi', -600, -300, 560, 420);
    const card = item('card', 'Carte', -560, -240, 200, 120, { frameParentId: zone.id });
    const { text, ...mirror } = item('card', '', -320, -240, 200, 120, { frameParentId: zone.id, cardMirrorOf: card.id });
    const table = typedTable(-560, -80, 440, 160, { frameParentId: zone.id });
    const board = await setup(page, { objects: [zone, card, mirror, table.object], tables: [table] }, { x: 0, y: 0, zoom: 1 });
    const rows = [['Carte', -560, -240, 'Suivi'], ['Carte liée', -320, -240, 'Suivi'], ['Suivi', -600, -300, null], ['Tableau', -560, -80, 'Suivi', complete]];
    await board.expectContents(rows);
    await page.mouse.click(...await board.point({ x: -80, y: -100 }));
    await page.keyboard.press('Delete');
    await page.getByRole('button', { name: 'Zone et son contenu', exact: true }).click();
    await board.expectContents([]);
    await board.undo();
    await board.expectContents(rows);
  });

  test('une copie que quelqu’un a commentée reste, et les gestes d’avant s’annulent encore', async ({ page }) => {
    const table = typedTable(-500, -200, 440, 220);
    const board = await setup(page, { objects: [table.object, item('sticky', 'Libre', 100, -200, 160, 160)], tables: [table] }, { x: 0, y: 0, zoom: 1 });
    const rows = [['Libre', 100, -200, null], ['Tableau', -500, -200, null, complete]];
    await board.expectContents(rows);
    await page.mouse.click(...await board.point({ x: 180, y: -120 }));
    await page.keyboard.press('Control+d');
    const once = byName([...rows, ['Libre', 128, -172, null]]);
    await board.expectContents(once);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+d');
    const twice = byName([...once, ...shifted(once, 28)]);
    await board.expectContents(twice);
    const { objects } = await (await page.request.get(`/api/boards/${board.id}`)).json();
    const comment = await page.request.post(`/api/boards/${board.id}/comments`, { headers: board.headers,
      data: { text: 'À relire', objectId: objects.find(object => object.type === 'table' && object.x === -472).id } });
    expect(comment.status()).toBe(201);
    await board.undo();
    await expect(page.getByText('Un objet copié sert depuis à un lien, un commentaire ou un affichage partagé. La copie a été conservée.')).toBeVisible();
    await board.expectContents(twice);
    await board.undo();
    await board.expectContents(byName([...rows, ...shifted(once, 28)]));
  });

  test('un serveur ancien garde sa consigne et duplique encore les tableaux seuls', async ({ page }) => {
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      const server = socket.connectToServer();
      server.onMessage(wire => {
        const message = JSON.parse(String(wire));
        socket.send(message.type === 'snapshot' ? JSON.stringify({ ...message, tableLayouts: undefined }) : wire);
      });
    });
    const table = typedTable(-400, -200, 440, 220);
    const board = await setup(page, { objects: [table.object, item('sticky', 'Libre', 100, -200, 160, 160)], tables: [table] }, { x: 0, y: 0, zoom: 1 });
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
    const board = await setup(page, { objects: [zone, table.object], tables: [table] }, { x: 0, y: 0, zoom: 1 });
    const rows = [['Suivi', -170, -250, null], ['Tableau', -150, -210, 'Suivi', complete]];
    await chooseContextCommand(await board.openMenu({ x: 0, y: 20 }), 'Dupliquer');
    await board.expectContents(byName([...rows, ...shifted(rows, 28)]));
    await board.undo();
    await board.expectContents(rows);
  });
});
