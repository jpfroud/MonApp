import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi, searchChoice } from './support.mjs';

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
    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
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
    const panel = reader.getByRole('complementary', { name: 'Rechercher', exact: true });
    const jules = searchChoice(panel, 'Dernière modification par', 'Jules');
    const unknown = searchChoice(panel, 'Dernière modification par', 'Attribution indisponible');
    const type = name => searchChoice(panel, 'Type', name);
    const rows = panel.locator('.outline-list li');
    await expect(jules).toHaveAccessibleName('Jules, 3 objets');
    await jules.click();
    await expect(rows).toHaveCount(3);
    await type('Textes').click();
    await expect(jules).toHaveAccessibleName('Jules, 1 objet');
    await expect(jules).toHaveAttribute('aria-pressed', 'true');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('Paragraphe revise');
    await expect(unknown).toHaveAccessibleName('Attribution indisponible, 1 objet');
    await unknown.click();
    await expect(rows).toContainText(imported.text);
    // Rectangles et ellipses forment une seule famille.
    await type('Formes').click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(ellipse.text);
    await expect(jules).toHaveAccessibleName('Jules, 1 objet');
    await update(ellipse, { stroke: '#112233' });
    await expect(rows).toHaveCount(0);
    await expect(unknown).toHaveAccessibleName('Attribution indisponible, 0 objet');
    await expect(jules).toHaveAccessibleName('Jules, 2 objets');
    await jules.click();
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: ellipse.text })).toHaveCount(1);
    await expect(rows.filter({ hasText: rectangle.text })).toHaveCount(1);
    await type('Post-it').click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('Note revisee');
  } finally {
    await Promise.all(sockets.map(socket => socket.close()));
    await context.close();
  }
});
