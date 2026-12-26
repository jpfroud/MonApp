import { expect, test } from '@playwright/test';
import { registerByApi, showBoardOptionsGroup, chooseLibraryImport } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const model = [
  'erDiagram',
  'direction RL',
  'CLIENT ||--o{ COMMANDE : passe',
  'COMMANDE }|..o| CLIENT : "réservée par"',
  'CLIENT["Compte client"] {',
  '  uuid id PK, FK "Identifiant <b>interne</b>"',
  '  string? prénom',
  '}',
  'COMMANDE {',
  '  int numéro PK',
  '}',
].join('\n');

async function snapshot(page, id) {
  const response = await page.request.get('/api/boards/' + id);
  expect(response.status()).toBe(200);
  return response.json();
}

test('ER previews errors and creates or inserts native entity cards and attached relations', async ({ page }) => {
  await registerByApi(page, 'Malo Entités');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const writes = [];
  const boardWrite = request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/boards/import';
  page.on('request', request => { if (boardWrite(request)) writes.push(request); });
  await chooseLibraryImport(page, 'Mermaid');
  const library = page.getByRole('dialog', { name: 'Importer un diagramme Mermaid', exact: true });
  const title = 'Schéma des commandes';
  await library.getByLabel('Nom du tableau', { exact: true }).fill(title);
  const source = library.getByRole('textbox', { name: 'Source Mermaid', exact: true });
  await source.fill('erDiagram\nCLIENT {\n uuid\n}');
  await button(library, 'Prévisualiser').click();
  await expect(library.getByRole('alert')).toHaveText(/Ligne 3 — Indiquez le type et le nom de l’attribut/u);
  await expect(button(library, 'Créer le tableau')).toBeDisabled();
  expect(writes).toHaveLength(0);

  await library.getByLabel('Fichier Mermaid', { exact: true }).setInputFiles({
    name: 'commandes.mmd', mimeType: 'text/plain', buffer: Buffer.from(model, 'utf8'),
  });
  await expect(source).toHaveValue(model);
  await button(library, 'Prévisualiser').click();
  await expect(library.getByRole('status')).toHaveText('2 entités, 2 relations');
  const preview = library.getByRole('img', { name: 'Aperçu du diagramme', exact: true });
  await expect.poll(() => preview.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  expect(writes).toHaveLength(0);
  const [created] = await Promise.all([page.waitForResponse(item => boardWrite(item.request())),
    button(library, 'Créer le tableau').click()]);
  expect(created.status()).toBe(201);
  expect(writes).toHaveLength(1);
  const { board } = await created.json();
  expect(board).toMatchObject({ name: title, role: 'owner' });
  expect(board.organizationId).toBeUndefined();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const original = await snapshot(page, board.id);
  const client = original.objects.find(object => object.text.startsWith('E1 · Compte client'));
  const order = original.objects.find(object => object.text.startsWith('E2 · COMMANDE'));
  expect(client).toMatchObject({ type: 'rect', textAlign: 'left',
    text: 'E1 · Compte client\n\nuuid id · PK, FK — Identifiant <b>interne</b>\nstring? prénom' });
  expect(order).toMatchObject({ type: 'rect', text: 'E2 · COMMANDE\n\nint numéro · PK' });
  expect(original.objects.find(object => object.text.includes(' · passe'))).toMatchObject({
    type: 'connector', fromId: client.id, toId: order.id, linePattern: 'solid', lineEndArrow: 'none', text: 'E1:1 ↔ E2:0..* · passe',
  });
  expect(original.objects.find(object => object.text.includes(' · réservée par'))).toMatchObject({
    type: 'connector', fromId: order.id, toId: client.id, linePattern: 'dashed', lineEndArrow: 'none',
    text: 'E2:1..* ↔ E1:0..1 · réservée par',
  });

  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Insérer et importer');
  await button(page, 'Insérer un diagramme Mermaid').click();
  const boardDialog = page.getByRole('dialog', { name: 'Insérer un diagramme Mermaid', exact: true });
  await boardDialog.getByRole('textbox', { name: 'Source Mermaid', exact: true }).fill('erDiagram\nSECTEUR ||..o| ANTENNE : regroupe');
  await button(boardDialog, 'Prévisualiser').click();
  await expect(boardDialog.getByRole('status')).toHaveText('2 entités, 1 relation');
  await button(boardDialog, 'Insérer le diagramme').click();
  await expect(boardDialog).toHaveCount(0);
  const inserted = await snapshot(page, board.id);
  expect(inserted.revision).toBe(original.revision + 3);
  expect(inserted.objects).toHaveLength(7);
  expect(inserted.objects).toEqual(expect.arrayContaining(original.objects));
  const sector = inserted.objects.find(object => object.text === 'E1 · SECTEUR');
  const branch = inserted.objects.find(object => object.text === 'E2 · ANTENNE');
  expect(inserted.objects.find(object => object.text === 'E1:1 ↔ E2:0..1 · regroupe')).toMatchObject({
    type: 'connector', fromId: sector.id, toId: branch.id, linePattern: 'dashed',
  });

  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await snapshot(page, board.id)).objects).toEqual(original.objects);
  expect(writes).toHaveLength(1);
});
