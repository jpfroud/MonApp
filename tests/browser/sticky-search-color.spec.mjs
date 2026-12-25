import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi, searchChoice, searchFamily, showSelectionProperties } from './support.mjs';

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
    const notes = searchChoice(outline, 'Type', 'Post-it');
    const priority = searchChoice(outline, 'Étiquettes', 'Prioritaire');
    const red = searchChoice(outline, 'Couleur', '#ff0000');
    await expect(notes).toHaveAccessibleName('Post-it, 3 objets');
    await expect(priority).toHaveAccessibleName('Prioritaire, 1 objet');
    await expect(searchChoice(outline, 'Étiquettes', 'À discuter')).toHaveAccessibleName('À discuter, 1 objet');
    await expect(red).toHaveAccessibleName('#ff0000, 3 objets');
    await red.click();
    await expect(outline.locator('.outline-list li')).toHaveCount(3);
    await notes.click();
    await expect(red).toHaveAccessibleName('#ff0000, 2 objets');
    await expect(searchChoice(outline, 'Couleur', 'Jaune')).toHaveAccessibleName('Jaune, 1 objet');
    await expect(red).toHaveAttribute('aria-pressed', 'true');
    const rows = outline.locator('.outline-list li');
    await expect(rows).toHaveCount(2);
    await expect(outline.getByText('Atelier hors post-it', { exact: true })).toHaveCount(0);
    await outline.getByRole('searchbox', { name: 'Rechercher un objet' }).fill('atelier');
    await priority.click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(first.text);
    await priority.click();
    await expect(priority).toHaveAttribute('aria-pressed', 'false');
    await expect(rows).toHaveCount(2);

    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    expect(session).toBeTruthy();
    live = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    await live.open;
    const { draftScope, revision } = await live.next(frame => frame.type === 'snapshot');
    if (importedRevision !== undefined) expect(revision).toBe(importedRevision);
    const op = { id: randomUUID(), kind: 'update', objectId: first.id, patch: { fill: '#cbdcfa' } };
    live.send({ type: 'op', draftScope, op });
    expect((await live.next(frame => frame.op?.id === op.id || frame.opId === op.id)).revision).toBe(revision + 1);
    await expect(red).toHaveAccessibleName('#ff0000, 1 objet');
    await expect(priority).toHaveAccessibleName('Prioritaire, 1 objet');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(second.text);
    await searchChoice(outline, 'Couleur', 'Bleu').click();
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
  const type = name => searchChoice(outline, 'Type', name);
  const colors = searchFamily(outline, 'Couleur');
  const parts = colors.getByRole('radiogroup', { name: 'Partie colorée', exact: true });
  const red = searchChoice(outline, 'Couleur', '#ff0000');
  const white = searchChoice(outline, 'Couleur', 'Blanc');
  const rows = outline.locator('.outline-list li');
  await expect(parts.getByRole('radio', { name: 'Remplissage', exact: true })).toBeChecked();
  await expect(red).toHaveAccessibleName('#ff0000, 3 objets');
  await expect(white).toHaveAccessibleName('Blanc, 2 objets');
  await red.click();
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: polygon.text })).toHaveCount(1);
  await expect(rows.filter({ hasText: text.text })).toHaveCount(0);
  await outline.getByRole('searchbox', { name: 'Rechercher un objet' }).fill('atelier');
  const priority = searchChoice(outline, 'Étiquettes', 'Prioritaire');
  await priority.click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(note.text);
  await priority.click();
  await type('Formes').click();
  await expect(red).toHaveAttribute('aria-pressed', 'true');
  await expect(red).toHaveAccessibleName('#ff0000, 1 objet');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(polygon.text);
  await white.click();
  await expect(red).toHaveAttribute('aria-pressed', 'false');
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: rectangle.text })).toHaveCount(1);
  await expect(rows.filter({ hasText: ellipse.text })).toHaveCount(1);
  await type('Formes').click();
  await expect(type('Formes')).toHaveAttribute('aria-pressed', 'false');
  await expect(white).toHaveAttribute('aria-pressed', 'true');
  await expect(rows).toHaveCount(2);
  await button(outline, 'Tout sélectionner').click();
  await showSelectionProperties(page);
  await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true }).getByText('2 objets', { exact: true })).toBeVisible();
  await canvas(page).press('ControlOrMeta+f');
  await type('Post-it').click();
  await expect(white).toHaveAttribute('aria-pressed', 'true');
  await expect(white).toHaveAccessibleName('Blanc, 0 objet');
  await expect(rows).toHaveCount(0);
  // Un texte n’a pas de remplissage : sa famille montre son encre, et le filtre d’une autre partie tombe.
  await type('Textes').click();
  await expect(colors.getByText('Encre', { exact: true })).toBeVisible();
  await expect(parts).toHaveCount(0);
  await expect(white).toHaveCount(0);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(text.text);
  await type('Textes').click();
  await expect(parts.getByRole('radio', { name: 'Remplissage', exact: true })).toBeChecked();
  await expect(white).toHaveAttribute('aria-pressed', 'false');
  await white.click();
  await expect(white).toHaveAttribute('aria-pressed', 'true');
  await button(outline, 'Effacer les filtres').click();
  await expect(white).toHaveAttribute('aria-pressed', 'false');
  await expect(button(outline, 'Effacer les filtres')).toHaveCount(0);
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
  const type = name => searchChoice(outline, 'Type', name);
  const tags = searchFamily(outline, 'Étiquettes');
  const selected = searchChoice(outline, 'Étiquettes', 'À valider');
  const rows = outline.locator('.outline-list li');
  // « À valider » et « à VALIDER » sont la même étiquette.
  await expect(tags.getByRole('button')).toHaveCount(2);
  await expect(selected).toHaveAccessibleName('À valider, 2 objets');
  await selected.click();
  await expect(rows).toHaveCount(2);
  await type('Formes').click();
  await expect(selected).toHaveAccessibleName('À valider, 0 objet');
  await expect(rows).toHaveCount(0);
  await type('Post-it').click();
  await expect(selected).toHaveAccessibleName('À valider, 2 objets');
  await expect(rows).toHaveCount(2);
  const session = (await page.context().cookies()).find(cookie => cookie.name === 'canevif_session');
  const live = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
  try {
    await live.open;
    const { draftScope, revision } = await live.next(frame => frame.type === 'snapshot');
    if (importedRevision !== undefined) expect(revision).toBe(importedRevision);
    for (const [index, object] of [first, second].entries()) {
      const op = { id: randomUUID(), kind: 'update', objectId: object.id, expectedTags: object.tags, patch: { tags: object.tags.filter(label => label === 'Budget') } };
      live.send({ type: 'op', draftScope, op });
      expect((await live.next(frame => frame.op?.id === op.id || frame.opId === op.id)).revision).toBe(revision + index + 1);
      await expect(selected).toHaveAccessibleName(`À valider, ${1 - index} objet`);
      await expect(rows).toHaveCount(1 - index);
    }
    await expect(selected).toHaveAttribute('aria-pressed', 'true');
    await selected.press('Enter');
    await expect(selected).toHaveCount(0);
    await expect(rows).toHaveCount(2);
    // L’étiquette enlevée disparaît de la liste : le clavier revient au champ, sans quitter le volet.
    const query = outline.getByRole('searchbox', { name: 'Rechercher un objet' });
    await expect(query).toBeFocused();
    await query.fill('INCONNUE');
    await expect(rows).toHaveCount(0);
    await query.fill('bUDGET');
    await expect(rows).toHaveCount(1);
    await query.fill('');
    const budget = searchChoice(outline, 'Étiquettes', 'Budget');
    await budget.click();
    await expect(rows).toHaveCount(1);
    await button(outline, 'Effacer les filtres').click();
    await expect(budget).toHaveAttribute('aria-pressed', 'false');
    await expect(type('Post-it')).toHaveAttribute('aria-pressed', 'false');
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
  const tags = searchFamily(outline, 'Étiquettes');
  const choices = tags.locator('button[aria-pressed]');
  const last = searchChoice(outline, 'Étiquettes', 'atelier-207');
  await expect(choices).toHaveCount(8);
  await button(tags, 'Voir tout').click();
  await expect(choices).toHaveCount(200);
  await expect(last).toHaveCount(0);
  await expect(tags.getByText('200 choix au plus sont affichés. Précisez votre recherche.', { exact: true })).toBeVisible();
  const find = tags.getByRole('searchbox', { name: 'Chercher une étiquette', exact: true });
  await find.fill('ATELIER-20');
  await expect(choices).toHaveCount(8);
  await expect(last).toHaveAccessibleName('atelier-207, 1 objet');
  await last.click();
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  // Le choix actif reste visible quand la liste entière revient, et quand elle se replie.
  await find.press('Escape');
  await expect(find).toHaveValue('');
  await expect(choices).toHaveCount(200);
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await button(tags, 'Voir moins').click();
  await expect(choices).toHaveCount(8);
  await expect(last).toHaveAttribute('aria-pressed', 'true');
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
    const copied = await page.request.post(`${path}/synced-copies`, { headers: { 'X-Canevif-Account': user.id }, data: {
      id: randomUUID(), draftScope: draftScope ?? snapshot.draftScope, sourceBoardId: source.id, sourceObjectId: original.id, x: 220, y: 0,
    } });
    expect(copied.status()).toBe(201);
    await reader.goto(`/?board=${target.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.bringToFront();
    await canvas(reader).press('ControlOrMeta+f');
    const outline = reader.getByRole('complementary', { name: 'Rechercher', exact: true });
    const notes = searchChoice(outline, 'Type', 'Post-it');
    const sourceTag = searchChoice(outline, 'Étiquettes', 'Source privée');
    const unreadable = outline.getByText('Une copie liée n’est pas lisible.', { exact: true });
    await expect(notes).toHaveAccessibleName('Post-it, 2 objets');
    await expect(searchChoice(outline, 'Étiquettes', 'Local')).toHaveAccessibleName('Local, 1 objet');
    await expect(sourceTag).toHaveCount(0);
    await expect(unreadable).toHaveCount(0);
    await notes.click();
    await expect(outline.locator('.outline-list li')).toHaveCount(2);
    await outline.getByRole('radio', { name: 'Contour', exact: true }).click();
    const stroke = searchChoice(outline, 'Couleur', '#cba987');
    await expect(stroke).toHaveAccessibleName('#cba987, 1 objet');
    expect((await page.request.delete(`/api/boards/${source.id}/share?email=${encodeURIComponent(email)}`)).ok()).toBe(true);
    await expect(notes).toHaveAccessibleName('Post-it, 1 objet', { timeout: 20_000 });
    await expect(stroke).toHaveCount(0);
    await expect(unreadable).toBeVisible();
    await expect(outline.locator('.outline-list li')).toHaveCount(1);
    await expect(sourceTag).toHaveCount(0);
    await expect(searchChoice(outline, 'Type', 'Formes')).toHaveCount(0);
    await notes.click();
    await expect(outline.getByText('2 éléments', { exact: true })).toBeVisible();
  } finally { await context.close(); }
});

function canvas(page) { return page.getByTestId('board-canvas'); }
