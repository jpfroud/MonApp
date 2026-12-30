// Petits défauts : recherche, tableau étiré, rang d’un objet, nœuds masqués et miniature d’un tableau dont une étape se masque.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../src/table.ts';
import { planBoard } from './planned-board.mjs';
import { contextCommand, grantByApi, openAtStartView, openBoardSearch, registerByApi, undoReady, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 } });
test.beforeEach(({ page }) => withoutGuides(page));
const button = (where, name) => where.getByRole('button', { name, exact: true });
const make = (type, text, x, y, w, h, more) => ({ id: randomUUID(), type, text, x, y, w, h, ...more });

async function openBoard(page, objects) {
  await registerByApi(page, 'Alix Finition');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Finitions', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  const at = async (x, y, view = page) => {
    const box = await view.getByTestId('board-canvas').boundingBox();
    return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  };
  return { id, at };
}
async function find(page, text) {
  const panel = await openBoardSearch(page);
  await panel.getByRole('searchbox', { name: 'Rechercher un objet', exact: true }).fill(text);
  return panel;
}
const chosen = panel => panel.locator('.outline-row .is-selected');

test('un résultat de recherche tourné se montre en entier', async ({ page }) => {
  await openBoard(page, [make('rect', 'Longue banderole', 3000, 3000, 1600, 80, { rotation: 90, rotationActive: true })]);
  const panel = await find(page, 'banderole');
  await button(panel, 'Résultat suivant').click();
  const zoom = async () => Number.parseInt(await page.locator('.zoom-percent').innerText(), 10);
  await expect.poll(zoom).toBeLessThan(48);
});

test('après la suppression du résultat montré, « suivant » continue à sa place', async ({ page }) => {
  const notes = ['un', 'deux', 'trois', 'quatre'].map((name, at) => make('sticky', `piste ${name}`, -300 + at * 160, 0, 120, 120));
  await openBoard(page, notes);
  const panel = await find(page, 'piste');
  for (const name of ['un', 'deux']) {
    await button(panel, 'Résultat suivant').click();
    await expect(chosen(panel)).toContainText(`piste ${name}`);
  }
  await page.getByTestId('board-canvas').press('Delete');
  await expect(panel.locator('.outline-row')).toHaveCount(3);
  await button(panel, 'Résultat suivant').click();
  await expect(chosen(panel)).toContainText('piste trois');
});

test('un tableau trouvé par une cellule la montre dans les résultats', async ({ page }) => {
  await openBoard(page, [make('table', serializeTableText([['Lundi', 'Mardi'], ['Budget voyage', 'Repas']]), -300, -100, 300, 120), make('table', serializeTableText([['Nom', 'Ville'], ['Anna', 'Budget Lyon']]), 50, -100, 300, 120)]);
  const panel = await find(page, 'budget');
  await expect(panel.locator('.outline-row strong')).toHaveText(['Budget voyage', 'Budget Lyon']);
});

test('le cadre d’une cellule choisie se cache pendant l’étirement du tableau', async ({ page }) => {
  const { at } = await openBoard(page, [make('table', serializeTableText([['Un', 'Deux', 'Trois'], ['A', 'B', 'C'], ['D', 'E', 'F']]), -200, -100, 300, 120)]);
  await page.mouse.click(...await at(-150, -80));
  await page.mouse.click(...await at(-150, -80));
  const cell = page.locator('.table-cells');
  await expect(cell).toBeVisible();
  await page.mouse.move(...await at(104, 24));
  await page.mouse.down();
  await page.mouse.move(...await at(200, 90), { steps: 5 });
  await expect(cell).toBeHidden();
  await page.mouse.up();
  await expect(cell).toBeVisible();
});

test('un voisin de rang pris dans un groupe ne retire pas « Avancer d’un niveau »', async ({ page }) => {
  const first = make('sticky', 'Dessous', -200, -60, 120, 120), group = randomUUID();
  const { id, at } = await openBoard(page, [first, make('sticky', 'g1', 300, 200, 80, 80, { groupId: group }), make('sticky', 'g2', 400, 200, 80, 80, { groupId: group }),
    make('sticky', 'Dessus', -140, 0, 120, 120)]);
  const above = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.filter(({ layer = 0 }) => layer > 0).map(({ text }) => text);
  await page.mouse.click(...await at(-180, -40), { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await (await contextCommand(menu, 'Avancer d’un niveau', 'Organiser')).click();
  await expect.poll(above).toContain('Dessous');
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(above).toEqual([]);
});

test('un nœud masqué par le plan ne se compte pas dans une branche repliée', async ({ page, browser, baseURL }) => {
  const root = make('rect', 'Centre', -400, -28, 176, 56, { mindMapParentId: null });
  const middle = make('rect', 'Milieu', -170, -28, 176, 56, { mindMapParentId: root.id });
  const zone = make('frame', 'Réponses', 60, -200, 300, 160);
  const shown = make('rect', 'Visible', 80, 80, 176, 56, { mindMapParentId: middle.id });
  const secret = make('rect', 'Secret', 90, -140, 176, 56, { mindMapParentId: middle.id, frameParentId: zone.id });
  const { id } = await openBoard(page, [root, middle, zone, shown, secret]);
  const plan = await planBoard(page, id, [zone]);
  await plan.cover('hide', zone);
  const context = await browser.newContext({ baseURL, viewport: { width: 1300, height: 840 } });
  try {
    const editor = await context.newPage();
    await withoutGuides(editor);
    const email = await registerByApi(editor, 'Lou Éditrice');
    await grantByApi(page, id, email, 'editor');
    await openAtStartView(editor, id, { x: 0, y: 0, zoom: 1 }, page);
    const box = await editor.getByTestId('board-canvas').boundingBox();
    await editor.mouse.click(box.x + box.width / 2 - 90, box.y + box.height / 2);
    await button(editor, 'Replier cette branche').first().click();
    await expect(button(editor, 'Afficher 1 nœud caché')).toBeVisible();
  } finally { await context.close(); }
});

test('la miniature de l’accueil suit une étape masquée', async ({ page }) => {
  const zone = make('frame', 'Réponse', -300, -200, 500, 300, { fill: '#ffcc00' });
  const { id } = await openBoard(page, [zone, make('sticky', 'Quarante-deux', -200, -100, 160, 160, { frameParentId: zone.id })]);
  const plan = await planBoard(page, id, [zone]);
  const thumbnail = page.locator('.board-thumbnail').first();
  const picture = () => thumbnail.locator('img').evaluate(async image => {
    // La miniature neuve peut prendre la place de l’ancienne pendant le décodage, que Firefox refuse alors : celle-là se décode à son tour.
    for (let source; source !== image.src;) {
      source = image.src;
      try { await image.decode(); } catch (error) { if (source === image.src) throw error; }
    }
    const canvas = Object.assign(document.createElement('canvas'), { width: 120, height: 75 });
    canvas.getContext('2d').drawImage(image, 0, 0, 120, 75);
    return canvas.toDataURL();
  });
  await page.goto('/');
  await expect(thumbnail).toHaveAttribute('data-preview', 'content');
  const before = await picture();
  await page.getByText('Finitions').first().click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await plan.cover('hide', zone);
  await expect(page.getByRole('img', { name: 'Étape masquée', exact: true })).toBeVisible();
  await page.goBack();
  await expect(thumbnail).toHaveAttribute('data-preview', /./u);
  await expect.poll(async () => (await thumbnail.locator('img').count()) ? await picture() : '').not.toBe(before);
});
