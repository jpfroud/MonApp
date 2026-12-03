import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const model = [
  'classDiagram',
  'direction LR',
  'Ticket <|.. Incident : spécialise',
  'Ticket "1" *-- "0..*" Événement : journal',
  'class Ticket["Dossier de suivi"] {',
  '  -date ouverture',
  '  +fermer() <Résultat>',
  '}',
].join('\n');

test('class diagrams preview, insert native classes and relation types, and undo the insertion together', async ({ page }) => {
  await registerByApi(page, 'Malo Classes');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const boardId = await createBoardByApi(page, 'Modèle de classes');
  await page.goto('/?board=' + boardId);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const snapshot = async () => {
    const response = await page.request.get('/api/boards/' + boardId);
    expect(response.status()).toBe(200);
    return response.json();
  };
  const initial = await snapshot();
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Insérer et importer');
  await button(page, 'Insérer un diagramme Mermaid').click();
  const dialog = page.getByRole('dialog', { name: 'Insérer un diagramme Mermaid', exact: true });
  const source = dialog.getByRole('textbox', { name: 'Source Mermaid', exact: true });
  await source.fill('classDiagram\nclass Ticket {\n +ouvrir()');
  await button(dialog, 'Prévisualiser').click();
  await expect(dialog.getByRole('alert')).toHaveText(/Ligne 2 — Fermez le bloc/u);
  await expect(button(dialog, 'Insérer le diagramme')).toBeDisabled();
  expect((await snapshot()).revision).toBe(initial.revision);

  await source.fill(model);
  await button(dialog, 'Prévisualiser').click();
  await expect(dialog.getByRole('status')).toHaveText('3 classes, 2 relations');
  const preview = dialog.getByRole('img', { name: 'Aperçu du diagramme', exact: true });
  await expect.poll(() => preview.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await button(dialog, 'Insérer le diagramme').click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await snapshot()).revision).toBe(initial.revision + 5);
  const { objects } = await snapshot();
  const ticket = objects.find(object => object.text.startsWith('C1 · Dossier de suivi'));
  expect(ticket).toMatchObject({ type: 'rect', textAlign: 'left', text: 'C1 · Dossier de suivi\n-date ouverture\n+fermer() <Résultat>' });
  expect(objects.find(object => object.text === 'C1 Réalisation ↔ C2 · spécialise')).toMatchObject({
    type: 'connector', fromId: ticket.id, linePattern: 'dashed', lineStartArrow: 'arrow',
  });
  expect(objects.find(object => object.text === 'C1 1 Composition ↔ C3 0..* · journal')).toMatchObject({
    type: 'connector', fromId: ticket.id, linePattern: 'solid', lineStartArrow: 'arrow',
  });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await snapshot()).objects).toEqual(initial.objects);
});
