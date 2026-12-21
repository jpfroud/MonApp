import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText, tableRowLimit } from '../../server/table-text.mjs';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi, showObjectProperties } from './support.mjs';

const initial = [
  ['Projet', 'État', 'Décision'],
  ['Équipe service', 'Actif', 'Conserver la proposition'],
  ['Banque', 'Fermé', 'Prévision suivante'],
  ['Équipe support', 'Actif', 'À confirmer'],
];
const originalText = serializeTableText(initial);
const confirmedValue = 'Réponse prête pour la réunion';
const committedText = serializeTableText(initial.map((row, index) => index === 3 ? [row[0], row[1], confirmedValue] : row));

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const view = scope => scope.getByRole('region', { name: 'Données du tableau', exact: true });
const grid = scope => view(scope).getByRole('table', { name: 'Cellules du tableau', exact: true });
const expanded = page => page.getByRole('dialog', { name: 'Grille du tableau', exact: true });
const enlarge = scope => button(scope, 'Agrandir la grille');
const save = scope => button(view(scope), 'Enregistrer les cellules');
const filter = scope => view(scope).getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
const cell = (scope, address) => grid(scope).getByRole('textbox', { name: `Cellule ${address}`, exact: true });
const columns = scope => grid(scope).getByRole('columnheader');
const rowSelection = (scope, name) => grid(scope).getByRole('checkbox', { name, exact: true });

async function openBoard(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(grid(page)).toBeVisible();
}

async function expectViewSettings(scope) {
  await expect(filter(scope)).toHaveValue('equipe');
  await expect(columns(scope)).toHaveText(['A', 'C']);
  await expect(cell(scope, 'A3')).toHaveCount(0);
  await expect(cell(scope, 'A4')).toHaveValue('Équipe support');
  const columnB = view(scope).getByRole('checkbox', { name: 'Afficher la colonne B', exact: true });
  await expect(columnB).toBeVisible();
  await expect(columnB).not.toBeChecked();
  await expect(rowSelection(scope, 'Sélectionner la ligne 2')).toBeChecked();
  await expect.poll(() => rowSelection(scope, 'Sélectionner les lignes visibles').evaluate(input => input.indeterminate)).toBe(true);
}

test('expanded table shares the local draft, returns focus, and closes after live deletion for editors and readers', async ({ page, browser, baseURL }) => {
  test.setTimeout(110_000);
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Alix Prépare'), registerByApi(reader, 'Sacha Consulte')]);
    const object = { id: randomUUID(), type: 'table', x: 25, y: 50, w: 500, h: 280, text: originalText };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Réunion et grille agrandie', objects: [object] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');

    const writes = [];
    async function observe(tab, actor) {
      await tab.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
        const peer = route.connectToServer();
        route.onMessage(message => {
          const frame = JSON.parse(message.toString());
          if (frame.type?.startsWith('op')) writes.push({ actor, frame });
          peer.send(message);
        });
        peer.onMessage(message => route.send(message));
      });
    }
    await Promise.all([observe(page, 'writer'), observe(reader, 'reader')]);
    async function snapshot(tab) {
      const response = await tab.request.get(`/api/boards/${board.id}`);
      expect(response.status()).toBe(200);
      return await response.json();
    }
    async function expectScene(revision, text) {
      await expect.poll(async () => {
        const { revision, objects } = await snapshot(reader);
        return { revision, objects };
      }).toEqual({ revision, objects: text === null ? [] : [{ ...object, text }] });
    }
    await Promise.all([openBoard(page, board.id, object.id), openBoard(reader, board.id, object.id)]);
    await expect(enlarge(page)).toHaveAttribute('aria-haspopup', 'dialog');

    await view(page).getByRole('combobox', { name: 'Colonne du filtre', exact: true }).selectOption('0');
    await filter(page).fill('equipe');
    await view(page).getByText('Colonnes affichées', { exact: true }).click();
    await view(page).getByRole('checkbox', { name: 'Afficher la colonne B', exact: true }).uncheck();
    await rowSelection(page, 'Sélectionner la ligne 2').check();
    await cell(page, 'C4').fill('Brouillon dans les propriétés');
    await expectViewSettings(page);
    await expectScene(0, originalText);
    expect(writes).toHaveLength(0);

    await enlarge(page).click();
    const editorDialog = expanded(page);
    await expect(editorDialog).toBeVisible();
    await expect(view(page)).toHaveCount(1);
    await expect(button(editorDialog, 'Fermer')).toBeVisible();
    await expect.poll(() => editorDialog.evaluate(dialog => dialog.contains(document.activeElement))).toBe(true);
    await expectViewSettings(editorDialog);
    await expect(cell(editorDialog, 'C4')).toHaveValue('Brouillon dans les propriétés');
    await cell(editorDialog, 'C4').fill(confirmedValue);
    await cell(editorDialog, 'C4').press('Escape');
    await expect(editorDialog).toHaveCount(0);
    await expect(enlarge(page)).toBeFocused();
    await expectViewSettings(page);
    await expect(cell(page, 'C4')).toHaveValue(confirmedValue);

    await enlarge(reader).click();
    const readerDialog = expanded(reader);
    await expect(readerDialog).toBeVisible();
    await expect(columns(readerDialog)).toHaveText(['A', 'B', 'C']);
    await expect(filter(readerDialog)).toHaveValue('');
    await expect(save(readerDialog)).toHaveCount(0);
    await expect(grid(readerDialog).getByRole('textbox')).toHaveCount(0);
    await expect(grid(readerDialog).getByRole('cell', { name: 'À confirmer', exact: true })).toBeVisible();
    await expect(grid(readerDialog).getByRole('cell', { name: confirmedValue, exact: true })).toHaveCount(0);

    await enlarge(page).press('Enter');
    await expect(editorDialog).toBeVisible();
    await expectViewSettings(editorDialog);
    await expect(cell(editorDialog, 'C4')).toHaveValue(confirmedValue);
    await expectScene(0, originalText);
    expect(writes).toHaveLength(0);
    await save(editorDialog).click();
    await expect(view(editorDialog).getByRole('status').filter({ hasText: 'Cellules enregistrées.' })).toBeVisible();
    await expect(grid(readerDialog).getByRole('cell', { name: confirmedValue, exact: true })).toBeVisible();
    await expectScene(1, committedText);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ actor: 'writer', frame: {
      type: 'op', op: { kind: 'update', objectId: object.id, expectedText: originalText, patch: { text: committedText } },
    } });

    await cell(editorDialog, 'C4').fill('Brouillon avant le retrait');
    const otherTab = await page.context().newPage();
    try {
      await openBoard(otherTab, board.id, object.id);
      await showObjectProperties(otherTab, 'Liens et actions');
      await button(otherTab, 'Supprimer').click();
      await expectScene(2, null);
      await expect(editorDialog).toHaveCount(0);
      await expect(readerDialog).toHaveCount(0);
      await expect(enlarge(page)).toHaveCount(0);
      await expect(enlarge(reader)).toHaveCount(0);
    } finally { await otherTab.close(); }
    expect(writes).toHaveLength(1);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const [ownerAfter, readerAfter] = await Promise.all([snapshot(page), snapshot(reader)]);
    expect(ownerAfter.board.role).toBe('owner');
    expect(readerAfter.board.role).toBe('viewer');
    expect(readerAfter.draftScope).toBeUndefined();
    await button(reader, 'Rechercher').click();
    await expect(reader.getByRole('heading', { name: 'Plan du tableau', exact: true })).toBeVisible();
  } finally {
    await readerContext.close();
  }
});

test('expanded table keeps its actions in view while the data and settings scroll', async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 550 });
  await registerByApi(page, 'Camille Grille');
  const rows = [...initial, ...Array.from({ length: tableRowLimit - initial.length }, (_, index) => [`Projet ${index + 1}`, 'Actif', 'À examiner'])];
  const object = { id: randomUUID(), type: 'table', x: 25, y: 50, w: 500, h: 280, text: serializeTableText(rows) };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Tableau de suivi', objects: [object] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await openBoard(page, board.id, object.id);
  await enlarge(page).click();
  const dialog = expanded(page);
  const firstCell = cell(dialog, 'A1');
  await firstCell.focus();
  await expect(firstCell).toBeFocused();
  await expect(firstCell).toBeInViewport({ ratio: 1 });
  await expect(save(dialog)).toBeInViewport({ ratio: 1 });
  await expect(button(dialog, 'Exporter en CSV')).toBeInViewport({ ratio: 1 });
  await expect(button(dialog, 'Fermer')).toBeInViewport({ ratio: 1 });

  await page.setViewportSize({ width: 390, height: 600 });
  const calculations = view(dialog).getByText('Calculs de colonnes', { exact: true });
  await calculations.focus();
  await expect(calculations).toBeFocused();
  await expect(calculations).toBeInViewport({ ratio: 1 });
  await expect.poll(() => view(dialog).locator('.table-editor-body').evaluate(body => body.scrollTop)).toBeGreaterThan(0);
  expect(await dialog.evaluate(element => element.scrollTop)).toBe(0);
  await expect(save(dialog)).toBeInViewport({ ratio: 1 });
  await expect(button(dialog, 'Exporter en CSV')).toBeInViewport({ ratio: 1 });
  await expect(button(dialog, 'Fermer')).toBeInViewport({ ratio: 1 });

  await page.setViewportSize({ width: 390, height: 350 });
  await button(dialog, 'Fermer').focus();
  await calculations.focus();
  await expect(calculations).toBeFocused();
  await expect(calculations).toBeInViewport({ ratio: 1 });
  await expect.poll(() => dialog.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await page.setViewportSize({ width: 390, height: 600 });

  await firstCell.focus();
  await firstCell.fill(confirmedValue);
  await save(dialog).press('Enter');
  await expect(view(dialog).getByRole('status').filter({ hasText: 'Cellules enregistrées.' })).toBeInViewport({ ratio: 1 });
  await button(dialog, 'Fermer').press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(enlarge(page)).toBeFocused();
});
