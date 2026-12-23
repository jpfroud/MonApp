import { expect, test } from '@playwright/test';
import { chooseLibraryImport, createBoardByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

// Une fenêtre s’ouvre sur ce qu’on vient y faire, jamais sur « Fermer » : au premier appel comme aux suivants, module déjà chargé.
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

async function expectFirstField(page, title, field) {
  const dialog = page.getByRole('dialog', { name: title, exact: true });
  await expect(dialog).toBeVisible();
  await expect(field(dialog)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

const file = dialog => dialog.locator('input[type=file]').first();
const area = dialog => dialog.locator('textarea').first();

test('les fenêtres d’import de l’accueil s’ouvrent sur leur champ, même rouvertes', async ({ page }) => {
  await registerByApi(page, 'Camille Imports');
  await page.goto('/');
  for (const [format, title, field] of [
    ['Tableau Canevif (JSON)', 'Importer un tableau', file],
    ['Mermaid', 'Importer un diagramme Mermaid', dialog => dialog.getByLabel('Nom du tableau')],
    ['PowerPoint', 'Importer une présentation PowerPoint', file],
    ['Visio', 'Importer un dessin Visio', file],
    ['Draw.io', 'Importer un dessin Draw.io', file],
    ['PDF', 'Importer un PDF', file],
    ['Depuis Mural', 'Importer depuis Mural', file],
    ['Diagrammes en lot', 'Importer des diagrammes en lot', file],
  ]) for (const pass of [1, 2]) await test.step(`${title}, passage ${pass}`, async () => {
    await chooseLibraryImport(page, format);
    await expectFirstField(page, title, field);
  });
});

test('les fenêtres du tableau s’ouvrent sur leur champ, même rouvertes', async ({ page }) => {
  await registerByApi(page, 'Camille Fenêtres');
  await page.goto(`/?board=${await createBoardByApi(page, 'Fenêtres')}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  for (const [command, title, field] of [
    ['Importer un classeur Excel', 'Importer un classeur Excel', file],
    ['Importer un document Word', 'Importer un document Word', file],
    ['Insérer un diagramme Mermaid', 'Insérer un diagramme Mermaid', area],
    ['Importer un organigramme CSV', 'Importer un organigramme CSV', area],
    ['Insérer une copie liée', 'Insérer une copie liée', dialog => dialog.getByLabel('Lien vers l’objet')],
  ]) for (const pass of [1, 2]) await test.step(`${title}, passage ${pass}`, async () => {
    await showBoardOptionsGroup(page, 'Insérer et importer');
    await page.locator('#board-options-panel').getByRole('button', { name: command, exact: true }).click();
    await expectFirstField(page, title, field);
  });
});
