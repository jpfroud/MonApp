import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi, showObjectProperties, showSelectionProperties } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

test('the Plan filters visible note fills for a reader and follows a confirmed recolor', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let live;
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Jules couleur'), registerByApi(reader, 'Camille lecture')]);
    const object = (text, x, patch = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y: 0, w: 230, h: 130, ...patch });
    const first = object('Atelier budget', 0, { fill: '#FF0000FF', color: '#0000ff', tags: ['Prioritaire'] });
    const second = object('Atelier écoute', 250, { color: '#f00', tags: ['À discuter'] });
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
    const outline = reader.getByRole('complementary', { name: 'Rechercher', exact: true });
    await button(outline, 'Filtres').click();
    const types = outline.getByRole('combobox', { name: 'Type d’objet' });
    const tags = outline.getByRole('combobox', { name: 'Étiquette', exact: true });
    await expect(types.locator('option[value="sticky"]')).toHaveText('Note · 3');
    await expect(tags.locator('option[value="tag:prioritaire"]')).toHaveText('Prioritaire · 1');
    await expect(tags.locator('option[value="tag:à discuter"]')).toHaveText('À discuter · 1');
    const allFills = outline.getByRole('combobox', { name: 'Couleur de remplissage', exact: true });
    await expect(allFills.locator('option[value="#ff0000"]')).toHaveText('#ff0000 · 3');
    await allFills.selectOption('#ff0000');
    await expect(outline.locator('.outline-list li')).toHaveCount(3);
    await outline.getByRole('combobox', { name: 'Type d’objet' }).selectOption('sticky');
    const color = outline.getByRole('combobox', { name: 'Couleur du post-it', exact: true });
    await expect(color.locator('option[value="#ff0000"]')).toHaveText('#ff0000 · 2');
    await expect(color.locator('option[value="#fff1a5"]')).toHaveText('Jaune · 1');
    await expect(color).toHaveValue('#ff0000');
    const rows = outline.locator('.outline-list li');
    await expect(rows).toHaveCount(2);
    await expect(outline.getByText('Atelier hors post-it', { exact: true })).toHaveCount(0);
    await outline.getByRole('searchbox', { name: 'Rechercher un objet' }).fill('atelier');
    await tags.selectOption('tag:prioritaire');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(first.text);
    await tags.selectOption('');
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
    await expect(tags.locator('option[value="tag:prioritaire"]')).toHaveText('Prioritaire · 1');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(second.text);
    await color.selectOption('#cbdcfa');
    await expect(rows.first()).toContainText(first.text);
    expect((await (await reader.request.get(`/api/boards/${board.id}`)).json()).revision).toBe(revision + 1);
  } finally { await Promise.all([live?.close(), context.close()]); }
});

test('fill search counts native notes and shapes by their visible fill and keeps compatible filters', async ({ page }) => {
  await registerByApi(page, 'Canevas et couleurs');
  const object = (type, text, x, patch = {}) => ({ id: randomUUID(), type, text, x, y: -70, w: 105, h: 95, ...patch });
  const note = object('sticky', 'Atelier note rouge', -360, { fill: '#FF0000FF', color: '#0000ff', tags: ['Prioritaire'] });
  const another = object('sticky', 'Atelier autre note', -230, { color: '#f00' });
  const polygon = object('rect', 'Atelier polygone', -100, { shape: 'hexagon', fill: '#f00' });
  const rectangle = object('rect', 'Atelier rectangle blanc', 30, { color: '#ff0000' });
  const ellipse = object('ellipse', 'Atelier ellipse blanche', 160, { fill: '#FFFFFFFF', stroke: '#ff0000' });
  const text = object('text', 'Atelier texte rouge', 290, { color: '#ff0000' });
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Couleurs de remplissage', objects: [note, another, polygon, rectangle, ellipse, text] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const before = await (await page.request.get(`/api/boards/${board.id}`)).json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await canvas(page).press('ControlOrMeta+f');
  const outline = page.getByRole('complementary', { name: 'Rechercher', exact: true });
  const filters = button(outline, 'Filtres');
  await filters.click();
  const type = outline.getByRole('combobox', { name: 'Type d’objet' });
  const fill = outline.getByRole('combobox', { name: 'Couleur de remplissage', exact: true });
  const noteFill = outline.getByRole('combobox', { name: 'Couleur du post-it', exact: true });
  const rows = outline.locator('.outline-list li');
  await expect(fill).toBeVisible();
  await expect(fill.locator('option[value="#ff0000"]')).toHaveText('#ff0000 · 3');
  await expect(fill.locator('option[value="#ffffff"]')).toHaveText('Blanc · 2');
  await fill.selectOption('#ff0000');
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: polygon.text })).toHaveCount(1);
  await expect(rows.filter({ hasText: text.text })).toHaveCount(0);
  await outline.getByRole('searchbox', { name: 'Rechercher un objet' }).fill('atelier');
  await outline.getByRole('combobox', { name: 'Étiquette', exact: true }).selectOption('manual');
  await outline.getByRole('textbox', { name: 'Étiquette exacte', exact: true }).fill('prioritaire');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(note.text);
  await outline.getByRole('textbox', { name: 'Étiquette exacte', exact: true }).clear();
  await type.selectOption('rect');
  await expect(fill).toHaveValue('#ff0000');
  await expect(fill.locator('option[value="#ff0000"]')).toHaveText('#ff0000 · 1');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(polygon.text);
  await type.selectOption('ellipse');
  await expect(fill).toHaveValue('#ff0000');
  await expect(fill.locator('option[value="#ff0000"]')).toHaveText('#ff0000 · 0');
  await expect(rows).toHaveCount(0);
  await fill.selectOption('#ffffff');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(ellipse.text);
  await type.selectOption('all');
  await expect(fill).toHaveValue('#ffffff');
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: rectangle.text })).toHaveCount(1);
  await expect(rows.filter({ hasText: ellipse.text })).toHaveCount(1);
  await button(outline, 'Sélectionner les résultats').click();
  await showSelectionProperties(page);
  await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true }).getByText('2 objets', { exact: true })).toBeVisible();
  await canvas(page).press('ControlOrMeta+f');
  if (!await fill.isVisible()) await button(outline, 'Filtres').click();
  await type.selectOption('sticky');
  await expect(noteFill).toHaveValue('#ffffff');
  await expect(noteFill.locator('option[value="#ffffff"]')).toHaveText('Blanc · 0');
  await expect(rows).toHaveCount(0);
  await type.selectOption('text');
  await expect(fill).toHaveCount(0);
  await expect(noteFill).toHaveCount(0);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(text.text);
  await type.selectOption('all');
  await expect(fill).toHaveValue('');
  await fill.selectOption('#ffffff');
  await filters.click();
  await expect(outline.getByRole('list', { name: 'Filtres actifs' })).toContainText('Couleur Blanc');
  await button(outline, 'Effacer les filtres').click();
  await expect(outline.getByRole('searchbox', { name: 'Rechercher un objet' })).toHaveValue('atelier');
  await expect(rows).toHaveCount(6);
  const after = await (await page.request.get(`/api/boards/${board.id}`)).json();
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
});

test('tag choices count visible objects case insensitively and retain a selected tag after a remote removal', async ({ page, baseURL }) => {
  await registerByApi(page, 'Recherche par étiquette');
  const first = { id: randomUUID(), type: 'sticky', text: 'Première idée', x: -180, y: -50, w: 150, h: 150, tags: ['À valider', 'Budget'] };
  const second = { ...first, id: randomUUID(), text: 'Deuxième idée', x: 30, tags: ['à VALIDER'] };
  const shape = { id: randomUUID(), type: 'rect', x: 250, y: -50, w: 150, h: 150, text: 'Rectangle' };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Compte des étiquettes', objects: [first, second, shape] } });
  expect(imported.status()).toBe(201);
  const { board, revision: importedRevision } = await imported.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await canvas(page).press('ControlOrMeta+f');
  const outline = page.getByRole('complementary', { name: 'Rechercher', exact: true });
  await button(outline, 'Filtres').click();
  const type = outline.getByRole('combobox', { name: 'Type d’objet' });
  const tags = outline.getByRole('combobox', { name: 'Étiquette', exact: true });
  const selected = tags.locator('option[value="tag:à valider"]');
  const rows = outline.locator('.outline-list li');
  await expect(selected).toHaveText('À valider · 2');
  await tags.selectOption('tag:à valider');
  await expect(rows).toHaveCount(2);
  await type.selectOption('rect');
  await expect(selected).toHaveText('À valider · 0');
  await expect(rows).toHaveCount(0);
  await type.selectOption('sticky');
  await expect(selected).toHaveText('À valider · 2');
  await expect(rows).toHaveCount(2);
  const session = (await page.context().cookies()).find(cookie => cookie.name === 'monapp_session');
  const live = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
  try {
    await live.open;
    const { draftScope, revision } = await live.next(frame => frame.type === 'snapshot');
    if (importedRevision !== undefined) expect(revision).toBe(importedRevision);
    for (const [index, object] of [first, second].entries()) {
      const op = { id: randomUUID(), kind: 'update', objectId: object.id, expectedTags: object.tags, patch: { tags: object.tags.filter(label => label === 'Budget') } };
      live.send({ type: 'op', draftScope, op });
      expect((await live.next(frame => frame.op?.id === op.id || frame.opId === op.id)).revision).toBe(revision + index + 1);
      await expect(selected).toHaveText(new RegExp(`· ${1 - index}$`));
      await expect(rows).toHaveCount(1 - index);
    }
    await expect(selected).toHaveText('À valider · 0');
    await expect(tags).toHaveValue('tag:à valider');
    await tags.selectOption('');
    await expect(selected).toHaveCount(0);
    await expect(rows).toHaveCount(2);
    await tags.selectOption('manual');
    const exact = outline.getByRole('textbox', { name: 'Étiquette exacte', exact: true });
    await expect(exact).toBeFocused();
    await exact.fill('INCONNUE');
    await expect(rows).toHaveCount(0);
    await exact.fill('bUDGET');
    await expect(rows).toHaveCount(1);
    await button(outline, 'Effacer les filtres').click();
    await expect(exact).toHaveCount(0);
    await expect(tags).toHaveValue('');
    await expect(rows).toHaveCount(3);
    expect((await (await page.request.get(`/api/boards/${board.id}`)).json()).revision).toBe(revision + 2);
  } finally { await live.close(); }
});

test('a long tag catalog keeps choices bounded and allows finding labels beyond the first page', async ({ page }) => {
  await registerByApi(page, 'Catalogue étiquettes');
  const objects = Array.from({ length: 26 }, (_, index) => ({
    id: randomUUID(), type: 'sticky', text: `Idée ${index}`, x: (index % 8) * 160, y: Math.floor(index / 8) * 170,
    w: 150, h: 150, tags: Array.from({ length: 8 }, (_, tag) => `atelier-${String(index * 8 + tag).padStart(3, '0')}`),
  }));
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Grand catalogue', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await canvas(page).press('ControlOrMeta+f');
  const outline = page.getByRole('complementary', { name: 'Rechercher', exact: true });
  await button(outline, 'Filtres').click();
  const tags = outline.getByRole('combobox', { name: 'Étiquette', exact: true });
  await expect(tags.locator('option')).toHaveCount(202);
  await expect(tags.locator('option[value="tag:atelier-207"]')).toHaveCount(0);
  await tags.selectOption('manual');
  await outline.getByRole('textbox', { name: 'Étiquette exacte', exact: true }).fill('atelier-20');
  await expect(tags.locator('option[value="tag:atelier-207"]')).toHaveText('atelier-207 · 1');
  await tags.selectOption('tag:atelier-207');
  await expect(tags).toHaveValue('tag:atelier-207');
  await expect(tags.locator('option')).toHaveCount(202);
  const rows = outline.locator('.outline-list li');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Idée 25');
});

test('type counts follow linked content access and never expose unavailable source tags', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Propriétaire source'), registerByApi(reader, 'Lecteur des copies')]);
    const object = (text, x, tags) => ({ id: randomUUID(), type: 'sticky', text, x, y: 0, w: 150, h: 150, tags });
    const native = object('Note locale', 0, ['Local']);
    const original = { ...object('Note de la source', 220, ['Source privée']), stroke: '#cba987', strokeWidth: 3 };
    const boards = await Promise.all([[native], [original]].map((objects, index) => page.request.post('/api/boards/import', {
      data: { name: `Recherche liée ${index}`, objects },
    })));
    for (const response of boards) expect(response.status()).toBe(201);
    const [{ board: target, draftScope }, { board: source }] = await Promise.all(boards.map(response => response.json()));
    await grantByApi(page, target.id, email, 'viewer');
    await grantByApi(page, source.id, email, 'viewer');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const path = `/api/boards/${target.id}`;
    const snapshot = await (await page.request.get(path)).json();
    const copied = await page.request.post(`${path}/synced-copies`, { headers: { 'X-MonApp-Account': user.id }, data: {
      id: randomUUID(), draftScope: draftScope ?? snapshot.draftScope, sourceBoardId: source.id, sourceObjectId: original.id, x: 220, y: 0,
    } });
    expect(copied.status()).toBe(201);
    await reader.goto(`/?board=${target.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.bringToFront();
    await canvas(reader).press('ControlOrMeta+f');
    const outline = reader.getByRole('complementary', { name: 'Rechercher', exact: true });
    await button(outline, 'Filtres').click();
    const type = outline.getByRole('combobox', { name: 'Type d’objet' });
    const tags = outline.getByRole('combobox', { name: 'Étiquette', exact: true });
    const notes = type.locator('option[value="sticky"]');
    await expect(notes).toHaveText('Note · 2');
    await expect(tags.locator('option[value="tag:local"]')).toHaveText('Local · 1');
    await expect(tags.locator('option[value="tag:source privée"]')).toHaveCount(0);
    await type.selectOption('sticky');
    await expect(outline.locator('.outline-list li')).toHaveCount(2);
    await outline.getByRole('combobox', { name: 'Partie colorée', exact: true }).selectOption('stroke');
    const stroke = outline.getByRole('combobox', { name: 'Couleur du trait', exact: true });
    await expect(stroke.locator('option[value="#cba987"]')).toHaveText('#cba987 · 1');
    expect((await page.request.delete(`/api/boards/${source.id}/share?email=${encodeURIComponent(email)}`)).ok()).toBe(true);
    await expect(notes).toHaveText('Note · 1', { timeout: 20_000 });
    await expect(stroke.locator('option[value="#cba987"]')).toHaveCount(0);
    await expect(type.locator('option[value="all"]')).toHaveText('Tous les objets · 2 (1 indisponible)');
    await expect(outline.locator('.outline-list li')).toHaveCount(1);
    await expect(tags.locator('option[value="tag:source privée"]')).toHaveCount(0);
    await expect(type.locator('option[value="rect"]')).toHaveText('Rectangle · 0');
  } finally { await context.close(); }
});

function canvas(page) { return page.getByTestId('board-canvas'); }
