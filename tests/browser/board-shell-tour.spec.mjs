import { Buffer } from 'node:buffer';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openBoardSearch, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const surface = page => page.getByTestId('board-canvas');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function open(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function setup(page, viewport = { width: 1440, height: 900 }) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Coquille');
  const boardId = await createBoardByApi(page, 'Atelier de rentrée');
  await open(page, boardId);
  return { boardId, scene: async () => (await page.request.get(`/api/boards/${boardId}`)).json() };
}

/** Noms des boutons visibles d’une barre, dans l’ordre de lecture. */
const names = (page, selector) => page.locator(selector).getByRole('button').evaluateAll(buttons =>
  buttons.filter(item => item.offsetWidth).map(item => item.getAttribute('aria-label') || item.textContent.trim()));

test('le tableau se renomme sur place, et Échap garde l’ancien nom', async ({ page, browser, baseURL }) => {
  const { boardId, scene } = await setup(page);
  const title = name => page.getByRole('heading', { level: 1, name, exact: true });
  const field = page.getByRole('textbox', { name: 'Nom du tableau', exact: true });
  const savedName = async () => (await (await page.request.get('/api/boards')).json()).boards.find(board => board.id === boardId).name;

  await button(title('Atelier de rentrée'), 'Atelier de rentrée').click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Atelier de rentrée');
  await field.fill('Nom abandonné');
  await field.press('Escape');
  await expect(field).toHaveCount(0);
  await expect(button(page, 'Atelier de rentrée')).toBeFocused();
  expect(await savedName()).toBe('Atelier de rentrée');

  await page.keyboard.press('Enter');
  await field.fill('Atelier d’automne');
  await field.press('Enter');
  await expect(button(title('Atelier d’automne'), 'Atelier d’automne')).toBeFocused();
  await expect.poll(savedName).toBe('Atelier d’automne');

  await button(page, 'Atelier d’automne').click();
  await field.fill('Atelier d’hiver');
  await surface(page).click({ position: { x: 700, y: 450 } });
  await expect(title('Atelier d’hiver')).toBeVisible();
  await expect.poll(savedName).toBe('Atelier d’hiver');
  expect((await scene()).objects).toEqual([]);

  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    await grantByApi(page, boardId, await registerByApi(reader, 'Lou Lecture'), 'viewer');
    await open(reader, boardId);
    const heading = reader.getByRole('heading', { level: 1, name: 'Atelier d’hiver', exact: true });
    await expect(heading).toBeVisible();
    await expect(heading.getByRole('button')).toHaveCount(0);
  } finally { await context.close(); }
});

test('les barres gardent leur place et leur ordre, et un seul volet flotte sans rétrécir le canevas', async ({ page }) => {
  await setup(page);
  expect(await names(page, '.board-header')).toEqual(['Mes tableaux', 'Atelier de rentrée', 'Options du tableau', 'Annuler (Ctrl+Z)', 'Rétablir (Ctrl+Maj+Z)',
    'Actions (Ctrl+/)', 'Animer', 'Plan de présentation', 'Présenter', 'Commentaires', 'Personnes', 'Partager', 'Aide', 'Mon compte']);
  expect(await names(page, '.board-toolbar__block:nth-child(1)')).toEqual(['Sélection (V)', 'Déplacer la vue (H)']);
  expect(await names(page, '.board-toolbar__block:nth-child(2)')).toEqual(['Modèles', 'Post-it (N)', 'Texte (T)', 'Commentaire (C)', 'Formes et connecteurs', 'Icônes',
    'Images', 'Carte mentale', 'Tableaux et zones', 'Dessiner (D)', 'Bibliothèque de contenu', 'Importer', 'Plus d’outils']);
  const canvas = await surface(page).boundingBox();
  const tools = await page.locator('.board-toolbar').boundingBox();
  const people = await page.getByRole('button', { name: 'Anne Coquille (vous)', exact: true }).boundingBox();
  const navigation = await page.getByRole('group', { name: 'Navigation dans le tableau', exact: true }).boundingBox();
  expect(tools.x).toBeLessThan(30);
  expect(tools.height).toBeGreaterThan(tools.width);
  expect(Math.abs(people.x + people.width / 2 - 720)).toBeLessThan(60);
  expect(people.y).toBeGreaterThan(820);
  expect(1440 - navigation.x - navigation.width).toBeLessThan(30);
  expect(navigation.y).toBeGreaterThan(820);

  const panels = page.getByRole('complementary');
  await expect(panels).toHaveCount(0);
  await button(page, 'Commentaires').click();
  await expect(page.getByRole('complementary', { name: 'Commentaires', exact: true })).toBeVisible();
  await openBoardSearch(page);
  await expect(panels).toHaveCount(1);
  await expect(panels).toHaveAccessibleName('Rechercher');
  await expect(panels.getByRole('tab')).toHaveCount(0);
  expect(await surface(page).boundingBox()).toEqual(canvas);
  await button(panels, 'Fermer le volet').click();
  await expect(panels).toHaveCount(0);
  await expect(surface(page)).toBeFocused();
});

test('sur téléphone, les outils passent en bas et ceux qui débordent rejoignent « Plus d’outils »', async ({ page }) => {
  await setup(page, { width: 390, height: 844 });
  const toolbar = await page.locator('.board-toolbar').boundingBox();
  expect(toolbar.width).toBeGreaterThan(toolbar.height);
  expect(toolbar.y).toBeGreaterThan(750);
  expect(toolbar.x).toBeGreaterThanOrEqual(0);
  expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(390);
  const shown = await names(page, '.board-toolbar__block:nth-child(2)');
  expect(shown.at(-1)).toBe('Plus d’outils');
  await button(page, 'Plus d’outils').click();
  const more = page.getByRole('group', { name: 'Plus d’outils', exact: true });
  const wanted = ['Post-it (N)', 'Texte (T)', 'Commentaire (C)', 'Formes et connecteurs', 'Icônes', 'Images', 'Carte mentale', 'Tableaux et zones', 'Dessiner (D)', 'Importer'];
  const missing = wanted.filter(name => !shown.includes(name));
  expect(missing).not.toEqual([]);
  for (const name of missing) await expect(more.getByRole('button', { name: new RegExp(`^${name.replace(/ \(.*/u, '')}`, 'u') })).toBeVisible();
  await expect(button(page.getByRole('banner'), 'Plus de commandes')).toBeVisible();
  for (const name of ['Animer', 'Commentaires', 'Mon compte']) await expect(button(page.getByRole('banner'), name)).toHaveCount(0);
});

test('chaque panneau d’outil pose son objet et une annulation le retire', async ({ page }) => {
  const { scene } = await setup(page);
  const types = async () => (await scene()).objects.map(object => object.type);
  const undo = button(page, 'Annuler (Ctrl+Z)');
  const place = async (tool, choose, type) => {
    await button(page, tool).click();
    const panel = page.locator('.tool-panel');
    await expect(panel).toBeVisible();
    await choose(panel);
    await expect(panel).toHaveCount(0);
    await expect.poll(types).toEqual([type]);
    await page.keyboard.press('Escape');
    await undo.click();
    await expect.poll(types).toEqual([]);
  };
  await place('Formes et connecteurs', panel => button(panel, 'Cercle').click(), 'ellipse');
  await place('Images', async panel => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), panel.getByRole('button', { name: /^Importer une image/u }).click()]);
    await chooser.setFiles({ name: 'repere.png', mimeType: 'image/png', buffer: pixel });
  }, 'image');
  await place('Tableaux et zones', panel => button(panel, 'Tableau').click(), 'table');
  await place('Tableaux et zones', panel => button(panel, 'Zone libre').click(), 'frame');
});
