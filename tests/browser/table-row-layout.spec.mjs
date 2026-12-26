import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const records = [['Projet', 'Tâche'], ['Design', 'Prototype'], ['Déploiement', 'Publication'], ['Développement', 'Code']];
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');
const panel = page => page.getByRole('region', { name: 'Données du tableau', exact: true });
const button = (where, name) => where.getByRole('button', { name, exact: true });

test('multiple prerequisites survive filtering, a sorted view, a row deletion and board undo', async ({ browser, baseURL, page }) => {
  const spectator = await browser.newContext({ baseURL });
  try {
    const reader = await spectator.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Lou Dépendance'), registerByApi(reader, 'Ari Lecture')]);
    const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 540, h: 300, text: serializeTableText(records) };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Relations de grille', objects: [object] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    const endpoint = '/api/boards/' + board.id + '/table-fields/' + object.id;
    const gridFields = () => page.request.get(endpoint, { headers: { 'X-Canevif-Table-Relations': '1' } });
    const url = '/?board=' + board.id + '#object=' + object.id;
    await grantByApi(page, board.id, readerEmail, 'viewer');
    await Promise.all([reader.goto(url), page.goto(url)]);
    await Promise.all([live(page), live(reader)]);
    await Promise.all([page, reader].map(view => showObjectProperties(view)));
    const edit = panel(page);
    const look = panel(reader);
    const summary = where => where.getByText('Dépendances entre les lignes', { exact: true });
    const row = where => where.getByRole('combobox', { name: 'Ligne suivie', exact: true });
    const parent = edit.getByRole('combobox', { name: 'Autre ligne', exact: true });
    const containsDefinition = (where, text) => where.getByRole('definition').filter({ hasText: text });
    const save = button(edit, 'Enregistrer les cellules');
    await summary(edit).click();
    await row(edit).selectOption({ label: 'Ligne 2 · Déploiement' });
    for (const label of ['Ligne 1 · Design', 'Ligne 3 · Développement']) {
      await parent.selectOption({ label });
      await button(edit, 'Ajouter la dépendance').click();
    }
    await expect(containsDefinition(edit, 'Ligne 1 · Design')).toHaveCount(1);
    await expect(containsDefinition(edit, 'Ligne 3 · Développement')).toHaveCount(1);
    await expect(summary(look)).toHaveCount(0);
    await save.click();

    await summary(look).click();
    await row(look).selectOption({ label: 'Ligne 2 · Déploiement' });
    await expect(containsDefinition(look, 'Ligne 1 · Design')).toBeVisible();
    await expect(containsDefinition(look, 'Ligne 3 · Développement')).toBeVisible();
    await expect(button(look, 'Ajouter la dépendance')).toHaveCount(0);
    const saved = await (await gridFields()).json();
    expect(saved.rowLayout.edges).toHaveLength(2);

    await edit.getByRole('combobox', { name: 'Colonne du tri', exact: true }).selectOption('0');
    await edit.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true }).fill('Prototype');
    await edit.getByRole('checkbox', { name: 'Sélectionner la ligne 2', exact: true }).check();
    await button(edit, 'Retirer les lignes').click();
    await expect(containsDefinition(edit, 'Design')).toHaveCount(0);
    await save.click();
    await expect.poll(async () => (await (await gridFields()).json()).rowLayout.ids).toEqual(saved.rowLayout.ids.slice(1));
    await row(look).selectOption({ label: 'Ligne 1 · Déploiement' });
    await expect(containsDefinition(look, 'Design')).toHaveCount(0);
    await expect(containsDefinition(look, 'Développement')).toBeVisible();

    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await (await gridFields()).json()).rowLayout).toEqual(saved.rowLayout);
    await reader.reload();
    await showObjectProperties(reader);
    await summary(look).click();
    await row(look).selectOption({ label: 'Ligne 2 · Déploiement' });
    await expect(containsDefinition(look, 'Ligne 1 · Design')).toBeVisible();
    await expect(containsDefinition(look, 'Ligne 3 · Développement')).toBeVisible();
  } finally { await spectator.close(); }
});
