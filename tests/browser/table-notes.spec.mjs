import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { parseTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi } from './support.mjs';

const label = 'Créer une grille à partir des notes';
const button = (view, name) => view.getByRole('button', { name, exact: true });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function makeNotesBoard(owner, objects) {
  const { board } = await json(await owner.request.post('/api/boards/import', {
    data: { name: 'Notes vers une grille', objects },
  }), 201);
  const path = '/api/boards/' + board.id;
  await json(await owner.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } }));
  return { path, id: board.id };
}

async function open(page, id) {
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
}

async function selectNotes(page) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  expect(box).toBeTruthy();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 235, y - 70);
  await page.mouse.down();
  await page.mouse.move(x + 238, y + 75, { steps: 6 });
  await page.mouse.up();
}

async function command(page) {
  await button(page, 'Palette de commandes (Ctrl+K)').click();
  const dialog = page.getByRole('dialog', { name: 'Palette de commandes', exact: true });
  await dialog.getByRole('searchbox', { name: 'Rechercher une commande', exact: true }).fill(label);
  return button(dialog, label);
}

const note = (text, x, tags) => ({ id: randomUUID(), type: 'sticky', text, x, y: -35, w: 120, h: 70, ...(tags && { tags }) });

test('an editor converts selected published notes into one editable grid and undoes that independent object', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Éditeur Grille'), registerByApi(reader, 'Lecteur Grille')]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const first = note('Ligne 1\nLigne 2 | "texte"', -186, ['Prioritaire', 'Équipe']);
    const second = note('=2+2', 75);
    const outside = { ...note('Note hors sélection', 0), y: 190 };
    const { path, id } = await makeNotesBoard(page, [first, second, outside]);
    await grantByApi(page, id, email, 'viewer');
    await Promise.all([open(page, id), open(reader, id)]);
    await selectNotes(reader);
    await expect(await command(reader)).toHaveCount(0);
    await reader.keyboard.press('Escape');

    await selectNotes(page);
    const create = await command(page);
    await expect(create).toBeEnabled();
    await create.click();
    await expect.poll(async () => (await json(await reader.request.get(path))).revision).toBe(1);
    const created = await json(await reader.request.get(path));
    const grid = created.objects.find(object => object.type === 'table');
    expect(grid).toBeTruthy();
    expect(grid.x).toBeGreaterThan(second.x + second.w);
    const cells = parseTableText(grid.text);
    expect(cells[0]).toEqual(['Note', 'Étiquettes']);
    expect(cells.slice(1)).toEqual(expect.arrayContaining([[first.text, 'Prioritaire · Équipe'], [second.text, '']]));
    expect(cells).toHaveLength(3);
    for (const original of [first, second, outside]) {
      expect(created.objects.find(object => object.id === original.id)).toMatchObject(original);
    }

    const undo = button(page, 'Annuler (Ctrl+Z)');
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect.poll(async () => (await json(await reader.request.get(path))).revision).toBe(2);
    const undone = await json(await reader.request.get(path));
    expect(undone.objects.map(object => object.id).sort()).toEqual([first.id, second.id, outside.id].sort());
  } finally { await readerContext.close(); }
});

test('an oversized note is refused before a grid or a revision is created', async ({ page }) => {
  await registerByApi(page, 'Éditeur Texte');
  const original = note('a'.repeat(1025), -70);
  const { path, id } = await makeNotesBoard(page, [original]);
  await open(page, id);
  await selectNotes(page);
  await (await command(page)).click();
  await expect(page.getByText('Une cellule dépasse la limite de 1024 caractères.', { exact: true })).toBeVisible();
  expect(await json(await page.request.get(path))).toMatchObject({ revision: 0, objects: [original] });
});
