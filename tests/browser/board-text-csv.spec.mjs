import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { parseTableCsv } from '../../src/table.ts';
import { expectedDownloadFilename, grantByApi, openBoardSearch, registerByApi, openExport } from './support.mjs';

const headers = ['Identifiant', 'Type', 'Texte', 'Description', 'Lien', 'Étiquettes', 'Couleur', 'Largeur', 'Hauteur', 'Dernier éditeur'];
const button = (view, name) => view.getByRole('button', { name, exact: true });

async function readExport(view, label, filename, browserName) {
  const [download] = await Promise.all([view.waitForEvent('download'), button(view, label).click()]);
  expect(download.suggestedFilename()).toBe(expectedDownloadFilename(filename, browserName));
  const bytes = await readFile(await download.path());
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  // Le fichier protège la formule ; relu tel quel, il rend le texte d’origine.
  if (csv.includes('SOMME')) expect(csv).toContain('"\'=SOMME(1,2)"');
  const [columns, ...rows] = parseTableCsv(csv);
  expect(columns).toEqual(headers);
  // Le nom du dernier éditeur est vérifié dans note-reading.
  expect(rows.every(row => Number(row.at(-3)) > 0 && Number(row.at(-2)) > 0)).toBe(true);
  return rows.map(row => row.slice(0, 6));
}

test('board and selection CSV exports preserve text and neutralize spreadsheet formulas', async ({ browserName, page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, acceptDownloads: true });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Maël Responsable'), registerByApi(reader, 'Ana Lectrice')]);
    const name = 'Notes de l’atelier';
    const formula = {
      id: randomUUID(), type: 'sticky', x: 20, y: 30, w: 200, h: 110, text: '=SOMME(1,2)', tags: ['Bilan', 'À vérifier'],
    };
    const decision = {
      id: randomUUID(), type: 'sticky', x: 300, y: 90, w: 200, h: 110, text: 'Réunion, « bilan » et "décisions"', linkUrl: 'https://example.test/brief?rev=2',
    };
    const fixture = await page.request.post('/api/boards/import', { data: { name, objects: [formula, decision] } });
    expect(fixture.status()).toBe(201);
    const { board } = await fixture.json();
    await grantByApi(page, board.id, email, 'viewer');
    const readerSnapshot = await reader.request.get(`/api/boards/${board.id}`);
    expect(readerSnapshot.ok()).toBe(true);
    expect((await readerSnapshot.json()).board.role).toBe('viewer');
    await Promise.all([page, reader].map(async view => {
      await view.goto(`/?board=${board.id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));

    const formulaRow = [formula.id, 'Post-it', formula.text, '', '', 'Bilan, À vérifier'];
    const decisionRow = [decision.id, 'Post-it', decision.text, '', decision.linkUrl, ''];
    await button(page, 'Options du tableau').click();
    await openExport(page, 'Exporter en CSV');
    await expect(button(page, 'Exporter la sélection en CSV')).toHaveCount(0);
    const all = await readExport(page, 'Exporter en CSV', `${name}.csv`, browserName);
    expect(all).toHaveLength(2);
    expect(all).toEqual(expect.arrayContaining([formulaRow, decisionRow]));

    await openBoardSearch(reader);
    const outline = reader.getByRole('complementary', { name: 'Rechercher', exact: true });
    await outline.getByRole('button').filter({ hasText: formula.text }).click();
    await button(reader, 'Options du tableau').click();
    await openExport(reader, 'Exporter la sélection en CSV');
    const selection = await readExport(reader, 'Exporter la sélection en CSV', `${name}-selection.csv`, browserName);
    expect(selection).toEqual([formulaRow]);
  } finally {
    await context.close();
  }
});

test('CSV preserves the literal rich label and announces the text-only format', async ({ browserName, page }) => {
  await registerByApi(page, 'Noa Atelier');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const name = 'Texte et formats';
  const note = { id: randomUUID(), type: 'sticky', text: 'Budget\nÉchéance', x: 40, y: 50, w: 200, h: 150 };
  const format = { version: 1, label: { basis: note.text,
    runs: [{ start: 0, end: 6, bold: true, link: 'https://links.example.test/budget' }],
    list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 7, kind: 'ordered', depth: 1 }] } };
  const fixture = await page.request.post('/api/boards/import', { headers: { 'X-Canevif-Account': user.id }, data: {
    name, format: 'canevif-board', version: 2, scene: { objects: [note], textFormats: [{ objectId: note.id, format }] },
  } });
  expect(fixture.status()).toBe(201);
  const { board } = await fixture.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await button(page, 'Options du tableau').click();
  await openExport(page, 'Exporter en CSV');
  expect(await readExport(page, 'Exporter en CSV', `${name}.csv`, browserName)).toEqual([[note.id, 'Post-it', note.text, '', '', '']]);
  await expect(page.getByText('Le CSV contient le texte brut. L’archive JSON Canevif conserve la mise en forme et les liens enrichis.',
    { exact: true })).toBeVisible();
});
