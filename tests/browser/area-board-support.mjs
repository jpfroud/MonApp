import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { portableTableFields } from '../../server/table-field-data.mjs';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, openAtStartView, redoReady, registerByApi, undoReady } from './support.mjs';

export const canvas = page => page.getByTestId('board-canvas');
export const item = (type, text, x, y, w, h, fields = {}) => ({ id: randomUUID(), type, text, x, y, w, h, ...fields });
export const byName = rows => [...rows].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]);

/** Une zone en grille et ses post-it, rangés comme le serveur les rangerait. */
export function gridOf(text, x, y, w, texts, { size = 160, fields = {} } = {}) {
  const frame = item('frame', text, x, y, w, 1, fields);
  const notes = texts.map(name => item('sticky', name, 0, 0, size, size, { frameParentId: frame.id }));
  const { h, placements, ...box } = layoutGridArea(frame, notes);
  return { area: { objectId: frame.id, noteIds: notes.map(({ id }) => id) },
    objects: [{ ...frame, w: box.w, h }, ...notes.map((note, index) => ({ ...note, x: placements[index].x, y: placements[index].y }))] };
}

/** Une zone par son titre, telle que la page la tient : l’archive range à part ce qui fait d’elle une grille. */
export async function frameNamed(board, name) {
  const { objects, gridAreas } = await board.archive();
  const frame = objects.find(({ type, text }) => type === 'frame' && text === name);
  const grid = frame && gridAreas?.find(({ objectId }) => objectId === frame.id);
  return grid ? { ...frame, gridArea: { version: 1, noteIds: grid.noteIds } } : frame;
}

/** Une deuxième personne, avec son propre compte et sa propre connexion au tableau. */
export async function joinBoard(page, boardId, request, baseURL, role = 'editor', rich = false) {
  const email = `${randomUUID()}@example.test`;
  const registered = await request.post('/api/auth/register', { data: { name: 'Lou', email, password: `Qa-${randomUUID()}` } });
  expect(registered.status()).toBe(201);
  const { user } = await registered.json();
  await grantByApi(page, boardId, email, role);
  const cookie = (await request.storageState()).cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
  const live = connectBoard(baseURL, boardId, cookie, rich ? [['account', user.id], ['richText', '1']] : []);
  await live.open;
  const { draftScope, revision } = await live.next(message => message.type === 'snapshot');
  const operate = (operation, type = 'op') => {
    const id = randomUUID();
    live.send({ type, draftScope, op: { id, ...operation } });
    return live.next(message => message.op?.id === id || message.opId === id);
  };
  return { close: () => live.close(), operate, revision };
}

/** Un tableau importé avec ses zones, ses grilles, ses textes mis en forme et ses tableaux typés, ouvert à la vue demandée. */
export async function areaBoard(page, { objects, gridAreas = [], textFormats = [], tables = [] }, view) {
  await registerByApi(page, 'Camille');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Cell-Formats': '1' };
  const imported = await page.request.post('/api/boards/import', { headers, data: { format: 'canevif-board', version: 3, name: 'Zones de recette',
    scene: { objects, textFormats, ...portableTableFields(tables.map(({ object, fields, rowLayout }) => ({ objectId: object.id, fields, rowLayout }))),
      tableTextFormats: tables.flatMap(({ object, format }) => format ? [{ objectId: object.id, format }] : []), gridAreas } } });
  expect(imported.status(), await imported.text()).toBe(201);
  const { board } = await imported.json();
  // La vue que la page annonce aux autres : elle ne change que si la caméra bouge.
  let camera;
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const message = JSON.parse(String(payload));
    if (message.type === 'view') camera = message.view;
  }));
  await openAtStartView(page, board.id, view);

  const archive = async (id = board.id) => {
    const response = await page.request.get(`/api/boards/${id}/native-archive`, { headers: { ...headers, 'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Links': '1' } });
    expect(response.status()).toBe(200);
    return response.json();
  };
  /** Chaque objet par son nom, sa place et sa zone ; un tableau avec tout ce que son texte ne dit pas ; une grille avec son ordre. */
  const contents = async id => {
    const scene = await archive(id);
    const byId = new Map(scene.objects.map(object => [object.id, object]));
    const name = id => { const object = byId.get(id); return object ? object.type === 'table' ? 'Tableau' : object.cardMirrorOf ? 'Carte liée' : object.text : null; };
    const sidecar = (entries, id) => entries?.find(entry => entry.objectId === id);
    return byName(scene.objects.map(object => {
      const grid = sidecar(scene.gridAreas, object.id);
      return [name(object.id), Math.round(object.x), Math.round(object.y), name(object.frameParentId),
        ...(object.type === 'table' ? [{ fields: sidecar(scene.tableFields, object.id)?.fields.map(({ kind }) => kind), formulas: sidecar(scene.tableFormulas, object.id)?.formulaFields.length,
          rows: sidecar(scene.tableRowLayouts, object.id)?.rowLayout.ids.length, format: sidecar(scene.tableTextFormats, object.id)?.format.cells.map(cell => cell.format) }] : []),
        ...(grid ? [grid.noteIds.map(name)] : [])];
    }));
  };
  const point = async ({ x, y }) => {
    const box = await canvas(page).boundingBox();
    return [box.x + box.width / 2 + (x - view.x) * view.zoom, box.y + box.height / 2 + (y - view.y) * view.zoom];
  };
  /** Les pixels d’un morceau du tableau, pour comparer deux dessins. */
  const pixels = async ({ x, y, w, h }) => {
    const corner = await point({ x, y });
    return canvas(page).evaluate((surface, [left, top, width, height]) => {
      const box = surface.getBoundingClientRect();
      const scale = surface.width / box.width;
      return surface.getContext('2d').getImageData(Math.round((left - box.x) * scale), Math.round((top - box.y) * scale), width * scale, height * scale).data.join();
    }, [...corner, w * view.zoom, h * view.zoom]);
  };
  /** Échap d’abord : dans un post-it déjà choisi, le clic placerait le curseur dans son texte. */
  const select = async (...places) => {
    await page.keyboard.press('Escape');
    for (const [index, place] of places.entries()) {
      if (index) await page.keyboard.down('Shift');
      await page.mouse.click(...await point(place));
      if (index) await page.keyboard.up('Shift');
    }
  };
  const undo = async () => { await undoReady(page); await page.keyboard.press('Control+z'); };
  const redo = async () => { await redoReady(page); await page.keyboard.press('Control+y'); };
  const openMenu = async place => {
    await page.mouse.click(...await point(place), { button: 'right' });
    return page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  };
  // Le serveur a ces objets, et la page a reçu sa réponse : le geste suivant porte sur ce qu’elle montre.
  const expectContents = async expected => {
    await expect.poll(() => contents()).toEqual(byName(expected));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.locator('#connection-status')).toContainText('En direct');
  };
  /** Une deuxième personne ; chaque geste est fait quand le serveur l’a accepté. */
  const guest = async (request, baseURL) => {
    const { close, operate } = await joinBoard(page, board.id, request, baseURL);
    const change = async operation => expect((await operate(operation)).type, 'Le geste de l’autre personne est accepté.').toBe('op');
    return { close, change };
  };
  return { id: board.id, headers, archive, contents, point, pixels, select, undo, redo, openMenu, camera: () => camera, expectContents, guest };
}

/** Un serveur d’avant : sa première réponse n’annonce pas ces possibilités. */
export async function olderServer(page, ...flags) {
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    server.onMessage(wire => {
      const message = JSON.parse(String(wire));
      socket.send(message.type === 'snapshot' ? JSON.stringify({ ...message, ...Object.fromEntries(flags.map(flag => [flag, undefined])) }) : wire);
    });
  });
}
