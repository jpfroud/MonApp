import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi, slowReceipts, writeAs } from './support.mjs';

export const viewport = { width: 1300, height: 840 };
export const field = page => page.getByTestId('canvas-text-editor');
export const returned = page => page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
export const given = page => returned(page).getByRole('textbox', { name: 'Votre texte', exact: true });
export const bold = (text, start, end) => ({ version: 1, label: { basis: text, runs: [{ start, end, bold: true }] } });

/** Anne et Bruno, éditeurs du même tableau ; Bruno n’agit que par le serveur. */
export async function shared(page, browser, baseURL, objects, textFormats = []) {
  const network = await slowReceipts(page);
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const password = `Qa-${randomUUID()}`;
  const credentials = { email: await registerByApi(page, 'Anne Écrit', password), password };
  const context = await browser.newContext({ baseURL });
  const other = await context.newPage();
  const bruno = await registerByApi(other, 'Bruno Écrit');
  await other.goto('/');
  const items = objects.map(object => ({ id: randomUUID(), type: 'sticky', x: -100, y: -100, w: 200, h: 200, color: '#fff1aa', ...object }));
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const created = await page.request.post('/api/boards/import', { headers, data: { format: 'canevif-board', version: 2, name: 'Écrire à deux',
    scene: { objects: items, textFormats: textFormats.map((format, index) => ({ objectId: items[index].id, format })) } } });
  expect(created.status(), await created.text()).toBe(201);
  const { board: { id } } = await created.json();
  await grantByApi(page, id, bruno, 'editor');
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x = 0, y = 0) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const scene = async () => (await (await page.request.get('/api/boards/' + id)).json()).objects;
  return { id, credentials, items, at, scene, network, close: () => context.close(),
    text: async (index = 0) => (await scene()).find(object => object.id === items[index].id)?.text,
    write: body => writeAs(other, id, body),
    async open(x, y) {
      await page.mouse.dblclick(...at(x, y));
      await expect(field(page)).toBeFocused();
      await page.keyboard.press('ControlOrMeta+End');
    } };
}
