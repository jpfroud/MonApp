import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

test('the Plan filters visible note fills for a reader and follows a confirmed recolor', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let live;
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Jules couleur'), registerByApi(reader, 'Camille lecture')]);
    const object = (text, x, patch = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y: 0, w: 230, h: 130, ...patch });
    const first = object('Atelier budget', 0, { fill: '#FF0000FF', color: '#0000ff', tags: ['Prioritaire'] });
    const second = object('Atelier écoute', 250, { color: '#f00' });
    const third = object('Idée libre', 500);
    const shape = object('Atelier hors post-it', 750, { type: 'rect', fill: '#ff0000' });
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Recherche des notes', objects: [first, second, third, shape] } });
    expect(imported.status()).toBe(201);
    const { board, revision: importedRevision } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    await reader.goto(`/?board=${board.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.bringToFront();
    await canvas(reader).press('ControlOrMeta+f');
    const outline = reader.getByRole('complementary', { name: 'Plan du tableau', exact: true });
    await button(outline, 'Filtres').click();
    const color = outline.getByRole('combobox', { name: 'Couleur du post-it', exact: true });
    await expect(color.locator('option[value="#ff0000"]')).toHaveText('#ff0000 · 2');
    await expect(color.locator('option[value="#fff1a5"]')).toHaveText('Jaune · 1');
    await color.selectOption('#ff0000');
    const rows = outline.locator('.outline-list li');
    await expect(rows).toHaveCount(2);
    await expect(outline.getByText('Atelier hors post-it', { exact: true })).toHaveCount(0);
    await outline.getByRole('searchbox', { name: 'Rechercher un objet' }).fill('atelier');
    const tag = outline.getByRole('textbox', { name: 'Étiquette exacte', exact: true });
    await tag.fill('prioritaire');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(first.text);
    await tag.clear();
    await expect(rows).toHaveCount(2);

    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
    expect(session).toBeTruthy();
    live = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    await live.open;
    const { draftScope, revision } = await live.next(frame => frame.type === 'snapshot');
    if (importedRevision !== undefined) expect(revision).toBe(importedRevision);
    const op = { id: randomUUID(), kind: 'update', objectId: first.id, patch: { fill: '#cbdcfa' } };
    live.send({ type: 'op', draftScope, op });
    expect((await live.next(frame => frame.op?.id === op.id || frame.opId === op.id)).revision).toBe(revision + 1);
    await expect(color.locator('option[value="#ff0000"]')).toHaveText('#ff0000 · 1');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(second.text);
    await color.selectOption('#cbdcfa');
    await expect(rows.first()).toContainText(first.text);
    expect((await (await reader.request.get(`/api/boards/${board.id}`)).json()).revision).toBe(revision + 1);
  } finally { await Promise.all([live?.close(), context.close()]); }
});

function canvas(page) { return page.getByTestId('board-canvas'); }
