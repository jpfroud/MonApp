import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi } from './support.mjs';

const records = [
  ['Projet', 'Début', 'Fin', 'Équipe'],
  ['Alpha', '2032-03-05', '2032-03-20', 'Design'],
  ['Bêta', '2032-03-12', '', 'Ingénierie'],
  ['Gamma', '', '', 'Design'],
];
const text = serializeTableText(records);
const panel = page => page.getByRole('region', { name: 'Données du tableau', exact: true });
const timeline = page => panel(page).getByRole('region', { name: 'Chronologie des lignes', exact: true });
const form = page => timeline(page).getByRole('form', { name: 'Modifier les dates d’une ligne', exact: true });
const button = (where, name) => where.getByRole('button', { name, exact: true });
const save = page => button(panel(page), 'Enregistrer les cellules');
const editDates = page => button(timeline(page), 'Modifier les dates');
const stage = page => button(form(page), 'Appliquer au brouillon');
const start = page => form(page).getByLabel('Début de la période', { exact: true });
const end = page => form(page).getByLabel('Fin de la période', { exact: true });
const period = page => timeline(page).locator('.table-timeline-period');
const row = (page, name) => timeline(page).getByRole('list', { name: 'Lignes dans cette période', exact: true })
  .getByRole('listitem').filter({ hasText: name });

async function fixture(page, peer, role) {
  const [, email] = await Promise.all([registerByApi(page, 'Lou Dates'), registerByApi(peer, 'Ari Planning')]);
  const object = { id: randomUUID(), type: 'table', x: -40, y: 50, w: 570, h: 310, text };
  const fields = ['text', 'date', 'date', 'text'].map(kind => ({ id: randomUUID(), kind }));
  const ids = records.slice(1).map(() => randomUUID());
  const rowLayout = { ids, edges: [[ids[0], ids[2]]] };
  const imported = await page.request.post('/api/boards/import', { data: {
    name: 'Dates de la recette', objects: [object], tableFields: [{ objectId: object.id, fields }],
    tableRowLayouts: [{ objectId: object.id, rowLayout }],
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await grantByApi(page, board.id, email, role);
  const path = '/api/boards/' + board.id;
  const sent = [];
  await page.routeWebSocket(target => target.pathname === path + '/live', route => {
    const server = route.connectToServer();
    route.onMessage(message => {
      const frame = JSON.parse(String(message));
      if (frame.type === 'op') sent.push(frame.op);
      server.send(message);
    });
    server.onMessage(message => route.send(message));
  });
  async function snapshot() {
    const response = await peer.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, objects };
  }
  async function readFields() {
    const response = await peer.request.get(path + '/table-fields/' + object.id, { headers: { 'X-MonApp-Table-Relations': '1' } });
    expect(response.status()).toBe(200);
    return response.json();
  }
  async function open(where) {
    await where.goto('/?board=' + board.id + '#object=' + object.id);
    await expect(where.locator('#connection-status')).toContainText('En direct');
    await expect(panel(where).getByRole('table', { name: 'Cellules du tableau', exact: true })).toBeVisible();
  }
  return { boardId: board.id, object, fields, rowLayout, sent, snapshot, readFields, open };
}

async function begin(page) {
  await editDates(page).press('Enter');
  await expect(form(page).getByRole('combobox', { name: 'Ligne à planifier', exact: true })).toBeFocused();
}

test('timeline dates enter the shared draft together while readers and row identities stay intact', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const viewer = await context.newPage();
    const f = await fixture(page, viewer, 'viewer');
    await Promise.all([f.open(page), f.open(viewer)]);
    const before = await f.readFields();
    expect(before).toMatchObject({ fields: f.fields, rowLayout: f.rowLayout });
    await button(panel(page), 'Chronologie').click();
    await button(panel(viewer), 'Chronologie').click();
    await expect(row(page, 'Alpha')).toBeVisible();
    await expect(row(viewer, 'Alpha')).toBeVisible();
    await expect(editDates(viewer)).toHaveCount(0);
    await expect(form(viewer)).toHaveCount(0);
    await expect(save(viewer)).toHaveCount(0);
    const controls = [panel(page).getByRole('searchbox', { name: 'Filtrer les lignes', exact: true }),
      timeline(page).getByLabel('Aller à la date', { exact: true }), timeline(page).getByRole('combobox', { name: 'Échelle', exact: true })];
    for (const control of controls) await expect(control).toBeVisible();
    const borders = await Promise.all(controls.map(control => control.evaluate(element => getComputedStyle(element).borderColor)));
    expect(new Set(borders).size).toBe(1);
    const originalPeriod = await period(page).textContent();

    await page.bringToFront();
    await begin(page);
    await expect(start(page)).toHaveValue('2032-03-05');
    await expect(end(page)).toHaveValue('2032-03-20');
    await start(page).fill('2032-04-04');
    await stage(page).press('Enter');
    await expect(form(page).getByRole('alert')).toContainText('La date de début doit précéder ou égaler la date de fin.');
    await expect(save(page)).toBeDisabled();
    await expect(row(page, 'Alpha')).toBeVisible();
    expect(await f.snapshot()).toEqual({ revision: 0, objects: [f.object] });
    expect(f.sent).toHaveLength(0);

    await end(page).fill('2032-04-12');
    await stage(page).press('Enter');
    await expect(form(page)).toHaveCount(0);
    await expect(editDates(page)).toBeFocused();
    await expect(timeline(page).getByRole('status')).toContainText('Dates appliquées au brouillon.');
    await expect(period(page)).toHaveText(originalPeriod);
    await expect(row(page, 'Alpha')).toHaveCount(0);
    await expect(timeline(page).getByText('Hors période · 1', { exact: true })).toBeVisible();
    await expect(row(viewer, 'Alpha')).toBeVisible();
    expect(f.sent).toHaveLength(0);

    await begin(page);
    const choice = form(page).getByRole('combobox', { name: 'Ligne à planifier', exact: true });
    await expect(choice.getByRole('option')).toHaveText(['Alpha · ligne 2', 'Bêta · ligne 3', 'Gamma · ligne 4']);
    await choice.selectOption({ label: 'Alpha · ligne 2' });
    await expect(start(page)).toHaveValue('2032-04-04');
    await expect(end(page)).toHaveValue('2032-04-12');
    await choice.press('Escape');
    await expect(form(page)).toHaveCount(0);
    await expect(editDates(page)).toBeFocused();

    await save(page).click();
    const changed = serializeTableText(records.map((cells, index) => index === 1 ? [cells[0], '2032-04-04', '2032-04-12', cells[3]] : cells));
    await expect.poll(f.snapshot).toEqual({ revision: 1, objects: [{ ...f.object, text: changed }] });
    await expect(row(viewer, 'Alpha')).toHaveCount(0);
    await expect(period(page)).toHaveText(originalPeriod);
    await button(timeline(viewer), 'Suivante').click();
    await expect(row(viewer, 'Alpha')).toBeVisible();
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]).toMatchObject({ kind: 'update', objectId: f.object.id,
      expectedText: text, expectedTableFields: before,
      patch: { text: changed, tableFields: f.fields, tableRowLayout: f.rowLayout } });
    expect(await f.readFields()).toEqual(before);

    await button(panel(page), 'Grille').click();
    await expect(panel(page).getByLabel('Cellule B2', { exact: true })).toHaveValue('2032-04-04');
    await expect(panel(page).getByLabel('Cellule C2', { exact: true })).toHaveValue('2032-04-12');
  } finally { await context.close(); }
});

test('a remote update fences both the inline dates and the table draft until explicitly reloaded', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const f = await fixture(page, peer, 'editor');
    await Promise.all([f.open(page), f.open(peer)]);
    await button(panel(page), 'Chronologie').click();
    await begin(page);
    await start(page).fill('2032-03-04');
    await panel(peer).getByLabel('Cellule C2', { exact: true }).fill('2032-03-24');
    await save(peer).click();
    const refresh = button(form(page), 'Actualiser les dates de la ligne');
    await expect(refresh).toBeEnabled();
    await expect(stage(page)).toBeDisabled();
    await expect(save(page)).toBeDisabled();
    expect(f.sent).toHaveLength(0);
    await refresh.click();
    await expect(start(page)).toHaveValue('2032-03-05');
    await expect(end(page)).toHaveValue('2032-03-24');

    const originalPeriod = await period(page).textContent();
    await button(form(page), 'Effacer les dates').click();
    await expect(start(page)).toHaveValue('');
    await expect(end(page)).toHaveValue('');
    await stage(page).click();
    await expect(row(page, 'Alpha')).toHaveCount(0);
    await expect(timeline(page).getByText('Sans période valide · 2', { exact: true })).toBeVisible();
    await expect(period(page)).toHaveText(originalPeriod);

    await panel(peer).getByLabel('Cellule D4', { exact: true }).fill('Données confirmées');
    await save(peer).click();
    await expect(panel(page).getByRole('alert').filter({ hasText: 'Le tableau a changé depuis le début de votre saisie.' })).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await expect(editDates(page)).toBeDisabled();
    expect(f.sent).toHaveLength(0);
    await button(panel(page), 'Recharger les cellules').click();
    await expect(row(page, 'Alpha')).toBeVisible();
    await expect(period(page)).toHaveText(originalPeriod);
    await begin(page);
    await expect(start(page)).toHaveValue('2032-03-05');
    await expect(end(page)).toHaveValue('2032-03-24');
    expect((await f.snapshot()).revision).toBe(2);
  } finally { await context.close(); }
});

test('replacing a stable row identity without changing cell text requires a new row choice', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  let writer;
  try {
    const peer = await context.newPage();
    const f = await fixture(page, peer, 'editor');
    const before = await f.readFields();
    await f.open(page);
    await button(panel(page), 'Chronologie').click();
    await begin(page);
    await start(page).fill('2032-03-03');
    const calendar = form(page).getByRole('combobox', { name: 'Ligne à planifier', exact: true });
    await expect(calendar).toHaveValue('1');

    const cookie = (await context.cookies(baseURL)).find(item => item.name === 'monapp_session');
    writer = connectBoard(baseURL, f.boardId, cookie.name + '=' + cookie.value);
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    const newId = randomUUID();
    const newLayout = { ids: [newId, ...f.rowLayout.ids.slice(1)], edges: [[newId, f.rowLayout.ids[2]]] };
    const operation = { id: randomUUID(), kind: 'update', objectId: f.object.id,
      expectedText: text, expectedTableFields: before,
      patch: { text, tableFields: f.fields, tableRowLayout: newLayout } };
    writer.send({ type: 'op', op: operation, draftScope });
    const applied = await writer.next(message => message.op?.id === operation.id || message.opId === operation.id);
    expect(applied.type, applied.code).toBe('op');
    expect(await f.snapshot()).toEqual({ revision: 1, objects: [f.object] });
    await expect(calendar).toHaveValue('');
    await expect(button(form(page), 'Actualiser les dates de la ligne')).toBeDisabled();
    await expect(stage(page)).toBeDisabled();
    await expect(save(page)).toBeDisabled();
    expect(f.sent).toHaveLength(0);

    await calendar.selectOption({ label: 'Alpha · ligne 2' });
    await expect(start(page)).toHaveValue('2032-03-05');
    await start(page).fill('2032-03-03');
    await stage(page).click();
    await save(page).click();
    await expect.poll(async () => (await f.snapshot()).revision).toBe(2);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0].expectedTableFields.rowLayout).toEqual(newLayout);
    expect(await f.readFields()).toMatchObject({ rowLayout: newLayout });
  } finally { await writer?.close(); await context.close(); }
});
