// Un texte tapé dans une fenêtre avant une manche anonyme que la page a manquée revient à son auteur ; l’enregistrer de nouveau est un choix.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, showBoardOptionsGroup, showObjectProperties, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
test.beforeEach(({ page }) => withoutGuides(page));
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const card = { id: randomUUID(), type: 'card', x: -120, y: -80, w: 240, h: 160, text: 'Carte', cardStatus: 'todo' };
const branch = (text, x, parent) => ({ id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', x, y: -28, w: 176, h: 56, text, mindMapParentId: parent?.id ?? null });
const centre = branch('Centre', -288);

async function cardField(page, field, name) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Vues et présentation');
  await button(page, 'Table des cartes').click();
  const view = page.getByRole('dialog', { name: 'Table des cartes', exact: true });
  await button(view, `Modifier ${field} de Carte`).click();
  return { input: view.getByRole('textbox', { name, exact: true }), save: () => button(view, 'Enregistrer la cellule').click() };
}
const windows = {
  'titre de carte': { objects: [card], open: page => cardField(page, 'le titre', 'Titre') },
  'description de carte': { objects: [card], open: page => cardField(page, 'la description', 'Description') },
  'texte alternatif': { objects: [{ id: randomUUID(), type: 'image', x: -120, y: -70, w: 240, h: 140, url: png }], object: true, async open(page) {
    const editor = (await showObjectProperties(page)).getByRole('region', { name: 'Texte alternatif de l’image', exact: true });
    await editor.getByRole('combobox').selectOption('description');
    return { input: editor.getByRole('textbox', { name: 'Texte alternatif', exact: true }), save: () => button(editor, 'Enregistrer le texte alternatif').click() };
  } },
  'étiquette de liaison': { objects: [centre, branch('Idée', 112, centre)], closes: true, async open(page, x, y) {
    await page.mouse.dblclick(x - 60, y);
    return { input: page.getByRole('textbox', { name: 'Étiquette de la liaison' }) };
  } },
};

for (const [kind, { objects, open, object, closes }] of Object.entries(windows)) test(`${kind} : écrit avant une manche sans auteurs manquée, le texte ne part pas sans l’accord de son auteur`, async ({ page }) => {
  let cut = false;
  const routes = new Set();
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    if (cut) return route.close();
    routes.add(route);
    const server = route.connectToServer();
    route.onMessage(raw => { if (!cut) server.send(raw); });
    server.onMessage(raw => { if (!cut) route.send(raw); });
  });
  await registerByApi(page, 'Anne Fenêtre');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Fenêtres', objects } });
  expect(imported.status(), await imported.text()).toBe(201);
  const { board } = await imported.json(), path = `/api/boards/${board.id}`;
  if (object) {
    await page.goto(`/?board=${board.id}#object=${objects[0].id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
  } else await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const stored = async () => JSON.stringify((await (await page.request.get(path)).json()).objects);
  const { input, save } = await open(page, box.x + box.width / 2, box.y + box.height / 2);
  await input.fill('');
  await input.pressSequentially('mon secret');
  cut = true;
  for (const route of routes) await route.close().catch(() => {});
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  const { round } = await (await page.request.post(`${path}/private-workshop`, { data: { action: 'start', anonymous: true, allowOthersToClose: false } })).json();
  expect((await page.request.post(`${path}/private-workshop`, { data: { action: 'close', roundId: round.id } })).status()).toBe(200);
  cut = false;
  await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
  // Une étiquette se ferme avec la liaison, et revient aussitôt à son auteur.
  if (closes) await expect(page.getByRole('dialog').getByRole('textbox')).toHaveValue('mon secret');
  else {
    await expect(input).toHaveValue('mon secret');
    await save();
    await expect(page.getByText('écrit avant sa fin', { exact: false }).first()).toBeVisible();
  }
  await page.waitForTimeout(500);
  expect(await stored()).not.toContain('secret');
  // Le texte n’est pas perdu : il est encore dans son champ, ou dans la fenêtre des textes rendus.
  const fields = await page.getByRole('textbox').evaluateAll(all => all.map(field => field.value));
  expect(fields).toContain('mon secret');
});
