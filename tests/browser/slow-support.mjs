import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi, slowReceipts } from './support.mjs';

export const button = (where, name) => where.getByRole('button', { name, exact: true });
export const undoOf = page => button(page, 'Annuler (Ctrl+Z)');
export const redoOf = page => button(page, 'Rétablir (Ctrl+Maj+Z)');
/** Plus aucune écriture de cette page n’est en route. À lire après l’affichage de la dernière. */
export const everythingConfirmed = page => expect(page.locator('#connection-status')).toContainText('En direct');
export const viewport = { width: 1300, height: 840 };
const group = ['Gauche', 'Droite'];

/** Deux notes groupées, dont chaque écriture est un lot à confirmer, une note à part, et les objets en plus demandés. */
export async function openBoard(page, member, extra = [], textFormats = []) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const writes = [];
  // Vue annoncée par la page : créer une zone recentre légèrement le tableau.
  let view = { x: 0, y: 0, zoom: 1 };
  const receipts = await slowReceipts(page, message => {
    if (message.type === 'view') view = message.view;
    if (message.type.startsWith('op')) writes.push(message);
  });
  await registerByApi(page, 'Anne Réseau lent');
  const groupId = randomUUID();
  const note = (text, x, more) => ({ id: randomUUID(), type: 'sticky', text, x, y: 0, w: 120, h: 120, ...more });
  const [left, right, apart] = [note('Gauche', -300, { groupId }), note('Droite', -160, { groupId }), note('À part', 160, { fill: '#cbdcfa' })];
  const objects = [left, right, apart, ...extra];
  const created = await page.request.post('/api/boards/import', textFormats.length ? {
    headers: { 'X-MonApp-Account': (await (await page.request.get('/api/auth/me')).json()).user.id, 'X-MonApp-Native-Archive-Shape-Labels': '1' },
    data: { format: 'canevif-board', version: 2, name: 'Réponses lentes', scene: { objects, textFormats } },
  } : { data: { name: 'Réponses lentes', objects } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  if (member) await grantByApi(page, id, member, 'editor');
  await openAtStartView(page, id);
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + (x - view.x) * view.zoom, box.y + box.height / 2 + (y - view.y) * view.zoom];
  const read = async () => {
    const response = await page.request.get('/api/boards/' + id);
    expect(response.status()).toBe(200);
    return (await response.json()).objects;
  };
  const count = async () => (await read()).length;
  const noted = async (text, id) => (await read()).find(object => id ? object.id === id : object.text === text);
  const each = async field => {
    const objects = await read();
    return group.map(text => objects.find(object => object.text === text)[field] ?? null);
  };
  /** Déplacement du groupe depuis le départ. */
  const moved = async () => {
    const objects = await read();
    const [a, b] = group.map(text => objects.find(object => object.text === text));
    expect([b.x - right.x, b.y - right.y]).toEqual([a.x - left.x, a.y - left.y]);
    return [a.x - left.x, a.y - left.y];
  };
  /** Livre les réponses retenues, au fur et à mesure, jusqu’à l’état voulu. */
  const settle = (state, expected) => expect.poll(async () => { receipts.confirm(); return state(); }).toEqual(expected);
  const pick = async object => {
    await page.mouse.click(...at(object.x + 60, object.y + 90));
    await canvas.focus();
  };
  const step = async (key, expected) => {
    await canvas.press(key);
    await expect.poll(moved).toEqual(expected);
  };
  await pick(left);
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
  const drag = async (from, to) => {
    await page.mouse.move(...at(...from));
    await page.mouse.down();
    await page.mouse.move(...at(...to), { steps: 6 });
    await page.mouse.up();
  };
  return { id, apart, at, canvas, count, drag, each, left, moved, noted, pick, read, receipts, right, settle, step, writes };
}

/** Écriture d’un autre membre, depuis son compte mais sans passer par son écran, qui peut être en retard. */
export async function writeFrom(page, boardId, change) {
  await page.evaluate(({ boardId, change }) => new Promise((resolve, reject) => {
    const url = new URL(`/api/boards/${boardId}/live`, location.href);
    url.protocol = url.protocol.replace('http', 'ws');
    const socket = new WebSocket(url);
    const op = { id: crypto.randomUUID(), ...change };
    const timer = setTimeout(() => reject(new Error('Suppression sans réponse')), 5000);
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', draftScope: message.draftScope, op }));
      if (message.op?.id !== op.id && !message.operations?.some(entry => entry.op.id === op.id)) return;
      clearTimeout(timer);
      socket.close();
      resolve();
    });
  }), { boardId, change });
}
