import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const exact = { exact: true };
const button = (where, name) => where.getByRole('button', { name, ...exact });

async function checkGroups(panel) {
  for (const title of ['Apparence et format du texte', 'Disposition et position', 'Liens et actions']) {
    const summary = panel.locator('summary').getByText(title, exact);
    await expect(summary).toBeVisible();
    expect(await summary.evaluate(item => item.closest('details').open)).toBe(false);
  }
  await expect(panel.getByRole('spinbutton', { name: 'Largeur', ...exact })).toBeHidden();
}

test('native planning properties prioritize the card title and grid data without losing object actions', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Carte'), registerByApi(reader, 'Lecture Carte')]);
    const card = { id: randomUUID(), type: 'card', text: 'Préparer le projet', x: -180, y: -100, w: 360, h: 220, cardStatus: 'doing' };
    const table = { id: randomUUID(), type: 'table', text: serializeTableText([['Projet', 'Statut'], ['Analyse', 'En cours']]), x: 320, y: 120, w: 360, h: 220 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Cartes et grilles', objects: [card, table] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    const url = `/?board=${board.id}#object=${card.id}`;
    await Promise.all([page.goto(url), reader.goto(url)]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const owner = await showObjectProperties(page);
    const readOnly = await showObjectProperties(reader);
    for (const panel of [owner, readOnly]) {
      await checkGroups(panel);
      await expect(panel.getByRole('textbox', { name: 'Texte', ...exact })).toHaveValue(card.text);
      await expect(panel.getByRole('combobox', { name: 'État', ...exact })).toHaveValue('doing');
    }
    const title = await owner.getByRole('textbox', { name: 'Texte', ...exact }).boundingBox();
    const status = await owner.getByRole('combobox', { name: 'État', ...exact }).boundingBox();
    expect(title.y).toBeLessThan(status.y);
    await expect(owner.getByRole('checkbox', { name: 'Verrouiller l’objet', ...exact })).toBeVisible();
    await expect(readOnly.getByRole('checkbox', { name: 'Verrouiller l’objet', ...exact })).toHaveCount(0);
    await expect(readOnly.getByRole('combobox', { name: 'État', ...exact })).toBeDisabled();
    await page.bringToFront();
    await expect(button(owner, 'Modifier la fiche')).toBeVisible();
    await expect(button(owner, 'Poser une carte synchronisée')).toBeVisible();
    await showObjectProperties(page, 'Liens et actions');
    await expect(button(owner, 'Dupliquer')).toBeVisible();
    const gridUrl = `/?board=${board.id}#object=${table.id}`;
    await Promise.all([page.goto(gridUrl), reader.goto(gridUrl)]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(page);
    await showObjectProperties(reader);
    for (const panel of [owner, readOnly]) {
      await checkGroups(panel);
      await expect(panel.getByRole('table', { name: 'Cellules du tableau', ...exact })).toBeVisible();
    }
    await expect(button(owner, 'Créer un graphique depuis la grille')).toBeEnabled();
    await expect(button(readOnly, 'Créer un graphique depuis la grille')).toHaveCount(0);
    await page.bringToFront();
    await showObjectProperties(page, 'Disposition et position');
    await expect(owner.getByRole('spinbutton', { name: 'Largeur', ...exact })).toHaveValue('360');
    await reader.bringToFront();
    await showObjectProperties(reader, 'Disposition et position');
    await expect(readOnly.getByRole('spinbutton', { name: 'Largeur', ...exact })).toBeDisabled();
  } finally { await context.close(); }
});
