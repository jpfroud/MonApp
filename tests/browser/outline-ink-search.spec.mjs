import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi } from './support.mjs';

const exact = { exact: true };
const button = (where, name) => where.getByRole('button', { name, ...exact });

function item(type, text, x, patch = {}) {
  return { id: randomUUID(), type, text, x, y: 0, w: 200, h: 130, ...patch };
}
function rich(object, runs) {
  return { objectId: object.id, format: { version: 1, label: { basis: object.text, runs } } };
}

async function openSearch(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.bringToFront();
  await page.getByTestId('board-canvas').press('ControlOrMeta+f');
  const outline = page.getByRole('complementary', { name: 'Plan du tableau', ...exact });
  await button(outline, 'Filtres').click();
  await outline.getByRole('combobox', { name: 'Partie colorée', ...exact }).selectOption('ink');
  return outline;
}

test('text color search counts visible rich ranges once, inherited ink and confirmed changes', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let live;
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Encre'), registerByApi(reader, 'Lecture Encre')]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const mixed = item('sticky', 'Rouge Bleu Rouge', -620, { textColor: '#112233' });
    const full = item('rect', 'Rouge complet', -400, { textColor: '#232323' });
    const paragraph = item('text', 'Paragraphe', -180, { textColor: '#0000ff' });
    const plain = item('sticky', 'Sans couleur explicite', 40);
    const hidden = item('frame', 'Masqué', 270, { textColor: '#00ff00', frameTitleHidden: true });
    const blank = item('text', '   ', 500, { textColor: '#00ff00' });
    const line = item('line', 'Liaison', 730, { textColor: '#123456' });
    const textFormats = [rich(mixed, [{ start: 0, end: 5, color: '#ff0000' }, { start: 11, end: 16, color: '#ff0000' }]),
      rich(full, [{ start: 0, end: full.text.length, color: '#ff0000' }])];
    const imported = await page.request.post('/api/boards/import', { headers: { 'X-MonApp-Account': user.id, 'X-MonApp-Native-Archive-Shape-Labels': '1' }, data: {
      format: 'canevif-board', version: 2, name: 'Recherche des encres', scene: { objects: [mixed, full, paragraph, plain, hidden, blank, line], textFormats },
    } });
    expect(imported.status(), await imported.text()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    const outline = await openSearch(reader, board.id);
    const ink = outline.getByRole('combobox', { name: 'Couleur du texte', ...exact });
    const option = color => ink.locator(`option[value="${color}"]`);
    const rows = outline.locator('.outline-list li');
    await expect(option('#ff0000')).toHaveText('#ff0000 · 2');
    await expect(option('#112233')).toHaveText('#112233 · 1');
    await expect(option('#232323')).toHaveCount(0);
    await expect(option('#00ff00')).toHaveCount(0);
    await expect(option('#29263d')).toHaveCount(1);
    await expect(option('#123456')).toHaveText('#123456 · 1');
    await ink.selectOption('#ff0000');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: full.text })).toHaveCount(1);
    await button(outline, 'Filtres').click();
    await expect(rows).toHaveCount(2);
    await expect(outline.getByRole('list', { name: 'Filtres actifs', ...exact })).toContainText('Texte #ff0000');
    await button(outline, 'Filtres').click();
    const type = outline.getByRole('combobox', { name: 'Type d’objet', ...exact });
    await type.selectOption('text');
    await expect(rows).toHaveCount(0);
    await ink.selectOption('#0000ff');
    await expect(rows.first()).toContainText(paragraph.text);
    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
    live = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    await live.open;
    const { draftScope, revision } = await live.next(frame => frame.type === 'snapshot');
    const op = { id: randomUUID(), kind: 'update', objectId: paragraph.id, patch: { textColor: '#00aa88' } };
    live.send({ type: 'op', draftScope, op });
    expect((await live.next(frame => frame.op?.id === op.id || frame.opId === op.id)).revision).toBe(revision + 1);
    await expect(option('#0000ff')).toHaveText('#0000ff · 0');
    await expect(rows).toHaveCount(0);
    await ink.selectOption('#00aa88');
    await expect(rows.first()).toContainText(paragraph.text);
  } finally { await Promise.all([live?.close(), context.close()]); }
});

test('linked rich ink and inherited paragraph ink follow their current permissions and backgrounds', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Encre liée'), registerByApi(reader, 'Lecture Encre liée')]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-MonApp-Account': user.id };
    const original = item('sticky', 'Source en couleur', 0);
    const sourceResponse = await page.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version: 2, name: 'Source', scene: { objects: [original], textFormats: [rich(original, [
        { start: 0, end: original.text.length, color: '#bbaacc' },
      ])] },
    } });
    expect(sourceResponse.status()).toBe(201);
    const { board: source } = await sourceResponse.json();
    const label = item('text', 'Encre héritée', -240);
    const targetResponse = await page.request.post('/api/boards/import', { headers, data: { name: 'Destination', objects: [label] } });
    expect(targetResponse.status()).toBe(201);
    const { board: target, draftScope } = await targetResponse.json();
    const targetPath = `/api/boards/${target.id}`;
    const snapshot = await (await page.request.get(targetPath)).json();
    const scope = draftScope ?? snapshot.draftScope;
    await grantByApi(page, target.id, email, 'viewer');
    await grantByApi(page, source.id, email, 'viewer');
    const copied = await page.request.post(`${targetPath}/synced-copies`, { headers, data: {
      id: randomUUID(), draftScope: scope, sourceBoardId: source.id, sourceObjectId: original.id, x: 220, y: 0,
    } });
    expect(copied.status()).toBe(201);
    const outline = await openSearch(reader, target.id);
    const ink = outline.getByRole('combobox', { name: 'Couleur du texte', ...exact });
    const option = color => ink.locator(`option[value="${color}"]`);
    await expect(option('#bbaacc')).toHaveText('#bbaacc · 1');
    await expect(option('#29263d')).toHaveCount(1);
    expect((await page.request.patch(`${targetPath}/appearance`, { headers, data: { background: 'night', draftScope: scope } })).ok()).toBe(true);
    await expect(option('#f2f6fc')).toHaveCount(1);
    await expect(option('#29263d')).toHaveCount(0);
    await page.goto(`/?board=${target.id}#object=${label.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.bringToFront();
    await page.getByRole('combobox', { name: 'Arrière-plan du texte', ...exact }).selectOption('#bde9e1');
    await reader.bringToFront();
    await expect(option('#29263d')).toHaveCount(1);
    await expect(option('#f2f6fc')).toHaveCount(0);
    expect((await page.request.delete(`/api/boards/${source.id}/share?email=${encodeURIComponent(email)}`)).ok()).toBe(true);
    await expect(option('#bbaacc')).toHaveCount(0, { timeout: 20_000 });
  } finally { await context.close(); }
});
