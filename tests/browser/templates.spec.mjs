import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { readTemplateCatalog } from '../../server/template-catalog.mjs';
import { choosePaletteCommand, createBoardByApi, expectBoardFocused, grantByApi, openAtStartView, openBoardMenu, redoReady, registerByApi, undoReady } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const dialogNamed = (page, name) => page.getByRole('dialog', { name, exact: true });
const templates = page => dialogNamed(page, 'Modèles');
const card = (page, name) => templates(page).locator('.template-card').filter({ hasText: name });
const shelves = page => templates(page).getByRole('navigation', { name: 'Rayons des modèles', exact: true });
const search = page => templates(page).getByRole('searchbox', { name: 'Rechercher un modèle', exact: true });
const toolbar = page => page.getByRole('toolbar', { name: 'Outils de tableau', exact: true });
const note = (text, more = {}) => ({ id: randomUUID(), type: 'sticky', x: -80, y: -80, w: 160, h: 160, text, fill: '#fff2a8', ...more });
const objectsOf = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;

async function api(page, path, method = 'GET', data) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const response = await page.request.fetch(path, { method, data, headers: { 'X-Canevif-Account': user.id } });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}
const boardWith = async (page, name, objects) => (await api(page, '/api/boards/import', 'POST', { name, objects })).board.id;
async function open(page, id) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, id);
}
async function publishFromMenu(page) {
  await button(await openBoardMenu(page), 'Publier comme modèle').click();
  const dialog = dialogNamed(page, 'Publier comme modèle');
  await expect(dialog.getByLabel('Nom du modèle')).toBeFocused();
  return dialog;
}

test('publier, trouver, poser, annuler, modifier, puis retirer un modèle', async ({ page }) => {
  await registerByApi(page, 'Anne Coquille');
  const id = await boardWith(page, 'Rituel du lundi', [note('Priorité'), note('Point bloquant', { x: 120 })]);
  await open(page, id);
  const publishing = await publishFromMenu(page);
  await expect(publishing.getByLabel('Nom du modèle')).toHaveValue('Rituel du lundi');
  await expect(publishing.getByRole('note')).toContainText('commentaires, votes, réactions, noms des participants');
  await expect(publishing.getByRole('note')).toContainText('contenu masqué ou privé');
  // Sans espace, un modèle se publie pour soi.
  await expect(publishing.getByLabel('Visible par').locator('option')).toHaveText(['Moi']);
  await publishing.getByLabel('Description (facultative)').fill('Dix minutes pour lancer la semaine');
  await publishing.getByLabel('Catégorie').selectOption({ label: 'Réunions' });
  await button(publishing, 'Publier').click();
  await expect(page.getByText('Modèle « Rituel du lundi » publié dans Mes modèles.', { exact: true })).toBeVisible();

  const target = await createBoardByApi(page, 'Cible');
  await open(page, target);
  await button(toolbar(page), 'Modèles').click();
  await expect(search(page)).toBeFocused();
  await expect(card(page, 'Rituel du lundi').locator('img')).toBeVisible();
  // Une catégorie vide ne se montre pas.
  await expect(shelves(page).getByRole('button')).toHaveText(['Tous les modèles', 'Mes modèles', 'Canevif', 'Stratégie', 'Organisation et suivi', 'Produit', 'Recherche et design', 'Idées et ateliers', 'Priorités',
    'Amélioration et processus', 'Organisation des équipes', 'Réunions', 'Bilans', 'Cohésion d’équipe', 'Formation', 'Schémas', 'Agile', 'Design thinking', 'Gestion de projet', 'Services aux usagers']);
  await expect(shelves(page).getByRole('list', { name: 'Cas d’usage', exact: true }).getByRole('button')).toHaveCount(13);
  await expect(shelves(page).getByRole('list', { name: 'Façons de travailler', exact: true }).getByRole('button')).toHaveCount(4);
  await search(page).fill('lancer dix');
  await expect(templates(page).locator('[data-template]')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await expect(card(page, 'Rituel du lundi').locator('[data-template]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(templates(page)).toHaveCount(0);
  await expect.poll(async () => (await objectsOf(page, target)).map(({ text }) => text).sort()).toEqual(['Point bloquant', 'Priorité']);
  // Au centre de la vue de départ, qui est l’origine.
  const placed = await objectsOf(page, target);
  expect(Math.abs(Math.min(...placed.map(({ x }) => x)) + Math.max(...placed.map(({ x, w }) => x + w)))).toBeLessThan(4);
  await expectBoardFocused(page);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await objectsOf(page, target)).length).toBe(0);
  await redoReady(page);

  await button(toolbar(page), 'Modèles').click();
  await button(card(page, 'Rituel du lundi'), 'Actions de « Rituel du lundi »').click();
  await page.getByRole('menuitem', { name: 'Modifier', exact: true }).click();
  const editing = dialogNamed(page, 'Modifier le modèle');
  await editing.getByLabel('Nom du modèle').fill('Départ de semaine');
  await button(editing, 'Enregistrer').click();
  await expect(card(page, 'Départ de semaine').locator('[data-template]')).toBeFocused();
  await button(card(page, 'Départ de semaine'), 'Actions de « Départ de semaine »').click();
  await page.getByRole('menuitem', { name: 'Retirer', exact: true }).click();
  await button(dialogNamed(page, 'Retirer le modèle'), 'Retirer').click();
  await expect(card(page, 'Départ de semaine')).toHaveCount(0);
  await expect(button(shelves(page), 'Mes modèles')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(button(toolbar(page), 'Modèles')).toBeFocused();
});

test('depuis l’accueil, un modèle devient un nouveau tableau', async ({ page }) => {
  await registerByApi(page, 'Anne Coquille');
  await page.goto('/');
  await button(page, 'Modèles').click();
  await expect(search(page)).toBeFocused();
  // Un favori passe en tête, puis revient dans son rayon.
  const star = button(card(page, 'Bilan d’équipe'), 'Garder « Bilan d’équipe » en favori');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(templates(page).getByRole('region').first().getByRole('heading')).toHaveText('Favoris');
  await expect.poll(async () => (await api(page, '/api/templates')).favorites).toEqual(['canevif.bilan-equipe']);
  // Un modèle se range dans plusieurs catégories ; une catégorie se lit depuis son début.
  await templates(page).locator('.templates__results').evaluate(element => element.scrollTo(0, 900));
  await button(shelves(page), 'Réunions').click();
  await expect.poll(() => templates(page).locator('.templates__results').evaluate(element => element.scrollTop)).toBe(0);
  // D’abord les modèles faits pour une réunion, puis ceux qui y servent aussi ; le favori est déjà au-dessus.
  const meetings = readTemplateCatalog().filter(({ id, category, also = [] }) => id !== 'canevif.bilan-equipe' && [category, ...also].includes('meetings'))
    .sort((a, b) => Number(a.category !== 'meetings') - Number(b.category !== 'meetings'));
  expect(meetings.length).toBeGreaterThan(15);
  await expect(templates(page).getByRole('region', { name: 'Réussir une réunion', exact: true }).locator('.template-card strong'))
    .toHaveText(meetings.map(({ name }) => name));
  await expect(card(page, 'Bilan d’équipe')).toHaveCount(1);
  await card(page, 'Bilan d’équipe').locator('[data-template]').click();
  const creating = dialogNamed(page, 'Nouveau tableau');
  await expect(creating).toContainText('Modèle : Bilan d’équipe');
  await creating.getByLabel('Nom du tableau').fill('Bilan de décembre');
  await button(creating, 'Créer le tableau').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bilan de décembre' })).toBeVisible();
  const { objects } = (await api(page, '/api/templates')).templates.find(({ id }) => id === 'canevif.bilan-equipe');
  expect(await objectsOf(page, new URL(page.url()).searchParams.get('board'))).toHaveLength(objects);
});

test('« Partir d’un modèle » garde le nom saisi et se laisse retirer', async ({ page }) => {
  await registerByApi(page, 'Anne Coquille');
  await page.goto('/');
  await button(page, 'Nouveau tableau').click();
  const creating = dialogNamed(page, 'Nouveau tableau');
  await creating.getByLabel('Nom du tableau').fill('Mon atelier');
  await button(creating, 'Partir d’un modèle').click();
  await card(page, 'Des idées à l’essai').locator('[data-template]').click();
  await expect(creating.getByLabel('Nom du tableau')).toHaveValue('Mon atelier');
  await button(creating, 'Changer').click();
  await expect(templates(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(creating).toContainText('Modèle : Des idées à l’essai');
  await button(creating, 'Tableau vierge').click();
  await button(creating, 'Créer le tableau').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mon atelier' })).toBeVisible();
  expect(await objectsOf(page, new URL(page.url()).searchParams.get('board'))).toEqual([]);
});

test('un modèle publié pour l’espace se trouve chez un autre membre, sans pouvoir le retirer', async ({ page, browser }) => {
  const context = await browser.newContext();
  try {
    await registerByApi(page, 'Anne Coquille');
    const { organization } = await api(page, '/api/organizations', 'POST', { name: 'Atelier Nord' });
    const { token } = await api(page, `/api/organizations/${organization.id}/invites`, 'POST', {});
    const id = await boardWith(page, 'Tour de table', [note('Mon idée')]);
    await open(page, id);
    const publishing = await publishFromMenu(page);
    await publishing.getByLabel('Visible par').selectOption({ label: 'Les membres de Atelier Nord' });
    await button(publishing, 'Publier').click();
    await expect(page.getByText('Modèle « Tour de table » publié pour Atelier Nord.', { exact: true })).toBeVisible();

    const member = await context.newPage();
    const email = await registerByApi(member, 'Sacha Lune');
    await api(member, '/api/organization-invites/redeem', 'POST', { token });
    await member.goto('/');
    await button(member, 'Modèles').click();
    await button(shelves(member), 'Atelier Nord').click();
    await expect(templates(member).locator('[data-template]')).toHaveCount(1);
    await expect(button(card(member, 'Tour de table'), 'Garder « Tour de table » en favori')).toBeVisible();
    await expect(button(card(member, 'Tour de table'), 'Actions de « Tour de table »')).toHaveCount(0);

    // En lecture seule, le tableau n’offre pas la barre, mais se publie encore pour soi.
    await grantByApi(page, id, email, 'viewer');
    await member.goto(`/?board=${id}`);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await expect(button(member, 'Modèles')).toHaveCount(0);
    const own = await publishFromMenu(member);
    await expect(own.getByLabel('Visible par').locator('option')).toHaveText(['Moi']);
  } finally { await context.close(); }
});

test('en mode privé, ni pose ni publication', async ({ page }) => {
  await registerByApi(page, 'Anne Coquille');
  const id = await boardWith(page, 'Atelier', [note('Visible')]);
  await api(page, `/api/boards/${id}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(button(toolbar(page), 'Modèles')).toHaveCount(0);
  await expect(button(await openBoardMenu(page), 'Publier comme modèle')).toHaveCount(0);
});

test('un modèle plus grand que la vue se montre entier, un petit la laisse en place', async ({ page }) => {
  await registerByApi(page, 'Anne Coquille');
  for (const [name, x] of [['Frise étendue', 3000], ['Duo serré', 120]]) {
    await open(page, await boardWith(page, name, [note('Début'), note('Fin', { x })]));
    await button(await publishFromMenu(page), 'Publier').click();
    await expect(page.getByText(`Modèle « ${name} » publié dans Mes modèles.`, { exact: true })).toBeVisible();
  }
  const zoom = page.getByRole('button', { name: /^Niveau de zoom/u });
  const id = await createBoardByApi(page, 'Cible');
  await open(page, id);
  const before = await zoom.textContent();
  await button(toolbar(page), 'Modèles').click();
  await card(page, 'Duo serré').locator('[data-template]').click();
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(2);
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
  expect(await zoom.textContent()).toBe(before);
  await button(toolbar(page), 'Modèles').click();
  await card(page, 'Frise étendue').locator('[data-template]').click();
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(4);
  // 3 160 unités de large dans une fenêtre qui en montre moins de 1 440 : la vue recule assez pour les deux bords.
  await expect.poll(async () => Number.parseInt(await zoom.textContent(), 10)).toBeLessThan(45);
  await expect.poll(async () => Number.parseInt(await zoom.textContent(), 10)).toBeGreaterThan(15);
  await page.screenshot({ path: test.info().outputPath('large.png') });
});

test('à 390 px, les rayons défilent et le choix reste entier', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Anne Coquille');
  const id = await boardWith(page, 'Atelier', []);
  await open(page, id);
  await choosePaletteCommand(page, 'Modèles');
  await expect(templates(page).locator('[data-template]')).toHaveCount(readTemplateCatalog().length);
  const box = await templates(page).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await templates(page).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await card(page, 'Semaine de l’équipe').locator('[data-template]').click();
  await expect.poll(async () => (await objectsOf(page, id)).length).toBeGreaterThan(5);
});

for (const zoom of [1, .28]) test(`à 390 px et ${Math.round(zoom * 100)} % de zoom, un modèle plus large que l’écran arrive en entier`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Anne Coquille');
  const id = await boardWith(page, 'Atelier', []);
  await api(page, `/api/boards/${id}/start-view`, 'PUT', { x: 0, y: 0, zoom });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const level = async () => Number.parseInt(await page.getByRole('button', { name: /^Niveau de zoom/ }).textContent(), 10) / 100;
  await expect.poll(level).toBe(zoom);
  await choosePaletteCommand(page, 'Modèles');
  await card(page, 'Des idées à l’essai').locator('[data-template]').click();
  await expect.poll(async () => (await objectsOf(page, id)).length).toBeGreaterThan(5);
  const objects = await objectsOf(page, id);
  const width = Math.max(...objects.map(({ x, w }) => x + w)) - Math.min(...objects.map(({ x }) => x));
  expect(width * zoom).toBeGreaterThan(390);
  await expect.poll(async () => width * await level()).toBeLessThanOrEqual(390);
});

test.describe(() => {
  // Sous WebKit, une demande passée par le service de la page échappe à la réponse préparée ici.
  test.use({ serviceWorkers: 'block' });
  test('l’administration retire un modèle suspendu sans en voir le nom ni le contenu', async ({ page }) => {
    await registerByApi(page, 'Alix Espace');
    const { organization } = await api(page, '/api/organizations', 'POST', { name: 'Atelier' });
    const held = { id: `space.${organization.id}.${randomUUID()}`, scope: 'space', organizationId: organization.id, unavailable: true, withheld: true, manage: true,
      name: 'Modèle indisponible', description: '', category: 'other', objects: 0, bytes: 1200, w: 0, h: 0 };
    const asked = [];
    await page.route('**/api/templates/space.**', route => { asked.push(route.request().method()); return route.fulfill({ json: { removed: true } }); });
    await page.route('**/api/templates', async route => {
      const answer = await route.fetch(), list = await answer.json();
      await route.fulfill({ response: answer, json: { ...list, templates: [...list.templates, held] } });
    });
    await open(page, await boardWith(page, 'Place prise', [note('Un')]));
    await choosePaletteCommand(page, 'Modèles');
    await expect(card(page, 'Modèle indisponible')).toContainText('sans voir ce qu’il contient');
    await expect(card(page, 'Modèle indisponible')).not.toContainText(/suspendu/iu);
    await expect(card(page, 'Modèle indisponible').getByRole('button', { name: 'Garder « Modèle indisponible » en favori' })).toHaveCount(0);
    await button(templates(page), 'Actions de « Modèle indisponible »').click();
    await expect(page.getByRole('menuitem')).toHaveText(['Retirer']);
    await page.getByRole('menuitem', { name: 'Retirer', exact: true }).click();
    await button(dialogNamed(page, 'Retirer le modèle'), 'Retirer').click();
    await expect(card(page, 'Modèle indisponible')).toHaveCount(0);
    expect(asked).toEqual(['DELETE']);
  });
});
