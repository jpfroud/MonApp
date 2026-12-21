import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi } from './support.mjs';

test('a reader filters native text and shapes by their effective last editor', async ({ browser, page, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const sockets = [];
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Jules'), registerByApi(reader, 'Camille')]);
    const item = (type, text, x) => ({ id: randomUUID(), type, text, x, y: 0, w: 180, h: 140 });
    const paragraph = item('text', 'Paragraphe original', 0);
    const rectangle = item('rect', 'Rectangle colore', 220);
    const ellipse = item('ellipse', 'Ellipse originale', 440);
    const note = item('sticky', 'Note originale', 660);
    const imported = item('text', 'Paragraphe importe', 880);
    const response = await page.request.post('/api/boards/import', { data: { name: 'Recherche', objects: [paragraph, rectangle, ellipse, note, imported] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
    const live = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    sockets.push(live);
    await live.open;
    const { draftScope } = await live.next(frame => frame.type === 'snapshot');
    async function update(object, patch) {
      const op = { id: randomUUID(), kind: 'update', objectId: object.id, patch };
      live.send({ type: 'op', draftScope, op });
      const result = await live.next(frame => frame.op?.id === op.id || frame.opId === op.id);
      expect(result.type, result.message).toBe('op');
    }
    await update(paragraph, { text: 'Paragraphe revise' });
    await update(rectangle, { fill: '#ff0000' });
    await update(note, { text: 'Note revisee' });
    await reader.goto(`/?board=${board.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.bringToFront();
    await reader.getByTestId('board-canvas').press('ControlOrMeta+f');
    const panel = reader.getByRole('complementary', { name: 'Plan du tableau', exact: true });
    await panel.getByRole('button', { name: 'Filtres', exact: true }).click();
    const editor = panel.getByRole('combobox', { name: 'Dernier \u00e9diteur', exact: true });
    const type = panel.getByRole('combobox', { name: 'Type d\u2019objet' });
    const rows = panel.locator('.outline-list li');
    await editor.selectOption({ label: 'Jules \u00b7 3' });
    await expect(rows).toHaveCount(3);
    await type.selectOption('text');
    await expect(editor.locator('option:checked')).toHaveText('Jules \u00b7 1');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('Paragraphe revise');
    await editor.selectOption({ label: 'Attribution indisponible \u00b7 1' });
    await expect(rows).toContainText(imported.text);
    await type.selectOption('ellipse');
    await expect(rows).toContainText(ellipse.text);
    await update(ellipse, { stroke: '#112233' });
    await expect(rows).toHaveCount(0);
    await editor.selectOption({ label: 'Jules \u00b7 1' });
    await expect(rows).toContainText(ellipse.text);
    await type.selectOption('rect');
    await expect(editor.locator('option:checked')).toHaveText('Jules \u00b7 1');
    await expect(rows).toContainText(rectangle.text);
    await type.selectOption('sticky');
    await expect(rows).toContainText('Note revisee');
  } finally {
    await Promise.all(sockets.map(socket => socket.close()));
    await context.close();
  }
});
