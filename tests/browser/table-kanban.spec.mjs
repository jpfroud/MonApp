import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi } from './support.mjs';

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

async function fixture(page, peer, role, typed, sourceRows = records) {
  const [, email] = await Promise.all([registerByApi(page, 'Lou Grille'), registerByApi(peer, 'Ari Kanban')]);
  const object = { id: randomUUID(), type: 'table', x: 25, y: 55, w: 540, h: 300, text: serializeTableText(sourceRows) };
  const fields = ['text', 'text', 'text', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
  const ids = sourceRows.slice(1).map(() => randomUUID());
  const rowLayout = { ids, edges: [[ids[0], ids[2]]] };
  const response = await page.request.post('/api/boards/import', { data: {
    name: 'Recette Kanban de planning',
    objects: [object],
    ...(typed && { tableFields: [{ objectId: object.id, fields }], tableRowLayouts: [{ objectId: object.id, rowLayout }] }),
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
    const result = await peer.request.get(endpoint + '/table-fields/' + object.id, { headers: { 'X-MonApp-Table-Relations': '1' } });
    expect(result.status()).toBe(200);
    return await result.json();
  }
  return { object, fields, rowLayout, url, snapshot, readFields, sent, boardId: board.id, email };
}

async function open(page, url) {
  await page.goto(url);
  await expect(page.locator('#connection-status')).toContainText('En direct');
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
    await expect.poll(f.snapshot).toEqual({ revision: 1, objects: [{ ...f.object, text: published }] });
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]).toMatchObject({ expectedText: f.object.text, expectedTableFields: initialFields });
    const persistedFields = await f.readFields();
    expect(persistedFields.rowLayout.ids).toHaveLength(f.rowLayout.ids.length + 2);
    expect(persistedFields.rowLayout.ids.slice(0, -2)).toEqual(f.rowLayout.ids);
    expect(new Set(persistedFields.rowLayout.ids).size).toBe(persistedFields.rowLayout.ids.length);
    expect(persistedFields.rowLayout.edges).toEqual(f.rowLayout.edges);

    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(f.snapshot).toEqual({ revision: 2, objects: [f.object] });
    expect(await f.readFields()).toEqual(initialFields);
  } finally { await context.close(); }
});
