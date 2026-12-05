import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const grid = scope => scope.getByRole('table', { name: 'Cellules du tableau', exact: true });
const input = (scope, address) => scope.getByRole('textbox', { name: `Cellule ${address}`, exact: true });
const composer = scope => scope.getByRole('region', { name: 'Mise en forme de la cellule B2', exact: true });

async function openGrid(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(grid(view)).toBeVisible();
  return view;
}

async function applyBold(draft, includedText) {
  const field = input(draft, 'B2');
  await expect(field).toBeFocused();
  await field.press('Home');
  for (let index = 0; index < includedText.length; index += 1) await field.press('Shift+ArrowRight');
  await button(draft, 'Gras').click();
  const preview = draft.locator('.table-rich-cell-preview');
  await expect(preview.getByText(includedText, { exact: true })).toHaveCSS('font-weight', '700');
}

test('a typed text cell confirms stable row and column identities and paints its format for a reader', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Lou Texte grille'), registerByApi(reader, 'Ari Lecture grille')]);
    const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 540, h: 300,
      text: serializeTableText([['Projet', 'Suivi', 'Échéance'], ['Équipe Alpha', 'Retrouver la note', '2026-12-05'], ['Équipe Bêta', 'Voisin intact', '']]) };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Cellules riches de recette', objects: [object] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const sent = [];
    await page.routeWebSocket(url => url.pathname === `/api/boards/${board.id}/live`, route => {
      const peer = route.connectToServer();
      route.onMessage(message => {
        const frame = JSON.parse(message.toString('utf8'));
        if (frame.type === 'op-rich-cell') sent.push(frame.op);
        peer.send(message);
      });
    });

    const [edit, view] = await Promise.all([openGrid(page, board.id, object.id), openGrid(reader, board.id, object.id)]);
    await edit.getByText('Modifier les colonnes du tableau', { exact: true }).click();
    await edit.getByRole('combobox', { name: 'Colonne à modifier dans le tableau' }).selectOption('2');
    await edit.getByRole('combobox', { name: 'Type de la colonne C' }).selectOption('date');
    await button(edit, 'Enregistrer les cellules').click();
    await expect(grid(view).getByRole('columnheader').nth(1)).toHaveText(/^B\s*Texte$/u);
    await input(grid(edit), 'B2').focus();
    await page.keyboard.press('Tab');
    const format = button(edit, 'Mettre en forme la cellule B2');
    await expect(format).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(composer(edit)).toBeVisible();
    await applyBold(composer(edit), 'Retrouver');
    await button(composer(edit), 'Terminer').click();
    await expect(composer(edit)).toHaveCount(0);
    await expect(button(edit, 'Modifier la cellule B2')).toBeFocused();
    await expect(grid(view).getByText('Retrouver', { exact: true })).toHaveCSS('font-weight', '700');
    await expect(grid(view).getByText('Voisin intact', { exact: true })).toBeVisible();
    await expect(button(view, 'Modifier la cellule B2')).toHaveCount(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ objectId: object.id, expectedText: 'Retrouver la note', text: 'Retrouver la note', expectedTextFormat: null,
      rowId: sent[0].expectedTableFields.rowLayout.ids[0], columnId: sent[0].expectedTableFields.fields[1].id,
      textFormat: { version: 1, label: { basis: 'Retrouver la note', runs: [{ start: 0, end: 9, bold: true }] } } });

    const reloaded = await openGrid(reader, board.id, object.id);
    await expect(grid(reloaded).getByText('Retrouver', { exact: true })).toHaveCSS('font-weight', '700');
    await button(edit, 'Modifier la cellule B2').click();
    await button(composer(edit), 'Retirer la mise en forme de la cellule').click();
    await button(composer(edit), 'Terminer').click();
    await expect(grid(reloaded).getByText('Retrouver la note', { exact: true })).toBeVisible();
    expect(sent).toHaveLength(2);
    expect(sent[1].textFormat).toBeNull();
  } finally { await readerContext.close(); }
});
