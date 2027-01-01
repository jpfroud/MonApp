import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { readTemplateCatalog } from '../../server/template-catalog.mjs';
import { createBoardByApi, openAtStartView, redoReady, registerByApi, undoReady } from './support.mjs';

const delivered = readTemplateCatalog().map(({ id, name, objects, payload }) => ({ id, name, objects, scene: JSON.parse(payload) }));
const button = (view, name) => view.getByRole('button', { name, exact: true });
const dialogNamed = (page, name) => page.getByRole('dialog', { name, exact: true });
const templates = page => dialogNamed(page, 'Modèles');
const search = page => templates(page).getByRole('searchbox', { name: 'Rechercher un modèle', exact: true });
const choice = (page, id) => templates(page).locator(`[data-template="${id}"]`);
const read = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
const middle = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

// Par petits groupes, que la CI répartit entre ses machines.
test.describe.configure({ mode: 'parallel' });
const share = 7;
for (let first = 0; first < delivered.length; first += share) {
  const group = delivered.slice(first, first + share);
  test(`de « ${group[0].name} » à « ${group.at(-1).name} », chaque modèle se crée depuis l’accueil, se pose et s’annule en une fois`, async ({ page }) => {
    test.setTimeout(150_000);
    await registerByApi(page, 'Anne Coquille');
    for (const { id, name, objects } of group) {
      await page.goto('/');
      await button(page, 'Modèles').click();
      await search(page).fill(name);
      await choice(page, id).click();
      const creating = dialogNamed(page, 'Nouveau tableau');
      await expect(creating).toContainText(`Modèle : ${name}`);
      await creating.getByLabel('Nom du tableau').fill(`Essai de ${id}`);
      await button(creating, 'Créer le tableau').click();
      await expect(page.getByRole('heading', { level: 1, name: `Essai de ${id}` })).toBeVisible();
      expect(await read(page, new URL(page.url()).searchParams.get('board')), name).toHaveLength(objects);
    }
    const board = await createBoardByApi(page, 'Cible');
    await openAtStartView(page, board);
    for (const { id, name, objects } of group) {
      await button(page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }), 'Modèles').click();
      await search(page).fill(name);
      await choice(page, id).click();
      await expect.poll(async () => (await read(page, board)).length, name).toBe(objects);
      await undoReady(page);
      await page.keyboard.press('Control+z');
      await expect.poll(async () => (await read(page, board)).length, name).toBe(0);
      await redoReady(page);
    }
  });
}

/** Ouvre un tableau tiré du modèle, à une échelle où il tient dans la fenêtre, et rend de quoi glisser un objet vers un point. */
async function useTemplate(page, slug, look) {
  await registerByApi(page, 'Anne Coquille');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const response = await page.request.post(`/api/templates/canevif.${slug}/boards`, { data: { name: 'Atelier' }, headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Language': 'fr' } });
  const { board: { id } } = await response.json();
  const view = { ...look, zoom: .5 };
  await openAtStartView(page, id, view);
  const at = async point => {
    const box = await page.getByTestId('board-canvas').boundingBox();
    return { x: box.x + box.width / 2 + (point.x - view.x) * view.zoom, y: box.y + box.height / 2 + (point.y - view.y) * view.zoom };
  };
  const objects = await read(page, id);
  return { id, named: text => objects.find(object => object.text === text), drag: async (object, point) => {
    const [from, to] = [await at(middle(object)), await at(point)];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  }, now: async object => (await read(page, id)).find(entry => entry.id === object.id) };
}

test('« Planifier une itération » : une tâche glisse d’une grille à l’autre, qui la range', async ({ page }) => {
  const { named, drag, now } = await useTemplate(page, 'planifier-iteration', { x: 1200, y: 420 });
  const [task, waiting, chosen] = [named('Assez petite pour finir en deux jours'), named('3. Les tâches possibles'), named('4. Ce que nous finirons')];
  const before = chosen.gridArea.noteIds.length;
  await drag(task, middle(named('Glissez ici ce qui tient dans le temps')));
  await expect.poll(async () => (await now(task)).frameParentId).toBe(chosen.id);
  const [left, right] = [await now(waiting), await now(chosen)];
  expect([left.gridArea.noteIds.includes(task.id), right.gridArea.noteIds.includes(task.id), right.gridArea.noteIds.length]).toEqual([false, true, before + 1]);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await now(task)).frameParentId).toBe(waiting.id);
});

test('« Tableau Kanban » : une tâche change de colonne et d’étiquette', async ({ page }) => {
  const { named, drag, now } = await useTemplate(page, 'kanban', { x: 900, y: 420 });
  const [task, doing] = [named('La plus urgente en haut'), named('En cours')];
  expect(task.tags).toEqual(['À faire']);
  await drag(task, { x: doing.x + doing.w * .75, y: doing.y + 300 });
  await expect.poll(async () => { const { frameParentId, tags } = await now(task); return [frameParentId, tags]; }).toEqual([doing.id, ['En cours']]);
});

test('« Impact et effort » : une idée quitte sa grille et reste où on la pose', async ({ page }) => {
  const { named, drag, now } = await useTemplate(page, 'impact-effort', { x: 940, y: 420 });
  const [idea, quadrant] = [named('Une idée par post-it'), named('À faire tout de suite')];
  await drag(idea, { x: quadrant.x + 400, y: quadrant.y + 250 });
  await expect.poll(async () => (await now(idea)).frameParentId).toBe(quadrant.id);
  const placed = middle(await now(idea));
  expect(Math.hypot(placed.x - quadrant.x - 400, placed.y - quadrant.y - 250)).toBeLessThan(30);
});

test('les flèches suivent les rangées et passent d’un but au suivant', async ({ page }) => {
  await registerByApi(page, 'Anne Coquille');
  await page.goto('/');
  await button(page, 'Modèles').click();
  await expect(choice(page, delivered[0].id)).toBeAttached();
  const focused = () => page.evaluate(() => document.activeElement?.dataset.template);
  // Sans passer par le rôle de la fenêtre : relu depuis la page, il fait tomber le Firefox des essais.
  const [first, second] = await page.evaluate(() => [...document.querySelectorAll('.templates__results section')].slice(0, 2).map(section => {
    const list = [...section.querySelectorAll('[data-template]')];
    const tops = [...new Set(list.map(element => Math.round(element.getBoundingClientRect().top)))];
    return tops.map(top => list.filter(element => Math.round(element.getBoundingClientRect().top) === top).map(element => element.dataset.template));
  }));
  expect([first[0].length, second[0].length]).toEqual([3, 3]);
  await page.keyboard.press('ArrowDown');
  // Toute la première section, puis la première rangée de la suivante, et retour.
  for (const row of [...first, second[0]]) { await expect.poll(focused).toBe(row[0]); await page.keyboard.press('ArrowDown'); }
  await expect.poll(focused).toBe(second[1][0]);
  await page.keyboard.press('ArrowUp');
  await expect.poll(focused).toBe(second[0][0]);
  await page.keyboard.press('ArrowRight');
  await expect.poll(focused).toBe(second[0][1]);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await expect.poll(focused).toBe(first.at(-1)[0]);
});

test('une recherche regarde dans tous les modèles, et un favori retiré laisse le clavier sur son voisin', async ({ page }) => {
  await registerByApi(page, 'Anne Coquille');
  await page.goto('/');
  await button(page, 'Modèles').click();
  await button(templates(page), 'Réunions').click();
  await search(page).fill('swot');
  await expect(choice(page, 'canevif.swot')).toBeVisible();
  await expect(templates(page).getByRole('status')).toHaveText('1 résultat');
  await search(page).fill('');
  for (const name of ['Analyse SWOT', 'Feuille de route']) await button(templates(page), `Garder « ${name} » en favori`).click();
  await button(templates(page), 'Favoris').click();
  await expect(templates(page).locator('[data-template]')).toHaveCount(2);
  await button(templates(page), 'Garder « Analyse SWOT » en favori').focus();
  await page.keyboard.press('Enter');
  await expect(templates(page).locator('[data-template]')).toHaveCount(1);
  await expect(choice(page, 'canevif.feuille-de-route')).toBeFocused();
});

test('un modèle se trouve par un mot voisin, en français ou en anglais, et se choisit au clavier', async ({ page }) => {
  await registerByApi(page, 'Anne Coquille');
  await page.goto('/');
  await button(page, 'Modèles').focus();
  await page.keyboard.press('Enter');
  await expect(search(page)).toBeFocused();
  for (const [words, slug] of [['gantt', 'planning-projet'], ['ishikawa', 'causes-effet'], ['stakeholder', 'parties-prenantes'], ['sailboat', 'bilan-voilier'], ['arete de poisson', 'causes-effet'], ['ffom', 'swot'], ['icebreaker', 'brise-glace'], ['flowchart', 'logigramme'], ['premortem', 'pre-mortem'], ['pros and cons', 'pour-contre'], ['etoile de mer', 'etoile-de-mer'], ['org chart', 'organigramme'], ['onboarding', 'accueil-arrivant']]) {
    await search(page).fill(words);
    // Le modèle attendu vient en tête, et la liste reste courte.
    await expect(templates(page).locator('[data-template]').first(), words).toHaveAttribute('data-template', `canevif.${slug}`);
    expect(await templates(page).locator('[data-template]').count(), words).toBeLessThanOrEqual(5);
  }
  await search(page).fill('résoudre un problème');
  await expect(templates(page).locator('[data-template]').first()).toBeVisible();
  await search(page).fill('icebreaker');
  await page.keyboard.press('ArrowDown');
  await expect(choice(page, 'canevif.brise-glace')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialogNamed(page, 'Nouveau tableau')).toContainText('Modèle : Brise-glace : météo et questions');
});

test('les vignettes sont de vrais dessins, sur une couleur propre à leur catégorie', async ({ page }) => {
  test.setTimeout(150_000);
  await registerByApi(page, 'Anne Coquille');
  await page.goto('/');
  await button(page, 'Modèles').click();
  const art = templates(page).locator('.template-card .template-card__art');
  await expect(art).toHaveCount(delivered.length);
  for (let index = 0; index < delivered.length; index += 1) {
    await art.nth(index).scrollIntoViewIfNeeded();
    await expect.poll(() => art.nth(index).locator('img').evaluate(image => image.naturalWidth / image.clientWidth).catch(() => 0), delivered[index].id).toBeGreaterThanOrEqual(1.5);
  }
  // Une couleur par catégorie, et jamais la même pour deux.
  const colors = await page.evaluate(() => [...document.querySelectorAll('.template-card .template-card__art')].map(element => [element.dataset.category, getComputedStyle(element).backgroundColor]));
  expect(new Set(colors.map(([category]) => category)).size).toBe(13);
  expect([new Set(colors.map(pair => pair.join())).size, new Set(colors.map(([, color]) => color)).size]).toEqual([13, 13]);
});

test('parcourir toute la bibliothèque plusieurs fois de suite ne se heurte à aucune limite', async ({ page }) => {
  await registerByApi(page, 'Anne Coquille');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const answers = [];
  for (let round = 0; round < 2; round += 1) answers.push(...await Promise.all(delivered.map(({ id }) => page.request.get(`/api/templates/${id}`, { headers: { 'X-Canevif-Account': user.id } }))));
  expect(answers.length).toBeGreaterThan(200);
  expect(new Set(answers.map(answer => answer.status()))).toEqual(new Set([200]));
});

test('un modèle publié garde la limite des lectures lourdes', async ({ page }) => {
  await registerByApi(page, 'Anne Coquille');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const boardId = (await (await page.request.post('/api/templates/canevif.swot/boards', { data: { name: 'Atelier' }, headers })).json()).board.id;
  const published = await page.request.post('/api/templates', { data: { requestId: randomUUID(), boardId, organizationId: null, name: 'Rituel', description: '', category: 'other' }, headers });
  expect(published.status()).toBe(201);
  const { template: { id } } = await published.json();
  const statuses = (await Promise.all(Array.from({ length: 140 }, () => page.request.get(`/api/templates/${id}`, { headers })))).map(answer => answer.status());
  expect(new Set(statuses)).toEqual(new Set([200, 429]));
});

test('chaque vignette annonce la durée et le nombre de personnes ; chaque rayon, combien il contient', async ({ page }) => {
  await registerByApi(page, 'Anne Coquille');
  await page.goto('/');
  await button(page, 'Modèles').click();
  await expect(choice(page, delivered[0].id)).toBeAttached();
  await expect(templates(page).locator('.template-card__guide')).toHaveCount(delivered.length);
  await expect(templates(page).locator('.template-card').filter({ has: page.locator('[data-template="canevif.swot"]') }).locator('.template-card__guide')).toHaveText('1 h · 3 à 10 personnes');
  // Un lecteur d’écran l’annonce avec la description.
  await expect(choice(page, 'canevif.swot')).toHaveAccessibleDescription(/^1 h · 3 à 10 personnes .+/u);
  await expect(button(templates(page), 'Tous les modèles')).toHaveAttribute('data-count', String(delivered.length));
  // Le nombre se voit, et un lecteur d’écran l’annonce sans changer le nom du bouton.
  await expect(button(templates(page), 'Tous les modèles')).toHaveAccessibleDescription(`${delivered.length} modèles`);
  expect(await button(templates(page), 'Tous les modèles').evaluate(element => getComputedStyle(element, '::after').content)).toContain(String(delivered.length));
  await button(templates(page), 'Schémas').click();
  await expect(templates(page).locator('[data-template]')).toHaveCount(Number(await button(templates(page), 'Schémas').getAttribute('data-count')));
});
