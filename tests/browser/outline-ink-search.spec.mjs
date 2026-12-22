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
  const outline = page.getByRole('complementary', { name: 'Rechercher', ...exact });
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
    const transparent = item('text', 'Encre invisible', 950, { textColor: 'rgba(255,0,0,0)' });
    const transparentModern = item('text', 'Encre invisible moderne', 1200, { textColor: 'rgb(255 0 0 / 0%)' });
    const textFormats = [rich(mixed, [{ start: 0, end: 5, color: '#ff0000' }, { start: 11, end: 16, color: '#ff0000' }]),
      rich(full, [{ start: 0, end: full.text.length, color: '#ff0000' }])];
    const imported = await page.request.post('/api/boards/import', { headers: { 'X-MonApp-Account': user.id, 'X-MonApp-Native-Archive-Shape-Labels': '1' }, data: {
      format: 'canevif-board', version: 2, name: 'Recherche des encres', scene: { objects: [mixed, full, paragraph, plain, hidden, blank, line, transparent, transparentModern], textFormats },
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
    await expect(option('rgba(255,0,0,0)')).toHaveCount(0);
    await expect(option('rgb(255 0 0 / 0%)')).toHaveCount(0);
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
    const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', ...exact });
    await bar.getByRole('button', { name: 'Arrière-plan du texte', ...exact }).click();
    await bar.getByRole('button', { name: 'Appliquer la couleur Menthe', ...exact }).click();
    await reader.bringToFront();
    await expect(option('#29263d')).toHaveCount(1);
    await expect(option('#f2f6fc')).toHaveCount(0);
    expect((await page.request.delete(`/api/boards/${source.id}/share?email=${encodeURIComponent(email)}`)).ok()).toBe(true);
    await expect(option('#bbaacc')).toHaveCount(0, { timeout: 20_000 });
  } finally { await context.close(); }
});

test('color catalogue remains bounded and the exact color can be selected beyond the first page', async ({ page }) => {
  await registerByApi(page, 'Anne Catalogue couleurs');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const notes = Array.from({ length: 3 }, (_, index) => item('sticky', 'A'.repeat(100), index * 240));
  const colorAt = index => `#${(0x110000 + index).toString(16).padStart(6, '0')}`;
  const textFormats = notes.map((note, index) => rich(note, Array.from({ length: 100 }, (_, i) => ({
    start: i, end: i + 1, color: colorAt(index * 100 + i),
  }))));
  const imported = await page.request.post('/api/boards/import', { headers: { 'X-MonApp-Account': user.id }, data: {
    format: 'canevif-board', version: 2, name: 'Catalogue', scene: { objects: notes, textFormats },
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const outline = await openSearch(page, board.id);
  const ink = outline.getByRole('combobox', { name: 'Couleur du texte', ...exact });
  await expect(ink.locator('option')).toHaveCount(202);
  const color = colorAt(299);
  await expect(ink.locator(`option[value="${color}"]`)).toHaveCount(0);
  await ink.selectOption('action:manual');
  const input = outline.getByRole('textbox', { name: 'Couleur exacte', ...exact });
  await expect(input).toBeFocused();
  await input.fill(color);
  await expect(ink.locator(`option[value="${color}"]`)).toHaveText(`${color} · 1`);
  await expect(outline.locator('.outline-list li')).toHaveCount(1);
  await ink.selectOption(color);
  await expect(input).toHaveCount(0);
  await expect(ink).toHaveValue(color);
  await expect(ink.locator('option')).toHaveCount(202);
});

test('plain replacement skips rich labels and searches actual table cells', async ({ page }) => {
  await registerByApi(page, 'Anne Remplacement');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const plain = item('sticky', 'A remplacer', -240, { textColor: '#ff0000' });
  const styled = item('sticky', 'A remplacer', 0);
  const grid = item('table', 'monapp-table/1\n[["Valeur"],["Autre"]]', 240);
  const imported = await page.request.post('/api/boards/import', { headers: { 'X-MonApp-Account': user.id }, data: {
    format: 'canevif-board', version: 2, name: 'Remplacement', scene: { objects: [plain, styled, grid], textFormats: [rich(styled, [
      { start: 0, end: styled.text.length, color: '#ff0000' },
    ])] },
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const outline = await openSearch(page, board.id);
  const query = outline.getByRole('searchbox', { name: 'Rechercher un objet' });
  await query.fill('monapp-table/1');
  await expect(outline.locator('.outline-list li')).toHaveCount(0);
  await query.fill('A remplacer');
  await outline.getByRole('combobox', { name: 'Couleur du texte', ...exact }).selectOption('#ff0000');
  await expect(outline.locator('.outline-list li')).toHaveCount(2);
  await button(outline, 'Remplacer du texte').click();
  await outline.getByRole('textbox', { name: 'Remplacer par', ...exact }).fill('Corrigé');
  await expect(outline.getByText('1 résultat(s) en lecture seule.', exact)).toBeVisible();
  await button(outline, 'Tout remplacer').click();
  await expect(outline.locator('.outline-list li')).toHaveCount(1);
  const snapshot = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  await expect.poll(async () => (await snapshot()).find(object => object.id === plain.id).text).toBe('Corrigé');
  expect((await snapshot()).find(object => object.id === styled.id).text).toBe(styled.text);
});
