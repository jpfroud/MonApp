import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, redoReady, registerByApi, undoReady } from './support.mjs';

export const names = ['Un', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept'];

/** Sept post-it rangés sur trois colonnes, dans une grille qui tient à l’écran. */
export async function gridBoard(page, { x, y, w, size, fills = {} }) {
  await registerByApi(page, 'Camille');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const messages = [];
  page.on('websocket', socket => socket.on('framereceived', ({ payload }) => messages.push(String(payload))));
  const notes = names.map((text, index) => ({ id: randomUUID(), type: 'sticky', text, x: index * 200 - 700, y: 0, w: size, h: size,
    ...(fills[text] && { fill: fills[text] }) }));
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Grille de recette', objects: notes } })).json();
  const path = `/api/boards/${board.id}`;
  const read = async () => {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    return response.json();
  };
  const { draftScope, revision, objects } = await read();
  const made = await page.request.post(path + '/grid-areas', { headers: { 'X-MonApp-Account': user.id }, data: {
    id: randomUUID(), draftScope, observedRevision: revision,
    areas: [{ id: randomUUID(), expected: null, next: { x, y, w, text: 'Idées', noteIds: notes.map(note => note.id) } }],
    notes: notes.map(({ id }) => { const note = objects.find(object => object.id === id);
      return { id, expected: { x: note.x, y: note.y, w: note.w, h: note.h, parentId: null } }; }),
  } });
  expect(made.status()).toBe(200);
  // Ordre des textes, et position de chacun : la grille est rangée si les post-it se suivent sans trou.
  const layout = async () => {
    const scene = new Map((await read()).objects.map(object => [object.id, object]));
    const grid = [...scene.values()].find(object => object.gridArea);
    return { height: grid.h, notes: grid.gridArea.noteIds.map(id => { const note = scene.get(id); return [note?.text, note?.x - grid.x, note?.y - grid.y]; }) };
  };
  const step = size + 24;
  const ordered = (...texts) => ({ height: 40 + Math.ceil(texts.length / 3) * step - 24,
    notes: texts.map((text, index) => [text, 20 + index % 3 * step, 20 + Math.floor(index / 3) * step]) });
  // Le serveur a rangé la grille, et la page a reçu sa réponse : le geste suivant porte sur ce qu’elle montre.
  const expectOrder = async (...texts) => {
    await expect.poll(layout).toEqual(ordered(...texts));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.locator('#connection-status')).toContainText('En direct');
  };
  const point = async text => {
    const [box, { objects: current }] = [await page.getByTestId('board-canvas').boundingBox(), await read()];
    const note = current.find(object => object.text === text);
    return [box.x + box.width / 2 + note.x + size / 2, box.y + box.height / 2 + note.y + size / 2];
  };
  /** Échap d’abord : dans une note déjà sélectionnée, le clic placerait le curseur dans son texte. */
  const select = async (...texts) => {
    await page.keyboard.press('Escape');
    for (const [index, text] of texts.entries()) {
      if (index) await page.keyboard.down('Shift');
      await page.mouse.click(...await point(text));
      if (index) await page.keyboard.up('Shift');
    }
  };
  const openMenu = async text => {
    await page.mouse.click(...await point(text), { button: 'right' });
    return page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  };
  const undo = async () => { await undoReady(page); await page.keyboard.press('Control+z'); };
  const redo = async () => { await redoReady(page); await page.keyboard.press('Control+y'); };
  /** Une deuxième personne, avec son propre compte et sa propre connexion. */
  const guest = async (request, baseURL, role = 'editor') => {
    const email = `${randomUUID()}@example.test`;
    expect((await request.post('/api/auth/register', { data: { name: 'Lou', email, password: `Qa-${randomUUID()}` } })).status()).toBe(201);
    await grantByApi(page, board.id, email, role);
    const cookie = (await request.storageState()).cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
    const live = connectBoard(baseURL, board.id, cookie);
    await live.open;
    const { draftScope: scope } = await live.next(message => message.type === 'snapshot');
    const operate = operation => {
      const id = randomUUID();
      live.send({ type: 'op', draftScope: scope, op: { id, ...operation } });
      return live.next(message => message.op?.id === id || message.opId === id);
    };
    /** Supprime un post-it et attend que la page le sache. */
    const remove = async text => {
      const answer = await operate({ kind: 'delete', objectId: (await find(text)).id });
      expect(answer.type).toBe('op');
      await expect.poll(() => messages.some(message => message.includes(answer.op.id))).toBe(true);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    return { close: () => live.close(), operate, remove };
  };
  const find = async text => (await read()).objects.find(object => object.text === text);
  return { id: board.id, path, user, read, find, expectOrder, point, select, openMenu, undo, redo, guest };
}
