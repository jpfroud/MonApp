import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { parseTableText, serializeTableText } from '../../server/table-text.mjs';
import { areaBoard } from './area-board-support.mjs';
import { redoReady, undoReady } from './support.mjs';

// Sous WebKit, `route` ne voit pas les demandes d’une page suivie par le service worker.
test.use({ serviceWorkers: 'block' });

const view = { x: 0, y: 0, zoom: 1 };
const field = page => page.getByTestId('table-cell-editor');
const undo = page => page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
const redo = page => page.getByRole('button', { name: /^Rétablir/u });

/** Un tableau de trois colonnes ; `bold` met en gras un passage de la cellule B2. */
async function start(page, rows, bold) {
  const fields = rows[0].map(() => ({ id: randomUUID(), kind: 'text' }));
  const rowLayout = { ids: rows.slice(1).map(() => randomUUID()), edges: [] };
  const object = { id: randomUUID(), type: 'table', x: -240, y: -30 * rows.length, w: 480, h: 60 * rows.length, text: serializeTableText(rows) };
  const format = bold && { version: 1, cells: [{ rowId: rowLayout.ids[0], columnId: fields[1].id, format: { basis: rows[1][1], runs: [{ start: bold[0], end: bold[1], bold: true }] } }] };
  let received = 0;
  page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
    const { type, operations, revision } = JSON.parse(String(payload));
    if (['snapshot', 'op', 'ops', 'ack'].includes(type)) for (const entry of operations ?? [{ revision }]) received = Math.max(received, entry.revision);
  }));
  const board = await areaBoard(page, { objects: [object], tables: bold ? [{ object, fields, rowLayout, format }] : [] }, view);
  const point = (row, column, [dx, dy] = [0, 0]) => board.point({ x: -240 + 160 * column + 80 + dx, y: object.y + 60 * row + 30 + dy });
  return {
    object, point,
    rows: async () => parseTableText((await board.archive()).objects.find(({ id }) => id === object.id).text),
    /** Le serveur connaît un changement avant que la page n’affiche sa réponse. */
    settled: async () => {
      const { revision } = await (await page.request.get(`/api/boards/${new URL(page.url()).searchParams.get('board')}`)).json();
      await expect.poll(() => received).toBeGreaterThanOrEqual(revision);
      await page.evaluate(() => new Promise(resolve => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
    },
    /** Passages en gras, avec le texte de leur cellule. */
    bold: async () => ((await board.archive()).tableTextFormats ?? []).flatMap(({ format: { cells } }) => cells.map(({ format: { basis, runs = [] } }) =>
      [basis, ...runs.filter(run => run.bold).map(run => basis.slice(run.start, run.end))])),
  };
}

const rows = [['Nom', 'Suivi', 'Rang'], ['Alpha', 'mot clé ici', '1'], ['Bêta', 'autre', '2']];

test('une cellule qui porte un mot en gras se réécrit, se double, se fusionne et part avec sa ligne', async ({ page }) => {
  const table = await start(page, rows, [4, 7]);
  await expect.poll(table.bold).toEqual([['mot clé ici', 'clé']]);
  await page.mouse.dblclick(...await table.point(1, 1));
  await page.keyboard.press('End');
  await page.keyboard.type(' demain');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[1][1]).toBe('mot clé ici demain');
  await expect.poll(table.bold).toEqual([['mot clé ici demain', 'clé']]);

  await page.mouse.click(...await table.point(1, 1), { button: 'right' });
  const menu = page.getByRole('menu').first();
  await menu.getByRole('menuitem', { name: 'Ligne', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Dupliquer la ligne', exact: true }).click();
  await expect.poll(async () => (await table.rows()).length).toBe(4);
  await expect.poll(table.bold).toEqual([['mot clé ici demain', 'clé'], ['mot clé ici demain', 'clé']]);

  await table.settled();
  await undoReady(page);
  await undo(page).click();
  await expect.poll(async () => (await table.rows()).length).toBe(3);
  await expect.poll(table.bold).toEqual([['mot clé ici demain', 'clé']]);

  await page.mouse.click(...await table.point(1, 1), { button: 'right' });
  await page.getByRole('menuitem', { name: 'Ligne', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Supprimer la ligne', exact: true }).click();
  await expect.poll(async () => (await table.rows()).length).toBe(2);
  await expect.poll(table.bold).toEqual([]);
  // Annuler rend la ligne avec ses mots en gras, et Rétablir la retire de nouveau.
  await table.settled();
  await undoReady(page);
  await undo(page).click();
  await expect.poll(async () => (await table.rows()).length).toBe(3);
  await expect.poll(table.bold).toEqual([['mot clé ici demain', 'clé']]);
  await table.settled();
  await redoReady(page);
  await redo(page).click();
  await expect.poll(async () => (await table.rows()).length).toBe(2);
});

test('fusionner garde les mots en gras de la première cellule', async ({ page }) => {
  const table = await start(page, rows, [4, 7]);
  await choose(page, table, [1, 1], [1, 2]);
  await page.mouse.click(...await table.point(1, 2), { button: 'right' });
  await page.getByRole('menuitem', { name: 'Fusionner les cellules', exact: true }).click();
  await expect.poll(async () => (await table.rows())[1]).toEqual(['Alpha', expect.stringMatching(/^mot clé ici\s1$/u), '']);
  await expect.poll(table.bold).toEqual([[expect.stringMatching(/^mot clé ici\s1$/u), 'clé']]);
});

test('entre deux mots identiques, celui qui est retiré est celui du curseur', async ({ page }) => {
  const table = await start(page, [rows[0], ['Alpha', 'mot mot', '1']], [4, 7]);
  await page.mouse.dblclick(...await table.point(1, 1));
  await page.keyboard.press('Home');
  for (let index = 0; index < 4; index += 1) await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Delete');
  await expect(field(page)).toHaveValue('mot');
  await page.keyboard.press('Escape');
  await expect.poll(table.bold).toEqual([['mot', 'mot']]);
});

test('plusieurs cellules se copient et se coupent au clavier, et une valeur collée les remplit toutes', async ({ page }) => {
  const table = await start(page, rows);
  await choose(page, table, [1, 0], [2, 1]);
  expect(await clip(page, 'copy')).toBe('Alpha\tmot clé ici\nBêta\tautre');
  expect(await clip(page, 'cut')).toBe('Alpha\tmot clé ici\nBêta\tautre');
  await expect.poll(table.rows).toEqual([rows[0], ['', '', '1'], ['', '', '2']]);
  await table.settled();
  await clip(page, 'paste', 'À voir');
  await expect.poll(table.rows).toEqual([rows[0], ['À voir', 'À voir', '1'], ['À voir', 'À voir', '2']]);
});

test('une cellule de tableur arrive sans ligne en plus, une plage garde ses guillemets, un texte trop long le dit', async ({ page }) => {
  const table = await start(page, rows);
  const html = '<table><tr><td>x</td></tr></table>';
  await page.mouse.dblclick(...await table.point(1, 1));
  await page.keyboard.press('Control+a');
  await clip(page, 'paste', 'Lundi\r\n', html);
  await expect(field(page)).toHaveValue('Lundi');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[1][1]).toBe('Lundi');
  await page.mouse.dblclick(...await table.point(1, 1));
  await clip(page, 'paste', 'Écran 24"\t199\r\nCâble\t9\r\n', html);
  await expect.poll(table.rows).toEqual([rows[0], ['Alpha', 'Écran 24"', '199'], ['Bêta', 'Câble', '9']]);
  await page.mouse.dblclick(...await table.point(1, 0));
  await clip(page, 'paste', 'a'.repeat(1030));
  await expect(page.getByText(/^Collage coupé : 11 caractères n’ont pas tenu\. La limite est de 1\s024\.$/u)).toBeVisible();
});

/** Choisit une plage : la première cellule, puis la dernière avec Maj. */
async function choose(page, table, from, to) {
  await page.mouse.dblclick(...await table.point(...from));
  await expect(field(page)).toBeFocused();
  await page.keyboard.down('Shift');
  await page.mouse.click(...await table.point(...to));
  await page.keyboard.up('Shift');
  await expect(field(page)).toHaveAttribute('data-several', 'true');
}

/** Envoie au champ le geste du presse-papiers, sans l’autorisation propre à chaque moteur ; rend le texte copié. */
const clip = (page, type, text = '', html = '') => field(page).evaluate((input, { type, text, html }) => {
  const data = new DataTransfer();
  if (text) data.setData('text/plain', text);
  if (html) data.setData('text/html', html);
  const event = new ClipboardEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: data });
  if (input.dispatchEvent(event) && type === 'paste') document.execCommand('insertText', false, text);
  return data.getData('text/plain');
}, { type, text, html });
