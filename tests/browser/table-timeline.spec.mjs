import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const rows = [
  ['Projet', 'Début', 'Fin', 'Équipe'],
  ['Alpha', '2032-03-05', '2032-03-20', 'Design'],
  ['Bêta', '2032-03-12', '', 'Ingénierie'],
  ['Gamma', '2032-04-04', '2032-04-08', 'Ingénierie'],
  ['Delta', '2032-03-18', '2032-03-02', 'Design'],
];
const panel = page => page.getByRole('region', { name: 'Données du tableau', exact: true });
const button = (where, name) => where.getByRole('button', { name, exact: true });
const timeline = where => where.getByRole('region', { name: 'Chronologie des lignes', exact: true });
const currentRows = where => where.getByRole('list', { name: 'Lignes dans cette période', exact: true }).getByRole('listitem');

test('a table timeline uses typed dates, filters and a stable period while a remote date changes', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Lou Chronologie'), registerByApi(reader, 'Ari Calendrier')]);
    const object = { id: randomUUID(), type: 'table', x: -40, y: 60, w: 580, h: 310, text: serializeTableText(rows) };
    const fields = ['text', 'date', 'date', 'text'].map(kind => ({ id: randomUUID(), kind }));
    const response = await page.request.post('/api/boards/import', { data: {
      name: 'Recette calendrier de grille', objects: [object], tableFields: [{ objectId: object.id, fields }],
    } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, email, 'viewer');
    const url = '/?board=' + board.id + '#object=' + object.id;
    await Promise.all([page.goto(url), reader.goto(url)]);
    for (const actor of [page, reader]) {
      await expect(actor.locator('#connection-status')).toContainText('En direct');
      await showObjectProperties(actor);
      await expect(panel(actor).getByRole('table', { name: 'Cellules du tableau', exact: true })).toBeVisible();
      await button(panel(actor), 'Chronologie').click();
    }
    const edit = timeline(panel(page));
    const read = timeline(panel(reader));
    await expect(currentRows(read)).toHaveCount(2);
    await expect(currentRows(read).first()).toContainText('Alpha');
    await expect(currentRows(read).last()).toContainText('Bêta');
    await expect(read.getByText('Hors période · 1', { exact: true })).toBeVisible();
    await read.getByText('Sans période valide · 1', { exact: true }).click();
    await expect(read.getByText('Delta', { exact: true })).toBeVisible();
    await expect(edit.getByRole('combobox', { name: 'Date de début', exact: true }).getByRole('option')).toHaveText(['Début', 'Fin']);
    await expect(edit.getByRole('combobox', { name: 'Date de fin', exact: true }).getByRole('option')).toHaveText(['Date unique', 'Fin']);
    await expect(button(panel(reader), 'Enregistrer les cellules')).toHaveCount(0);

    const filter = panel(page).getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
    await filter.fill('ingénierie');
    await expect(currentRows(edit)).toHaveCount(1);
    await expect(currentRows(edit).first()).toContainText('Bêta');
    await button(edit, 'Suivante').click();
    await expect(currentRows(edit).first()).toContainText('Gamma');
    await button(edit, 'Précédente').click();
    await filter.fill('');

    const before = await reader.request.get('/api/boards/' + board.id);
    expect((await before.json()).revision).toBe(0);
    await button(panel(page), 'Grille').click();
    await panel(page).getByLabel('Cellule B2', { exact: true }).fill('2032-04-05');
    await panel(page).getByLabel('Cellule C2', { exact: true }).fill('2032-04-20');
    await button(panel(page), 'Enregistrer les cellules').click();
    await expect(currentRows(read)).toHaveCount(1);
    await expect(currentRows(read).first()).toContainText('Bêta');
    await expect(read.getByText('Hors période · 2', { exact: true })).toBeVisible();
    await button(read, 'Suivante').click();
    await expect(currentRows(read)).toHaveCount(2);
    await expect(currentRows(read).first()).toContainText('Alpha');
    await expect(currentRows(read).last()).toContainText('Gamma');
    const saved = await reader.request.get('/api/boards/' + board.id);
    const state = await saved.json();
    expect(state.revision).toBe(1);
    expect(state.objects[0].id).toBe(object.id);
    expect(state.objects[0].text).toContain('2032-04-20');
  } finally { await context.close(); }
});

test('a reader sees only the current dated row dependencies and can read them with the keyboard', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Lou Liens'), registerByApi(reader, 'Ari Liens')]);
    const object = { id: randomUUID(), type: 'table', x: -40, y: 60, w: 580, h: 310, text: serializeTableText(rows) };
    const fields = ['text', 'date', 'date', 'text'].map(kind => ({ id: randomUUID(), kind }));
    const ids = rows.slice(1).map(() => randomUUID());
    const rowLayout = { ids, edges: ids.slice(1).map(id => [ids[0], id]) };
    const response = await page.request.post('/api/boards/import', { data: {
      name: 'Dépendances de la chronologie de grille', objects: [object],
      tableFields: [{ objectId: object.id, fields }], tableRowLayouts: [{ objectId: object.id, rowLayout }],
    } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, email, 'viewer');
    const url = '/?board=' + board.id + '#object=' + object.id;
    await Promise.all([page.goto(url), reader.goto(url)]);
    for (const actor of [page, reader]) {
      await expect(actor.locator('#connection-status')).toContainText('En direct');
      await showObjectProperties(actor);
    }
    await button(panel(reader), 'Chronologie').click();

    const read = timeline(panel(reader));
    const arrow = read.locator('.table-timeline-connections');
    const summary = read.getByText('Dépendances visibles (1)', { exact: true });
    await expect(arrow).toHaveAttribute('aria-hidden', 'true');
    await expect(arrow).toHaveCSS('pointer-events', 'none');
    await expect.poll(() => arrow.evaluate(canvas => {
      const { width, height } = canvas;
      const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
      return pixels.some((channel, index) => index % 4 === 3 && channel !== 0);
    })).toBe(true);
    await reader.bringToFront();
    await summary.focus();
    await expect(summary).toBeFocused();
    await reader.keyboard.press('Enter');
    await expect(read.getByRole('list', { name: 'Dépendances visibles' }).getByRole('listitem')).toHaveText(['Alpha précède Bêta']);
    await expect(button(read, 'Modifier les dates')).toHaveCount(0);

    const filter = panel(reader).getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
    await filter.fill('ingénierie');
    await expect(summary).toHaveCount(0);
    await expect(arrow).toHaveCount(0);
    await filter.fill('');
    await expect(summary).toBeVisible();
    await button(read, 'Suivante').click();
    await expect(currentRows(read)).toHaveText([/Gamma/]);
    await expect(arrow).toHaveCount(0);
    await button(read, 'Précédente').click();
    await expect(summary).toBeVisible();

    const readSnapshot = async () => (await reader.request.get('/api/boards/' + board.id)).json();
    expect((await readSnapshot()).revision).toBe(0);
    const editor = panel(page);
    await page.bringToFront();
    await button(editor, 'Chronologie').click();
    const editableTimeline = timeline(editor);
    await expect(editableTimeline.locator('.table-timeline-connections')).toBeVisible();
    await button(editableTimeline, 'Modifier les dates').click();
    await editableTimeline.getByLabel('Début de la période', { exact: true }).fill('2032-03-07');
    await button(editableTimeline, 'Appliquer au brouillon').click();
    await button(editor, 'Enregistrer les cellules').click();
    await expect.poll(async () => (await readSnapshot()).objects[0].text).toContain('2032-03-07');
    await expect(arrow).toBeVisible();
    await button(editor, 'Grille').click();
    await editor.getByText('Dépendances entre les lignes', { exact: true }).click();
    await button(editor, 'Retirer la dépendance : bloque Ligne 2 · Bêta').click();
    await expect(summary).toBeVisible();
    await button(editor, 'Enregistrer les cellules').click();
    await expect(arrow).toHaveCount(0);
    await expect.poll(async () => (await readSnapshot()).revision).toBe(2);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(summary).toBeVisible();
    await expect(arrow).toBeVisible();
  } finally { await context.close(); }
});
