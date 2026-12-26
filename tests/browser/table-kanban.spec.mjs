import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { portableTableFields } from '../../server/table-field-data.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const records = [
  ['Projet', 'Statut', 'Équipe', 'Rang'],
  ['Alpha', 'Terminé', 'Partenaire', '1'],
  ['Bêta', 'En cours', 'Équipe bleue', '2'],
  ['Gamma', 'À faire', 'Équipe bleue', '3'],
  ['Delta', 'À faire', 'Équipe rouge', '4'],
];
const text = serializeTableText(records);
const changedText = (row, column, value) => serializeTableText(records.map((cells, index) =>
  index === row ? cells.map((cell, position) => position === column ? value : cell) : cells));

const panel = page => page.getByRole('region', { name: 'Données du tableau', exact: true });
const button = (where, name) => where.getByRole('button', { name, exact: true });
const select = (where, name) => where.getByRole('combobox', { name, exact: true });
const column = (where, name) => where.getByRole('region', { name: 'Colonnes Kanban', exact: true })
  .getByRole('region', { name, exact: true });
const card = (where, name) => where.getByRole('article', { name, exact: true });
const cell = (where, address) => where.getByRole('textbox', { name: `Cellule ${address}`, exact: true });
const save = where => button(where, 'Enregistrer les cellules');
const gamma = 'Gamma (ligne 4)';

async function observeOperations(page, endpoint, sent) {
  await page.routeWebSocket(target => target.pathname === endpoint + '/live', route => {
    const server = route.connectToServer();
    route.onMessage(message => {
      const frame = JSON.parse(message.toString());
      if (frame.type === 'op') sent.push(frame.op);
      server.send(message);
    });
    server.onMessage(message => route.send(message));
  });
}

async function fixture(page, peer, role, typed, sourceRows = records, configureFields = fields => fields) {
  const [, email] = await Promise.all([registerByApi(page, 'Lou Grille'), registerByApi(peer, 'Ari Kanban')]);
  const object = { id: randomUUID(), type: 'table', x: 25, y: 55, w: 540, h: 300, text: serializeTableText(sourceRows) };
  const fields = configureFields(['text', 'text', 'text', 'decimal'].map(kind => ({ id: randomUUID(), kind })));
  const ids = sourceRows.slice(1).map(() => randomUUID());
  const rowLayout = { ids, edges: ids.length > 2 ? [[ids[0], ids[2]]] : [] };
  const response = await page.request.post('/api/boards/import', { data: {
    name: 'Recette Kanban de planning',
    objects: [object],
    ...(typed && portableTableFields([{ objectId: object.id, fields, rowLayout }])),
  } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await grantByApi(page, board.id, email, role);
  const endpoint = '/api/boards/' + board.id;
  const url = '/?board=' + board.id + '#object=' + object.id;
  const sent = [];
  await observeOperations(page, endpoint, sent);
  async function snapshot() {
    const result = await peer.request.get(endpoint);
    expect(result.status()).toBe(200);
    const { revision, objects } = await result.json();
    return { revision, objects };
  }
  async function readFields() {
    const result = await peer.request.get(endpoint + '/table-fields/' + object.id, { headers: { 'X-Canevif-Table-Relations': '1' } });
    expect(result.status()).toBe(200);
    return await result.json();
  }
  return { object, fields, rowLayout, url, snapshot, readFields, sent, boardId: board.id, email };
}

async function open(page, url) {
  await page.goto(url);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  await expect(panel(page).getByRole('table', { name: 'Cellules du tableau', exact: true })).toBeVisible();
  return panel(page);
}

async function moveGamma(view, destination) {
  const choose = select(view, 'Destination de ' + gamma);
  await expect(choose).toBeVisible();
  await choose.selectOption({ label: destination });
  await button(view, 'Déplacer ' + gamma).press('Enter');
}

test('Kanban projects filtered and sorted rows, moves one guarded cell and keeps reader and dependency identities', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const f = await fixture(page, reader, 'viewer', true);
    const [edit, read] = await Promise.all([open(page, f.url), open(reader, f.url)]);
    const before = await f.readFields();
    expect(before).toMatchObject({ fields: f.fields, rowLayout: f.rowLayout });
    await expect.poll(f.snapshot).toEqual({ revision: 0, objects: [f.object] });
    await button(edit, 'Kanban').click();
    await button(read, 'Kanban').click();
    await expect(button(edit, 'Kanban')).toHaveAttribute('aria-pressed', 'true');
    const group = select(edit, 'Colonne de regroupement');
    await expect(group.getByRole('option')).toHaveText(['Projet', 'Statut', 'Équipe']);
    await group.selectOption({ label: 'Équipe' });
    await expect(card(column(edit, 'Équipe bleue'), gamma)).toBeVisible();
    await group.selectOption({ label: 'Statut' });
    const title = select(edit, 'Titre des cartes');
    await title.selectOption({ label: 'Rang' });
    await expect(card(column(edit, 'À faire'), '3 (ligne 4)')).toBeVisible();
    await title.selectOption({ label: 'Projet' });

    await select(edit, 'Colonne du filtre').selectOption('2');
    await edit.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true }).fill('equipe');
    await select(edit, 'Colonne du tri').selectOption('3');
    await select(edit, 'Sens du tri').selectOption('desc');
    await expect(column(edit, 'À faire').getByRole('article').getByRole('heading')).toHaveText(['Delta', 'Gamma']);
    await expect(column(edit, 'Terminé').getByRole('article')).toHaveCount(0);
    await expect(card(column(read, 'À faire'), gamma)).toBeVisible();
    await expect(select(read, 'Destination de ' + gamma)).toHaveCount(0);
    await expect(button(read, 'Déplacer ' + gamma)).toHaveCount(0);
    await expect(save(read)).toHaveCount(0);

    await page.bringToFront();
    await moveGamma(edit, 'Terminé');
    const moved = card(column(edit, 'Terminé'), gamma);
    await expect(moved.getByRole('heading')).toBeFocused();
    await expect(edit.getByRole('status').filter({ hasText: 'Ligne 4 déplacée vers « Terminé » dans le brouillon.' })).toHaveCount(1);
    await expect(card(column(read, 'À faire'), gamma)).toBeVisible();
    expect(await f.snapshot()).toEqual({ revision: 0, objects: [f.object] });
    expect(f.sent).toHaveLength(0);

    await button(edit, 'Grille').click();
    await expect(cell(edit, 'B4')).toHaveValue('Terminé');
    await expect(cell(edit, 'A2')).toHaveCount(0);
    await button(edit, 'Kanban').click();
    await expect(moved).toBeVisible();
    const expand = button(edit, 'Agrandir la grille');
    await expand.click();
    const expanded = page.getByRole('dialog', { name: 'Grille du tableau', exact: true });
    await expect(card(column(expanded, 'Terminé'), gamma)).toBeVisible();
    await expect(expanded.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true })).toHaveValue('equipe');
    await button(expanded, 'Fermer').click();
    await expect(expand).toBeFocused();
    await expect(moved).toBeVisible();
    await save(edit).click();
    await expect(card(column(read, 'Terminé'), gamma)).toBeVisible();
    const committed = changedText(3, 1, 'Terminé');
    await expect.poll(f.snapshot).toEqual({ revision: 1, objects: [{ ...f.object, text: committed }] });
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]).toMatchObject({ kind: 'update', objectId: f.object.id,
      expectedText: text, expectedTableFields: before,
      patch: { text: committed, tableFields: f.fields, tableRowLayout: f.rowLayout } });
    expect(await f.readFields()).toEqual(before);

    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(card(column(read, 'À faire'), gamma)).toBeVisible();
    await expect.poll(f.snapshot).toEqual({ revision: 2, objects: [f.object] });
    expect(await f.readFields()).toEqual(before);
  } finally { await context.close(); }
});

test('Kanban keeps a conflicting draft local and reloads the latest source', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const f = await fixture(page, peer, 'editor', false);
    const [edit, other] = await Promise.all([open(page, f.url), open(peer, f.url)]);
    await button(edit, 'Kanban').click();
    await moveGamma(edit, 'En cours');
    await expect(card(column(edit, 'En cours'), gamma)).toBeVisible();
    const finished = column(edit, 'Terminé');
    await button(finished, 'Ajouter une carte').click();
    const title = finished.getByRole('textbox', { name: 'Titre de la carte', exact: true });
    await title.fill('Carte en attente');
    await title.press('Enter');
    const added = card(finished, 'Carte en attente (ligne 6)');
    await expect(added).toBeVisible();
    expect(f.sent).toHaveLength(0);

    await cell(other, 'B4').fill('Relecture');
    await save(other).click();
    await expect(edit.getByRole('alert').filter({ hasText: 'Le tableau a changé depuis le début de votre saisie.' })).toBeVisible();
    await expect(save(edit)).toBeDisabled();
    await expect(card(column(edit, 'En cours'), gamma)).toBeVisible();
    await expect(added).toBeVisible();
    await expect(button(finished, 'Ajouter une carte')).toBeDisabled();
    await expect(select(edit, 'Destination de ' + gamma)).toHaveCount(0);
    const committed = changedText(3, 1, 'Relecture');
    await expect.poll(f.snapshot).toEqual({ revision: 1, objects: [{ ...f.object, text: committed }] });
    expect(f.sent).toHaveLength(0);

    await button(edit, 'Recharger les cellules').click();
    await expect(card(column(edit, 'Relecture'), gamma)).toBeVisible();
    await expect(added).toHaveCount(0);
    await expect(save(edit)).toBeDisabled();
  } finally { await context.close(); }
});


async function expandedKanban(page, inline) {
  await button(inline, 'Kanban').click();
  await button(inline, 'Agrandir la grille').click();
  return page.getByRole('dialog', { name: 'Grille du tableau', exact: true });
}

test('Kanban drag stages the same guarded cell and rejects stale or external drops', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const f = await fixture(page, peer, 'editor', true);
    const peerSent = [];
    await observeOperations(peer, '/api/boards/' + f.boardId, peerSent);
    const [inline, other] = await Promise.all([open(page, f.url), open(peer, f.url)]);
    const [edit, remote] = await Promise.all([expandedKanban(page, inline), expandedKanban(peer, other)]);
    const gammaIn = (view, lane) => card(column(view, lane), gamma);
    const ownerCard = gammaIn(edit, 'À faire');
    await expect(ownerCard).toHaveAttribute('draggable', 'true');
    await page.bringToFront();
    await ownerCard.dragTo(column(edit, 'Terminé').locator('header'), { sourcePosition: { x: 12, y: 12 } });
    const moved = gammaIn(edit, 'Terminé');
    await expect(moved.getByRole('heading')).toBeFocused();
    await expect(edit.getByRole('status').filter({ hasText: 'Ligne 4 déplacée vers « Terminé » dans le brouillon.' })).toHaveCount(1);
    await expect(gammaIn(remote, 'À faire')).toHaveAttribute('draggable', 'true');
    expect(await f.snapshot()).toEqual({ revision: 0, objects: [f.object] });
    expect(f.sent).toHaveLength(0);

    const makeTransfer = () => peer.evaluateHandle(() => new DataTransfer());
    // Synthetic input controls only the invalidation race. The accepted move above uses a native drag.
    const dispatchDrag = (target, type, dataTransfer) => target.evaluate((element, payload) => {
      const event = new Event(payload.type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: payload.dataTransfer });
      element.dispatchEvent(event);
    }, { type, dataTransfer });
    const drop = async (target, dataTransfer) => {
      await dispatchDrag(target, 'dragover', dataTransfer);
      await dispatchDrag(target, 'drop', dataTransfer);
    };
    const external = await makeTransfer();
    await external.evaluate(transfer => transfer.setData('text/plain', 'jeton-externe'));
    await drop(column(remote, 'En cours'), external);
    await expect(save(remote)).toBeDisabled();
    await expect(gammaIn(remote, 'À faire')).toHaveAttribute('draggable', 'true');

    const gesture = await makeTransfer();
    await dispatchDrag(gammaIn(remote, 'À faire'), 'dragstart', gesture);
    const transferable = await gesture.evaluate(transfer => [...transfer.types].map(kind => [kind, transfer.getData(kind)]));
    expect(transferable).toEqual([['text/plain', expect.stringMatching(/^[0-9a-f-]{36}$/u)]]);
    for (const id of [f.boardId, f.object.id, ...f.rowLayout.ids, ...f.fields.map(field => field.id)]) {
      expect(JSON.stringify(transferable)).not.toContain(id);
    }
    await dispatchDrag(column(remote, 'En cours'), 'dragover', gesture);
    await expect(column(remote, 'En cours')).toHaveAttribute('data-drop-target', 'true');

    // Confirming the other editor's draft changes the snapshot while this gesture is in flight.
    await save(edit).click();
    await expect(gammaIn(remote, 'Terminé')).toBeVisible();
    await expect(column(remote, 'En cours')).not.toHaveAttribute('data-drop-target', 'true');
    await drop(column(remote, 'En cours'), gesture);
    await expect(gammaIn(remote, 'Terminé')).toBeVisible();
    await expect(save(remote)).toBeDisabled();

    const revoked = await makeTransfer();
    await dispatchDrag(gammaIn(remote, 'Terminé'), 'dragstart', revoked);
    await dispatchDrag(column(remote, 'En cours'), 'dragover', revoked);
    await expect(column(remote, 'En cours')).toHaveAttribute('data-drop-target', 'true');
    await grantByApi(page, f.boardId, f.email, 'viewer');
    await expect(button(remote, 'Grille')).toHaveAttribute('aria-pressed', 'true');
    await button(remote, 'Kanban').click();
    await expect(gammaIn(remote, 'Terminé')).toHaveAttribute('draggable', 'false');
    await expect(column(remote, 'En cours')).not.toHaveAttribute('data-drop-target', 'true');
    await drop(column(remote, 'En cours'), revoked);
    await expect(gammaIn(remote, 'Terminé')).toBeVisible();
    await expect(select(remote, 'Destination de ' + gamma)).toHaveCount(0);
    await expect(save(remote)).toHaveCount(0);

    const committed = changedText(3, 1, 'Terminé');
    await expect.poll(f.snapshot).toEqual({ revision: 1, objects: [{ ...f.object, text: committed }] });
    expect(peerSent).toHaveLength(0);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]).toMatchObject({ kind: 'update', objectId: f.object.id,
      expectedText: text, patch: { text: committed, tableFields: f.fields, tableRowLayout: f.rowLayout } });
    expect(await f.readFields()).toMatchObject({ fields: f.fields, rowLayout: f.rowLayout });
  } finally { await context.close(); }
});

test('adds a card from an existing Kanban column without changing the saved grid until publication', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const sourceRows = [...records, ['Sans statut', '', '', ''], ['Statut littéral', 'Sans valeur', '', ''],
      ...Array.from({ length: 15 }, (_, index) => [`Ligne ${index + 7}`, 'À faire', '', ''])];
    const f = await fixture(page, reader, 'viewer', true, sourceRows);
    const [edit, read] = await Promise.all([open(page, f.url), open(reader, f.url)]);
    const initialFields = await f.readFields();
    await cell(edit, 'C4').fill('Équipe conservée');
    await button(edit, 'Kanban').click();
    await button(read, 'Kanban').click();
    const filter = edit.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
    const title = select(edit, 'Titre des cartes');
    const input = edit.getByRole('textbox', { name: 'Titre de la carte', exact: true });
    await filter.fill('Gamma');
    await select(edit, 'Colonne du tri').selectOption('3');
    await select(edit, 'Sens du tri').selectOption('desc');
    await expect(button(read, 'Ajouter une carte')).toHaveCount(0);
    const add = button(column(edit, 'Terminé'), 'Ajouter une carte');
    expect(await add.count()).toBe(1);
    await add.press('Enter');
    await expect(input).toBeFocused();
    expect(await input.evaluate(field => field.getBoundingClientRect().width >= field.form.clientWidth - 1)).toBe(true);
    await input.fill('Nouvelle carte');
    await input.press('Enter');
    await expect(edit.getByRole('status').filter({ hasText: 'masquée par les filtres' })).toBeVisible();
    await expect(add).toBeFocused();
    await expect(filter).toHaveValue('Gamma');
    await expect(select(edit, 'Sens du tri')).toHaveValue('desc');
    await expect(save(edit)).toBeEnabled();
    await expect(card(edit, 'Nouvelle carte (ligne 23)')).toHaveCount(0);
    expect(await f.snapshot()).toEqual({ revision: 0, objects: [f.object] });
    expect(f.sent).toHaveLength(0);

    await filter.fill('');
    await expect(card(column(edit, 'Terminé'), 'Nouvelle carte (ligne 23)')).toBeVisible();
    const empty = column(edit, 'Sans valeur').first();
    const addEmpty = button(empty, 'Ajouter une carte');
    await addEmpty.press('Enter');
    await input.fill('Titre abandonné');
    await input.press('Escape');
    await expect(addEmpty).toBeFocused();
    await expect(card(column(edit, 'Terminé'), 'Nouvelle carte (ligne 23)')).toBeVisible();
    await title.selectOption({ label: 'Statut' });
    await addEmpty.click();
    await expect(input).toHaveCount(0);
    await expect(card(empty, 'Ligne sans titre (ligne 24)').getByRole('heading')).toBeFocused();
    await expect(addEmpty).toBeDisabled();
    await title.selectOption({ label: 'Projet' });
    await expect(card(column(edit, 'Terminé'), 'Nouvelle carte (ligne 23)')).toBeVisible();
    await expect(card(column(read, 'Terminé'), 'Nouvelle carte (ligne 23)')).toHaveCount(0);

    await save(edit).click();
    await expect(card(column(read, 'Terminé'), 'Nouvelle carte (ligne 23)')).toBeVisible();
    const expectedRows = sourceRows.map((row, index) => index === 3 ? [row[0], row[1], 'Équipe conservée', row[3]] : row);
    const published = serializeTableText([...expectedRows, ['Nouvelle carte', 'Terminé', '', ''], ['', '', '', '']]);
    // Les deux lignes ajoutées agrandissent le tableau, dans la même écriture que leur contenu.
    await expect.poll(f.snapshot).toEqual({ revision: 1, objects: [{ ...f.object, text: published, h: expect.any(Number), points: expect.any(Array) }] });
    const [{ h, points }] = (await f.snapshot()).objects;
    expect(h).toBeGreaterThan(f.object.h);
    expect(points.map(({ x }) => Math.floor(x / 256))).toEqual(Array.from({ length: expectedRows.length + 2 }, (_, row) => 9100 + row));
    expect(points.reduce((sum, { y }) => sum + y, 0)).toBe(h);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]).toMatchObject({ expectedText: f.object.text, expectedTableFields: initialFields });
    const persistedFields = await f.readFields();
    expect(persistedFields.rowLayout.ids).toHaveLength(f.rowLayout.ids.length + 2);
    expect(persistedFields.rowLayout.ids.slice(0, -2)).toEqual(f.rowLayout.ids);
    expect(new Set(persistedFields.rowLayout.ids).size).toBe(persistedFields.rowLayout.ids.length);
    expect(persistedFields.rowLayout.edges).toEqual(f.rowLayout.edges);

    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(f.snapshot).toEqual({ revision: 2, objects: [{ ...f.object, points: [] }] });
    expect(await f.readFields()).toEqual(initialFields);
  } finally { await context.close(); }
});

test('renames a Kanban card in the local grid draft and keeps the guarded publication path', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const sourceRows = records.map((row, index) => [...row, index ? String(Number(row[3]) * 2) : 'Score calculé']);
    const f = await fixture(page, peer, 'viewer', true, sourceRows, fields => [...fields,
      { id: randomUUID(), kind: 'decimal', formula: [{ fieldId: fields[3].id }, '*', { constant: '2' }] }]);
    const [edit, read] = await Promise.all([open(page, f.url), open(peer, f.url)]);
    const initialFields = await f.readFields();
    await button(edit, 'Kanban').click();
    await button(read, 'Kanban').click();
    const filter = edit.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
    const title = select(edit, 'Titre des cartes');
    const rename = where => where.getByRole('button', { name: /^Modifier le titre de /u });
    const input = edit.getByRole('textbox', { name: 'Titre de la carte', exact: true });
    await expect(rename(card(edit, gamma))).toBeVisible({ timeout: 1_500 });
    await expect(rename(read)).toHaveCount(0);
    await title.selectOption({ label: 'Statut' });
    await expect(rename(edit)).toHaveCount(0);
    await title.selectOption({ label: 'Score calculé' });
    await expect(rename(edit)).toHaveCount(0);
    await title.selectOption({ label: 'Projet' });
    await filter.fill('Gamma');
    await select(edit, 'Colonne du tri').selectOption('3');
    await select(edit, 'Sens du tri').selectOption('desc');

    await rename(card(edit, gamma)).press('Enter');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Gamma');
    await input.fill('  Projet');
    await input.press('Shift+Enter');
    await input.press('R');
    await input.press('Space');
    await expect(input).toHaveValue('  Projet\nR ');
    await input.press('Enter');
    const renamed = 'Projet R (ligne 4)';
    const local = card(column(edit, 'À faire'), renamed);
    await expect(local).toBeVisible();
    await expect(rename(local)).toBeFocused();
    await rename(local).click();
    await expect(input).toHaveValue('  Projet\nR ');
    await input.fill('Titre abandonné');
    await input.press('Escape');
    await expect(rename(local)).toBeFocused();
    await expect(card(read, gamma)).toBeVisible();
    await expect(filter).toHaveValue('Gamma');
    await expect(select(edit, 'Sens du tri')).toHaveValue('desc');
    expect(await f.snapshot()).toEqual({ revision: 0, objects: [f.object] });
    expect(f.sent).toHaveLength(0);

    await save(edit).click();
    await expect(card(read, renamed)).toBeVisible();
    const savedRows = sourceRows.map((row, index) => index === 3 ? ['  Projet\nR ', ...row.slice(1)] : row);
    const published = serializeTableText(savedRows);
    await expect.poll(f.snapshot).toEqual({ revision: 1, objects: [{ ...f.object, text: published }] });
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]).toMatchObject({ expectedText: f.object.text, patch: { text: published, tableRowLayout: f.rowLayout } });
    expect(await f.readFields()).toEqual(initialFields);
    await expect(filter).toHaveValue('Gamma');
    await filter.fill('');

    await grantByApi(page, f.boardId, f.email, 'editor');
    const other = await open(peer, f.url);
    await rename(card(edit, renamed)).click();
    await input.fill('Saisie conservée');
    await cell(other, 'C2').fill('Autre équipe');
    await save(other).click();
    await expect.poll(async () => (await f.snapshot()).revision).toBe(2);
    await expect(input).toHaveValue('Saisie conservée');
    await expect(button(card(edit, renamed), 'Appliquer au brouillon')).toBeEnabled();

    await cell(other, 'B4').fill('En cours');
    await save(other).click();
    const moved = card(column(edit, 'En cours'), renamed);
    await expect(moved.getByRole('textbox', { name: 'Titre de la carte', exact: true })).toHaveValue('Saisie conservée');
    await expect(input).toBeFocused();
    await filter.fill('Aucune carte ne porte ce titre');
    await expect(input).toHaveValue('Saisie conservée');
    await expect(filter).toBeFocused();
    await expect(button(edit, 'Appliquer au brouillon')).toBeDisabled();
    await expect(input).toHaveAccessibleDescription(/masquée par le filtre/u);
    await filter.fill('');
    await expect(moved.getByRole('textbox', { name: 'Titre de la carte', exact: true })).toHaveValue('Saisie conservée');
    await input.press('Escape');
    await expect(rename(moved)).toBeFocused();

    await rename(moved).click();
    await input.fill('Saisie périmée');
    await cell(other, 'A4').fill('Projet distant');
    await save(other).click();
    const current = card(edit, 'Projet distant (ligne 4)');
    await expect(input).toHaveAccessibleDescription(/Le titre a changé/u);
    await expect(input).toHaveValue('Saisie périmée');
    await expect(button(current, 'Appliquer au brouillon')).toBeDisabled();
    await button(current, 'Reprendre la saisie').click();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Saisie périmée');
    await expect(button(current, 'Appliquer au brouillon')).toBeEnabled();
    await expect(save(edit)).toBeDisabled();

    await input.fill('Titre en brouillon');
    await input.press('Enter');
    await cell(other, 'C4').fill('Équipe distante');
    await save(other).click();
    await expect(edit.getByRole('alert').filter({ hasText: 'Le tableau a changé depuis le début de votre saisie.' })).toBeVisible();
    await expect(card(edit, 'Titre en brouillon (ligne 4)')).toBeVisible();
    await expect(save(edit)).toBeDisabled();
    expect(f.sent).toHaveLength(1);
    await button(edit, 'Recharger les cellules').click();
    await expect(current).toBeVisible();
    const remoteRows = savedRows.map((row, index) => {
      if (index === 1) return [row[0], row[1], 'Autre équipe', ...row.slice(3)];
      if (index === 3) return ['Projet distant', 'En cours', 'Équipe distante', ...row.slice(3)];
      return row;
    });
    const remoteText = serializeTableText(remoteRows);
    await expect.poll(f.snapshot).toEqual({ revision: 5, objects: [{ ...f.object, text: remoteText }] });
    expect(await f.readFields()).toEqual(initialFields);

    await rename(current).click();
    await input.fill('Ne pas écrire dans le nouveau champ');
    const cookie = (await peer.context().cookies(baseURL)).find(item => item.name === 'canevif_session');
    const writer = connectBoard(baseURL, f.boardId, `${cookie.name}=${cookie.value}`);
    try {
      await writer.open;
      const { draftScope } = await writer.next(message => message.type === 'snapshot');
      const fields = f.fields.map((field, index) => index === 0 ? { ...field, id: randomUUID() } : field);
      const op = { id: randomUUID(), kind: 'update', objectId: f.object.id, expectedText: remoteText,
        expectedTableFields: initialFields, patch: { text: remoteText, tableFields: fields, tableRowLayout: f.rowLayout } };
      writer.send({ type: 'op', op, draftScope });
      expect(await writer.next(message => message.op?.id === op.id || message.opId === op.id)).toMatchObject({ type: 'op', revision: 6 });
      await expect(input).toHaveAccessibleDescription(/Le champ du titre a changé/u);
      await expect(input).toHaveValue('Ne pas écrire dans le nouveau champ');
      await expect(button(edit, 'Appliquer au brouillon')).toBeDisabled();
      await input.press('Enter');
      await expect(save(edit)).toBeDisabled();
      expect(f.sent).toHaveLength(1);
      await input.press('Escape');
      await expect(input).toHaveCount(0);
      await expect.poll(f.snapshot).toEqual({ revision: 6, objects: [{ ...f.object, text: remoteText }] });
    } finally { await writer.close(); }
  } finally { await context.close(); }
});

async function openLastKanbanCard(page, peer) {
  const f = await fixture(page, peer, 'editor', true, [['Projet', 'Statut', 'Équipe', 'Rang'], ['42', '7', '2', '1']],
    fields => fields.map((field, index) => ({ ...field, kind: index === 1 ? 'text' : 'decimal' })));
  const edit = await open(page, f.url);
  await button(edit, 'Kanban').click();
  await edit.getByRole('button', { name: 'Modifier le titre de 42 (ligne 2)', exact: true }).press('Enter');
  const input = edit.getByRole('textbox', { name: 'Titre de la carte', exact: true });
  await input.fill('43');
  return { f, edit, input };
}

async function replaceKanbanGrid(baseURL, peer, f, patch) {
  const expectedTableFields = await f.readFields();
  const cookie = (await peer.context().cookies(baseURL)).find(item => item.name === 'canevif_session');
  const writer = connectBoard(baseURL, f.boardId, `${cookie.name}=${cookie.value}`);
  try {
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    const op = { id: randomUUID(), kind: 'update', objectId: f.object.id, expectedText: f.object.text, expectedTableFields,
      patch: { text: f.object.text, tableFields: f.fields, tableRowLayout: f.rowLayout, ...patch } };
    writer.send({ type: 'op', op, draftScope });
    expect(await writer.next(message => message.op?.id === op.id || message.opId === op.id)).toMatchObject({ type: 'op', revision: 1 });
  } finally { await writer.close(); }
}

test('preserves a Kanban title entry when the last text grouping field changes type', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const { f, edit, input } = await openLastKanbanCard(page, peer);
    const fields = f.fields.map(field => ({ ...field, kind: 'decimal' }));
    await replaceKanbanGrid(baseURL, peer, f, { tableFields: fields });
    await expect(input).toHaveAccessibleDescription(/plus de colonne de regroupement/u);
    await expect(input).toHaveValue('43');
    await expect(input).toHaveJSProperty('readOnly', true);
    await expect(button(edit, 'Appliquer au brouillon')).toBeDisabled();
    await input.press('Escape');
    await expect(input).toHaveCount(0);
    await expect(save(edit)).toBeDisabled();
    expect(f.sent).toHaveLength(0);
  } finally { await context.close(); }
});

test('returns keyboard focus when a Kanban title entry outlives the last card', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const { f, edit, input } = await openLastKanbanCard(page, peer);
    const emptyText = serializeTableText([['Projet', 'Statut', 'Équipe', 'Rang']]);
    await replaceKanbanGrid(baseURL, peer, f, { text: emptyText, tableRowLayout: { ids: [], edges: [] } });
    await expect(input).toHaveAccessibleDescription(/La ligne a changé ou a disparu/u);
    await expect(input).toHaveValue('43');
    await expect(input).toBeFocused();
    await input.press('Escape');
    await expect(input).toHaveCount(0);
    await expect(edit.getByText('La grille ne contient aucune ligne.', { exact: true })).toBeFocused();
    await expect(save(edit)).toBeDisabled();
    expect(f.sent).toHaveLength(0);
  } finally { await context.close(); }
});
