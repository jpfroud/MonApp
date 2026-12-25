import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const header = ['Projet', 'Début', 'Fin', 'Équipe'];
const panel = page => page.getByRole('region', { name: 'Données du tableau', exact: true });
const timeline = page => panel(page).getByRole('region', { name: 'Chronologie des lignes', exact: true });
const button = (where, name) => where.getByRole('button', { name, exact: true });
const relationSummary = page => timeline(page).getByText('Dépendances entre les lignes', { exact: true });
const visibleLink = page => timeline(page).getByText('Dépendances visibles (1)', { exact: true });
const relationField = (page, name) => timeline(page).getByRole('combobox', { name, exact: true });
const followedRow = page => relationField(page, 'Ligne suivie');
const otherRow = page => relationField(page, 'Autre ligne');
const add = page => button(timeline(page), 'Ajouter la dépendance');
const save = page => button(panel(page), 'Enregistrer les cellules');
const search = page => panel(page).getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
const period = page => timeline(page).locator('.table-timeline-period');
const rowTitles = page => timeline(page).getByRole('list', { name: 'Lignes dans cette période', exact: true }).locator('strong');

async function payload(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function setup(owner, viewer, rows, rowLayout) {
  const [, email] = await Promise.all([registerByApi(owner, 'Lou Chronologie'), registerByApi(viewer, 'Ari Lecture')]);
  const object = { id: randomUUID(), type: 'table', x: -40, y: 50, w: 570, h: 310, text: serializeTableText(rows) };
  const fields = ['text', 'date', 'date', 'text'].map(kind => ({ id: randomUUID(), kind }));
  const { board } = await payload(await owner.request.post('/api/boards/import', { data: {
    name: 'Recette des dépendances en chronologie', objects: [object], tableFields: [{ objectId: object.id, fields }],
    ...(rowLayout && { tableRowLayouts: [{ objectId: object.id, rowLayout }] }),
  } }), 201);
  await grantByApi(owner, board.id, email, 'viewer');
  const path = '/api/boards/' + board.id;
  const sent = [];
  await owner.routeWebSocket(target => target.pathname === path + '/live', route => {
    const server = route.connectToServer();
    route.onMessage(message => {
      const packet = JSON.parse(String(message));
      if (packet.type === 'op' && packet.op?.objectId === object.id) sent.push(packet.op);
      server.send(message);
    });
    server.onMessage(message => route.send(message));
  });
  async function open(actor, reload = false) {
    await actor.bringToFront();
    if (reload) await actor.reload();
    else await actor.goto('/?board=' + board.id + '#object=' + object.id);
    await expect(actor.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(actor);
    await button(panel(actor), 'Chronologie').click();
    await expect(timeline(actor)).toBeVisible();
  }
  async function snapshot() {
    const { revision, objects } = await payload(await viewer.request.get(path));
    return { revision, objects };
  }
  async function readFields() {
    return payload(await viewer.request.get(path + '/table-fields/' + object.id, {
      headers: { 'X-Canevif-Table-Relations': '1' },
    }));
  }
  return { object, fields, sent, open, snapshot, readFields };
}

async function openRelations(page) {
  if (!await followedRow(page).isVisible()) await relationSummary(page).click();
  await expect(followedRow(page)).toBeVisible();
}

test('timeline relationships enter the grid draft, publish to a reader and support remove, undo and redo', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const viewer = await context.newPage();
    const rows = [header,
      ['Alpha', '2032-03-05', '2032-03-10', 'Équipe active'],
      ['Bêta', '2032-03-12', '2032-03-20', 'Équipe active'],
      ['Non datée', '', '', 'Équipe active'],
      ['Hors période', '2032-04-04', '2032-04-08', 'Équipe active'],
    ];
    const f = await setup(page, viewer, rows);
    await f.open(viewer);
    await f.open(page);
    const before = await f.readFields();
    expect(before).toMatchObject({ fields: f.fields });
    expect(before.rowLayout).toBeUndefined();
    await search(page).fill('Équipe active');
    await expect(rowTitles(page)).toHaveText(['Alpha', 'Bêta']);
    await expect(rowTitles(viewer)).toHaveText(['Alpha', 'Bêta']);
    await expect(relationSummary(viewer)).toHaveCount(0);
    await expect(visibleLink(viewer)).toHaveCount(0);
    const initialPeriod = (await period(page).textContent()).trim();
    await openRelations(page);
    await expect(followedRow(page)).toHaveValue('');
    await expect(followedRow(page).getByRole('option')).toHaveText(['Choisir une ligne', 'Ligne 1 · Alpha', 'Ligne 2 · Bêta']);
    await followedRow(page).selectOption({ label: 'Ligne 1 · Alpha' });
    await relationField(page, 'Sens de la dépendance').selectOption({ label: 'Bloque' });
    await expect(otherRow(page).getByRole('option')).toHaveText(['Choisir une ligne', 'Ligne 2 · Bêta']);
    await otherRow(page).selectOption({ label: 'Ligne 2 · Bêta' });
    await page.bringToFront();
    await add(page).focus();
    await expect(add(page)).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(visibleLink(page)).toBeVisible();
    await expect(visibleLink(viewer)).toHaveCount(0);
    await expect(save(page)).toBeEnabled();
    await expect(rowTitles(page)).toHaveText(['Alpha', 'Bêta']);
    await expect(period(page)).toHaveText(initialPeriod);
    await expect(search(page)).toHaveValue('Équipe active');
    expect(f.sent).toHaveLength(0);
    expect(await f.snapshot()).toEqual({ revision: 0, objects: [f.object] });
    expect(await f.readFields()).toEqual(before);

    await save(page).click();
    await expect(visibleLink(viewer)).toBeVisible();
    await viewer.bringToFront();
    await visibleLink(viewer).click();
    await expect(timeline(viewer).getByRole('list', { name: 'Dépendances visibles', exact: true }).getByRole('listitem'))
      .toHaveText(['Alpha précède Bêta']);
    const published = await f.readFields();
    const { ids, edges } = published.rowLayout;
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(ids.length);
    expect(edges).toEqual([[ids[0], ids[1]]]);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]).toMatchObject({ kind: 'update', objectId: f.object.id,
      expectedText: f.object.text, expectedTableFields: before,
      patch: { text: f.object.text, tableFields: f.fields, tableRowLayout: { ids, edges } } });
    expect(await f.snapshot()).toEqual({ revision: 1, objects: [f.object] });

    await f.open(page, true);
    await expect(visibleLink(page)).toBeVisible();
    expect(await f.readFields()).toEqual(published);
    async function remove() {
      await openRelations(page);
      await followedRow(page).selectOption({ label: 'Ligne 1 · Alpha' });
      await button(timeline(page), 'Retirer la dépendance : bloque Ligne 2 · Bêta').click();
      await expect(visibleLink(page)).toHaveCount(0);
      await expect(visibleLink(viewer)).toBeVisible();
    }
    await remove();
    await button(panel(page), 'Annuler le brouillon').click();
    await expect(visibleLink(page)).toBeVisible();
    expect(f.sent).toHaveLength(1);
    await remove();
    await save(page).click();
    await expect(visibleLink(viewer)).toHaveCount(0);
    await expect.poll(f.readFields).toEqual({ ...published, rowLayout: { ids, edges: [] } });
    expect(f.sent).toHaveLength(2);
    expect(await f.snapshot()).toEqual({ revision: 2, objects: [f.object] });

    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(visibleLink(viewer)).toBeVisible();
    await expect.poll(f.readFields).toEqual(published);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect(visibleLink(viewer)).toHaveCount(0);
    await expect.poll(f.readFields).toEqual({ ...published, rowLayout: { ids, edges: [] } });
    expect(await f.snapshot()).toEqual({ revision: 4, objects: [f.object] });
  } finally { await context.close(); }
});

test('filtering invalidates an endpoint without hiding the complete graph from cycle detection', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const viewer = await context.newPage();
    const rows = [header,
      ['Orbite', '2032-03-05', '2032-03-08', 'Visible cadrage'],
      ['Passage', '2032-03-09', '2032-03-11', 'Interne'],
      ['Orbite', '2032-03-12', '2032-03-15', 'Visible traitement'],
      ['Annexe', '2032-03-18', '2032-03-20', 'Visible traitement'],
    ];
    const ids = rows.slice(1).map(() => randomUUID());
    const f = await setup(page, viewer, rows, { ids, edges: [[ids[0], ids[1]], [ids[1], ids[2]]] });
    await f.open(page);
    const before = await f.readFields();
    await search(page).fill('Visible');
    await expect(rowTitles(page)).toHaveText(['Orbite', 'Orbite', 'Annexe']);
    await openRelations(page);
    await expect(followedRow(page).getByRole('option')).toHaveText(['Choisir une ligne', 'Ligne 1 · Orbite', 'Ligne 3 · Orbite', 'Ligne 4 · Annexe']);
    await followedRow(page).selectOption({ label: 'Ligne 3 · Orbite' });
    await relationField(page, 'Sens de la dépendance').selectOption({ label: 'Bloque' });
    await otherRow(page).selectOption({ label: 'Ligne 1 · Orbite' });

    await search(page).fill('traitement');
    await expect(otherRow(page)).toHaveValue('');
    await expect(add(page)).toBeDisabled();
    await search(page).fill('Visible');
    await expect(followedRow(page)).toHaveValue(ids[2]);
    await expect(otherRow(page)).toHaveValue('');
    await expect(add(page)).toBeDisabled();
    await otherRow(page).selectOption({ label: 'Ligne 1 · Orbite' });
    await add(page).click();

    await expect(panel(page).getByRole('alert')).toContainText('Les dépendances ne peuvent pas former de boucle.');
    await expect(save(page)).toBeDisabled();
    expect(f.sent).toHaveLength(0);
    expect(await f.readFields()).toEqual(before);
    expect(await f.snapshot()).toEqual({ revision: 0, objects: [f.object] });
  } finally { await context.close(); }
});

