// Deux personnes sur un même tableau : Anne agit et annule dans sa page, Bruno écrit de son côté.
import { randomUUID } from 'node:crypto';
import { facilitateByApi, grantByApi, openAtStartView, redoReady, registerByApi, undoReady, writeAs } from './support.mjs';

export const item = (type, x, y, w, h, fields) => ({ id: randomUUID(), type, x, y, w, h, text: '', color: '#fff1a5', ...fields });

export async function pair({ page, browser, baseURL }, objects) {
  await registerByApi(page, 'Anne Annule');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'À deux', objects } })).json();
  const context = await browser.newContext({ baseURL });
  const bruno = await context.newPage();
  await grantByApi(page, board.id, await registerByApi(bruno, 'Bruno Écrit'), 'editor');
  await openAtStartView(page, board.id);
  await bruno.goto('/');
  const box = await page.getByTestId('board-canvas').boundingBox();
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  /** Bruno écrit, et la page d’Anne l’a reçu. */
  const write = async body => {
    await writeAs(bruno, board.id, body);
    await page.waitForTimeout(300);
  };
  /** Bruno anime aussi, dans la page du tableau. */
  const colleague = async () => {
    await facilitateByApi(page, board.id, bruno);
    await openAtStartView(bruno, board.id, undefined, page);
    return bruno;
  };
  return { read, write, colleague, at: (x, y = 0) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y], close: () => context.close(),
    undo: async () => { await undoReady(page); await page.keyboard.press('Control+z'); }, redo: async () => { await redoReady(page); await page.keyboard.press('Control+Shift+z'); } };
}
