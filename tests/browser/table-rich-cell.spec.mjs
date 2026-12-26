import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties, openBoardSearch } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const grid = scope => scope.getByRole('table', { name: 'Cellules du tableau', exact: true });
const input = (scope, address) => scope.getByRole('textbox', { name: `Cellule ${address}`, exact: true });
const composer = scope => scope.getByRole('region', { name: 'Mise en forme de la cellule B2', exact: true });

async function openGrid(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(grid(view)).toBeVisible();
  return view;
}

async function initializeGridDate(editor, reader) {
  await editor.getByText('Modifier les colonnes du tableau', { exact: true }).click();
  await editor.getByRole('combobox', { name: 'Colonne à modifier dans le tableau' }).selectOption('2');
  await editor.getByRole('combobox', { name: 'Type de la colonne C' }).selectOption('date');
  await button(editor, 'Enregistrer les cellules').click();
  await expect(grid(reader).getByRole('columnheader').nth(1)).toHaveText(/^B\s*Texte$/u);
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

test.describe(() => {
  // Le service worker cacherait à WebKit la requête à retenir.
  test.use({ serviceWorkers: 'block' });

  test('a cell chosen before the column types arrive can be formatted once they do', async ({ page }) => {
    await registerByApi(page, 'Colonnes tardives');
    const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 540, h: 300, text: serializeTableText([['Projet', 'Suivi', 'Échéance'], ['Alpha', 'Préparer', '2026-12-05']]) };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Colonnes tardives', objects: [object] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    const first = await openGrid(page, board.id, object.id);
    await initializeGridDate(first, first);
    const release = Promise.withResolvers();
    let asked = 0;
    await page.route(url => url.pathname.includes('/table-fields/'), async route => { asked += 1; await release.promise; await route.continue(); });
    await page.reload();
    const edit = await openGrid(page, board.id, object.id);
    await expect.poll(() => asked).toBeGreaterThan(0);
    await input(grid(edit), 'B2').focus();
    await expect(button(edit, 'Mettre en forme la cellule B2')).toHaveCount(0);
    release.resolve();
    await button(edit, 'Mettre en forme la cellule B2').click();
    await expect(input(composer(edit), 'B2')).toHaveValue('Préparer');
  });
});

test('a cell list continues and indents by keyboard and survives confirmation, undo and reload', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Cellule avec liste'), registerByApi(reader, 'Lecteur de liste')]);
    const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 540, h: 300,
      text: serializeTableText([['Projet', 'Suivi', 'Échéance'], ['Équipe Alpha', 'Préparer', '2026-12-05'], ['Équipe Bêta', 'Voisin intact', '']]) };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Liste de cellule', objects: [object] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const [edit, view] = await Promise.all([openGrid(page, board.id, object.id), openGrid(reader, board.id, object.id)]);
    await initializeGridDate(edit, view);
    await input(grid(edit), 'B2').focus();
    await button(edit, 'Mettre en forme la cellule B2').click({ timeout: 5000 });
    const draft = composer(edit);
    const field = input(draft, 'B2');
    await button(draft, 'Liste numérotée').click();
    await field.press('End');
    await field.press('Enter');
    await field.pressSequentially('Consulter');
    await field.press('Tab');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Préparer\nConsulter');
    const preview = draft.locator('.table-rich-cell-list-prefix');
    await expect(preview).toHaveText(['1.', '1.']);
    await expect(preview.nth(1)).toHaveAttribute('style', /margin-inline-start:\s*1em/u);
    await field.press('Shift+Tab');
    await expect(preview).toHaveText(['1.', '2.']);
    await field.press('Tab');
    await field.press('Enter');
    await field.pressSequentially('Lire');
    await field.press('Tab');
    await expect(preview.nth(2)).toHaveAttribute('style', /margin-inline-start:\s*2em/u);
    await field.press('Tab');
    await expect(button(draft, 'Liste à puces')).toBeFocused();
    await expect(preview).toHaveText(['1.', '1.', '1.']);
    await button(draft, 'Terminer').click();
    await expect(draft).toHaveCount(0);
    await expect(grid(view).locator('.table-rich-cell-list-prefix')).toHaveText(['1.', '1.', '1.']);
    await expect(grid(view).getByText('Voisin intact', { exact: true })).toBeVisible();
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(grid(view).locator('.table-rich-cell-list-prefix')).toHaveCount(0);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect(grid(view).locator('.table-rich-cell-list-prefix')).toHaveText(['1.', '1.', '1.']);
    const reloaded = await openGrid(reader, board.id, object.id);
    await expect(grid(reloaded).locator('.table-rich-cell-list-prefix')).toHaveText(['1.', '1.', '1.']);
  } finally { await readerContext.close(); }
});

test('a reader opens only the confirmed cell link and sees its removal in the same grid', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Cellule avec lien'), registerByApi(reader, 'Lecture des liens')]);
    const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 540, h: 300,
      text: serializeTableText([['Projet', 'Suivi', 'Échéance'], ['Équipe Alpha', 'Portail', '2026-12-05']]) };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Liens dans les cellules', objects: [object] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const [edit, view] = await Promise.all([openGrid(page, board.id, object.id), openGrid(reader, board.id, object.id)]);
    await initializeGridDate(edit, view);
    await input(grid(edit), 'B2').focus();
    await button(edit, 'Mettre en forme la cellule B2').click({ timeout: 5000 });
    const draft = composer(edit);
    const field = input(draft, 'B2');
    const href = 'https://links.example.test/cellule';
    const requests = [];
    await readerContext.route(href, async route => {
      requests.push({ href: route.request().url(), referer: route.request().headers().referer ?? '' });
      await route.fulfill({ contentType: 'text/html', body: '<title>Page témoin</title>' });
    });
    const selectPortail = async () => { await field.press('Home'); await field.press('Shift+End'); };
    const readerLinks = button(view, 'Liens de la cellule B2');
    const confirmedText = grid(view).locator('.table-rich-cell-value').getByText('Portail', { exact: true });
    const palette = draft.getByRole('combobox', { name: 'Couleur du texte', exact: true });
    await selectPortail();
    await palette.selectOption({ label: 'Bleu' });
    await expect(draft.locator('.table-rich-cell-preview').getByText('Portail', { exact: true }))
      .toHaveCSS('color', 'rgb(23, 75, 134)');
    await button(draft, 'Lien du texte').click();
    await draft.getByRole('textbox', { name: 'Adresse du lien' }).fill(href);
    await button(draft, 'Appliquer le lien').click();
    await expect(readerLinks).toHaveCount(0);
    await button(draft, 'Terminer').click();
    await expect(readerLinks).toBeVisible();
    await expect(confirmedText).toHaveCSS('color', 'rgb(23, 75, 134)');
    await expect(view.getByRole('link', { name: 'Portail' })).toHaveCount(0);
    await readerLinks.press('Enter');
    const link = view.getByRole('link', { name: 'Portail', exact: true });
    await expect(link).toBeFocused();
    await expect(link).not.toHaveAttribute('href', /./u);
    expect(requests).toEqual([]);
    await link.press('Enter');
    await expect.poll(() => requests).toEqual([{ href, referer: '' }]);

    // Une invitation s’utilise en s’ouvrant : la cellule avertit d’abord, comme une carte.
    const invitation = new URL(`/#invite=${'a'.repeat(43)}`, view.page().url()).href;
    await button(edit, 'Modifier la cellule B2').click();
    await selectPortail();
    await button(draft, 'Lien du texte').click();
    await draft.getByRole('textbox', { name: 'Adresse du lien' }).fill(invitation);
    await button(draft, 'Appliquer le lien').click();
    await button(draft, 'Terminer').click();
    await expect(draft).toHaveCount(0);
    const pages = readerContext.pages().length;
    if (await link.count() === 0) await readerLinks.press('Enter');
    await link.press('Enter');
    const warning = view.page().getByRole('dialog', { name: 'Ouvrir ce lien Canevif ?' });
    await expect(warning).toBeVisible();
    expect(readerContext.pages()).toHaveLength(pages);
    await warning.press('Escape');
    await expect(warning).toHaveCount(0);
    await button(edit, 'Modifier la cellule B2').click();
    await selectPortail();
    await button(draft, 'Lien du texte').click();
    await draft.getByRole('textbox', { name: 'Adresse du lien' }).fill(href);
    await button(draft, 'Appliquer le lien').click();
    await button(draft, 'Terminer').click();
    await expect(draft).toHaveCount(0);

    await button(edit, 'Modifier la cellule B2').click();
    await selectPortail();
    await palette.selectOption({ label: 'Par défaut' });
    await button(draft, 'Terminer').click();
    await expect(draft).toHaveCount(0);
    await expect(readerLinks).toBeVisible();
    await expect(confirmedText).not.toHaveCSS('color', 'rgb(23, 75, 134)');

    await button(edit, 'Modifier la cellule B2').click();
    await selectPortail();
    await button(draft, 'Lien du texte').click();
    await button(draft, 'Retirer le lien').click();
    await button(draft, 'Terminer').click();
    await expect(readerLinks).toHaveCount(0);
    await expect(view.getByText('Portail', { exact: true })).toBeVisible();
  } finally { await readerContext.close(); }
});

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
    const ordinary = [];
    let activeSocket;
    let previousServer = false;
    let previousSnapshotReceived = false;
    await page.routeWebSocket(url => url.pathname === `/api/boards/${board.id}/live`, route => {
      activeSocket = route;
      const peer = route.connectToServer();
      route.onMessage(message => {
        const frame = JSON.parse(message.toString('utf8'));
        if (frame.type === 'op-rich-cell') sent.push(frame.op);
        if (frame.type === 'op') ordinary.push(frame.op);
        peer.send(message);
      });
      peer.onMessage(message => {
        const frame = JSON.parse(message.toString('utf8'));
        if (previousServer && frame.type === 'snapshot') {
          delete frame.richText.cells;
          delete frame.tableTextFormats;
          previousSnapshotReceived = true;
          route.send(JSON.stringify(frame));
        } else route.send(message);
      });
    });

    const [edit, view] = await Promise.all([openGrid(page, board.id, object.id), openGrid(reader, board.id, object.id)]);
    await initializeGridDate(edit, view);
    await input(grid(edit), 'B2').focus();
    await page.keyboard.press('Tab');
    const format = button(edit, 'Mettre en forme la cellule B2');
    await expect(format).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(composer(edit)).toBeVisible();
    await applyBold(composer(edit), 'Retrouver');
    const draft = composer(edit);
    await draft.getByRole('combobox', { name: 'Couleur du texte', exact: true }).selectOption('palette');
    const colors = draft.getByRole('group', { name: 'Couleur du texte', exact: true });
    await button(colors, 'Couleur personnalisée').click();
    await colors.getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#345678');
    await button(colors, 'Ajouter').click();
    await expect(draft.locator('.table-rich-cell-preview').getByText('Retrouver', { exact: true })).toHaveCSS('color', 'rgb(52, 86, 120)');
    await page.locator('.home-mark').click();
    await expect(page.getByText('Enregistrez ou annulez le brouillon de texte avant de quitter le tableau.', { exact: true })).toBeVisible();
    await expect(composer(edit)).toBeVisible();
    await button(composer(edit), 'Terminer').click();
    await expect(composer(edit)).toHaveCount(0);
    await expect(button(edit, 'Modifier la cellule B2')).toBeFocused();
    await expect(grid(view).getByText('Retrouver', { exact: true })).toHaveCSS('font-weight', '700');
    await expect(grid(view).getByText('Retrouver', { exact: true })).toHaveCSS('color', 'rgb(52, 86, 120)');
    await expect(grid(view).getByText('Voisin intact', { exact: true })).toBeVisible();
    await expect(button(view, 'Modifier la cellule B2')).toHaveCount(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ objectId: object.id, expectedText: 'Retrouver la note', text: 'Retrouver la note', expectedTextFormat: null,
      rowId: sent[0].expectedTableFields.rowLayout.ids[0], columnId: sent[0].expectedTableFields.fields[1].id,
      textFormat: { version: 1, label: { basis: 'Retrouver la note', runs: [{ start: 0, end: 9, bold: true, color: '#345678' }] } } });

    const reloaded = await openGrid(reader, board.id, object.id);
    await expect(grid(reloaded).getByText('Retrouver', { exact: true })).toHaveCSS('font-weight', '700');
    await button(edit, 'Modifier la cellule B2').click();
    await button(composer(edit), 'Retirer la mise en forme de la cellule').click();
    await button(composer(edit), 'Terminer').click();
    await expect(grid(reloaded).getByText('Retrouver la note', { exact: true })).toBeVisible();
    expect(sent).toHaveLength(2);
    expect(sent[1].textFormat).toBeNull();

    const peer = await page.context().newPage();
    await openGrid(peer, board.id, object.id);
    const lock = peer.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true });
    await lock.click();
    await expect(lock).toBeChecked();
    await expect(input(grid(edit), 'B2')).toHaveCount(0);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(page.getByText('L’historique de la cellule sera disponible quand la grille pourra être modifiée.', { exact: true })).toBeVisible();
    expect(sent).toHaveLength(2);
    await lock.click();
    await expect(lock).not.toBeChecked();
    await expect(input(grid(edit), 'B2')).toBeVisible();
    await peer.close();

    await openBoardSearch(page);
    await expect(edit).toHaveCount(0);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(grid(reloaded).getByText('Retrouver', { exact: true })).toHaveCSS('font-weight', '700');
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(grid(reloaded).getByText('Retrouver la note', { exact: true })).toBeVisible();
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect(grid(reloaded).getByText('Retrouver', { exact: true })).toHaveCSS('font-weight', '700');
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect(grid(reloaded).getByText('Retrouver la note', { exact: true })).toBeVisible();
    expect(sent.slice(2).map(op => Boolean(op.textFormat))).toEqual([true, false, true, false]);

    const beforeDowngrade = ordinary.length;
    previousServer = true;
    await activeSocket.close({ code: 4001, reason: 'Reconnecter la recette' });
    await expect.poll(() => previousSnapshotReceived).toBe(true);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(() => ordinary.length).toBe(beforeDowngrade + 1);
    expect(sent).toHaveLength(6);
  } finally { await readerContext.close(); }
});
