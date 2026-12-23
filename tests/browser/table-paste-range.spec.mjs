import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const initial = [
  ['Projet', 'Code', 'Rang', 'Synthèse'],
  ['Dossier un', 'Inclure', '8', 'Ancien un'],
  ['Dossier filtré', 'Écarter', '99', 'Témoin intact'],
  ['Dossier trois', 'Inclure', '23', 'Ancien trois'],
  ['Dossier quatre', 'Inclure', '15', 'Ancien quatre'],
  ['Inclure', 'Écarter', '80', 'Attention à la colonne du filtre'],
];
const originalText = serializeTableText(initial);
const multiline = 'Réponse "citée"\nSuite du bloc';
const finalRows = [
  initial[0],
  ['Nouveau dossier un', 'Inclure', '8', 'Ancien un'],
  initial[2],
  ['Dossier trois', 'Inclure', '42', multiline],
  ['Nouveau dossier quatre', 'Inclure', '', 'Partager le retour'],
  initial[5],
];
const finalText = serializeTableText(finalRows);

const button = (view, name) => view.getByRole('button', { name, exact: true });
const combo = (view, name) => view.getByRole('combobox', { name, exact: true });
const grid = view => view.getByRole('table', { name: 'Cellules du tableau', exact: true });
const cell = (view, address) => grid(view).getByRole('textbox', { name: `Cellule ${address}`, exact: true });
const save = view => button(view, 'Enregistrer les cellules');

async function openGrid(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(grid(view)).toBeVisible();
  return view;
}

async function paste(target, text, html) {
  return target.evaluate((input, { text, html }) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    if (html) data.setData('text/html', html);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    // Firefox can ignore clipboardData from the synthetic event initializer.
    Object.defineProperty(event, 'clipboardData', { value: data });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  }, { text, html });
}

const visibleCells = view => grid(view).getByRole('textbox').evaluateAll(cells =>
  cells.map(input => [input.getAttribute('aria-label'), input.value]));

test('pasting a table block follows the displayed rows and columns and saves one guarded edit', async ({ page, browser, baseURL }) => {
  test.setTimeout(110_000);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Alix Colle'), registerByApi(reader, 'Noa Consulte')]);
    // Assez haut pour ce qui est collé : la taille des cellules suit leur texte, ce n’est pas l’objet de cet essai.
    const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 520, h: 480, text: originalText };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Collage suivi', objects: [object] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');

    const sent = [];
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      const peer = route.connectToServer();
      route.onMessage(message => {
        const frame = JSON.parse(message.toString());
        if (frame.type?.startsWith('op')) sent.push(frame);
        peer.send(message);
      });
      peer.onMessage(message => route.send(message));
    });
    async function snapshot() {
      const result = await reader.request.get(`/api/boards/${board.id}`);
      expect(result.status()).toBe(200);
      const { revision, objects } = await result.json();
      return { revision, objects };
    }
    const scene = (revision, text) => ({ revision, objects: [{ ...object, text }] });
    const [edit, viewOnly] = await Promise.all([openGrid(page, board.id, object.id), openGrid(reader, board.id, object.id)]);
    await expect(grid(viewOnly).getByRole('textbox')).toHaveCount(0);
    await expect(save(viewOnly)).toHaveCount(0);

    await edit.getByText('Colonnes affichées', { exact: true }).click();
    await edit.getByRole('checkbox', { name: 'Afficher la colonne B', exact: true }).uncheck();
    await button(edit, 'Monter la colonne D').click();
    await expect(grid(edit).getByRole('columnheader')).toHaveText(['A', 'D', 'C']);
    await combo(edit, 'Colonne du filtre').selectOption('1');
    await edit.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true }).fill('inclure');
    await combo(edit, 'Colonne du tri').selectOption('2');
    await combo(edit, 'Sens du tri').selectOption('desc');
    const firstColumn = grid(edit).getByRole('textbox', { name: /^Cellule A\d+$/u });
    await expect.poll(() => firstColumn.evaluateAll(cells => cells.map(input => input.getAttribute('aria-label'))))
      .toEqual(['Cellule A1', 'Cellule A4', 'Cellule A5', 'Cellule A2']);
    await expect(cell(edit, 'B4')).toHaveCount(0);
    await expect(cell(edit, 'A3')).toHaveCount(0);

    const vanilla = 'Première ligne de note\nDeuxième ligne de note';
    expect(await paste(cell(edit, 'D4'), vanilla)).toBe(false);
    await expect(cell(edit, 'D4')).toHaveValue('Ancien trois');
    await expect(save(edit)).toBeDisabled();
    const beforeOverflow = await visibleCells(edit);
    const overflow = 'Le premier texte peut tenir\tLe second non\r\nDeuxième ligne\tDébordement';
    expect(await paste(cell(edit, 'C4'), overflow)).toBe(true);
    await expect(edit.getByRole('alert')).toHaveText('Le bloc dépasse les cellules visibles. Affichez plus de lignes ou de colonnes.');
    expect(await visibleCells(edit)).toEqual(beforeOverflow);
    await expect(save(edit)).toBeDisabled();

    const rectangular = '"Réponse ""citée""\nSuite du bloc"\t42\r\nPartager le retour\t';
    expect(await paste(cell(edit, 'D4'), rectangular)).toBe(true);
    await expect(cell(edit, 'D4')).toHaveValue(multiline);
    await expect(cell(edit, 'C4')).toHaveValue('42');
    await expect(cell(edit, 'D5')).toHaveValue('Partager le retour');
    await expect(cell(edit, 'C5')).toHaveValue('');
    await expect(cell(edit, 'D2')).toHaveValue('Ancien un');
    await expect(edit.getByRole('alert')).toHaveCount(0);

    const html = '<table><tr><td>HTML 1</td></tr><tr><td>HTML 2</td></tr></table>';
    expect(await paste(cell(edit, 'A5'), 'Nouveau dossier quatre\r\nNouveau dossier un', html)).toBe(true);
    await expect(cell(edit, 'A5')).toHaveValue('Nouveau dossier quatre');
    await expect(cell(edit, 'A2')).toHaveValue('Nouveau dossier un');
    const draft = await visibleCells(edit);
    expect(await paste(cell(edit, 'D2'), 'Début\tRefus\r\nFin\tRefus')).toBe(true);
    await expect(edit.getByRole('alert')).toHaveText('Le bloc dépasse les cellules visibles. Affichez plus de lignes ou de colonnes.');
    expect(await visibleCells(edit)).toEqual(draft);
    await expect(save(edit)).toBeEnabled();

    expect(await snapshot()).toEqual(scene(0, originalText));
    expect(sent).toHaveLength(0);
    await expect(grid(viewOnly).getByRole('cell', { name: 'Ancien trois', exact: true })).toBeVisible();
    await expect(grid(viewOnly).getByRole('cell', { name: 'Nouveau dossier un', exact: true })).toHaveCount(0);
    await save(edit).click();
    await expect(edit.getByRole('status').filter({ hasText: 'Cellules enregistrées.' })).toBeVisible();
    await expect.poll(snapshot).toEqual(scene(1, finalText));
    await expect(grid(viewOnly).getByRole('cell', { name: 'Nouveau dossier un', exact: true })).toBeVisible();
    await expect(grid(viewOnly).getByRole('cell', { name: 'Témoin intact', exact: true })).toBeVisible();
    await expect(grid(viewOnly).getByRole('cell', { name: 'Partager le retour', exact: true })).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'op', op: {
      kind: 'update', objectId: object.id, expectedText: originalText, patch: { text: finalText },
    } });
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(snapshot).toEqual(scene(2, originalText));
    await expect(grid(viewOnly).getByRole('cell', { name: 'Ancien trois', exact: true })).toBeVisible();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ type: 'op', op: {
      kind: 'update', objectId: object.id, expectedText: finalText, patch: { text: originalText },
    } });
  } finally {
    await context.close();
  }
});
