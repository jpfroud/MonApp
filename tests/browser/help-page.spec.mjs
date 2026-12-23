import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createBoardByApi, openAtStartView, registerByApi } from './support.mjs';
import { chooseAccountCommand } from './home-support.mjs';
import { shortcutsPanel } from './shortcuts-support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

const button = (view, name) => view.getByRole('button', { name, exact: true });
const link = (view, name) => view.getByRole('link', { name, exact: true });
const heading = (view, name) => view.getByRole('heading', { level: 1, name, exact: true });
const topics = page => page.getByRole('navigation', { name: 'Rubriques', exact: true });
const search = page => page.getByRole('searchbox', { name: 'Rechercher dans l’aide', exact: true });
const text = page => page.getByRole('main');
const addressed = (page, hash) => expect.poll(() => new URL(page.url()).hash).toBe(hash);
const scrolled = page => page.evaluate(() => window.scrollY);
/** Hauteur de la page une fois l’affichage posé : le navigateur peut encore la changer après un retour en arrière. */
const settledHeight = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(window.scrollY)))));
const answers = page => text(page).getByRole('listitem').getByRole('link');
async function expectAccessible(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
}

/** L’aide s’ouvre dans un nouvel onglet : le tableau reste où il est. */
async function openedBeside(page, open) {
  const [help] = await Promise.all([page.context().waitForEvent('page'), open()]);
  await expect(heading(help, 'Que voulez-vous faire ?')).toBeVisible();
  expect(new URL(help.url()).pathname).toBe('/aide');
  expect(await help.evaluate(() => window.opener)).toBeNull();
  await help.close();
}

test('the help is read without an account, topic by topic, each with its address', async ({ page }) => {
  const requests = [];
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  await page.goto('/aide');
  await expect(heading(page, 'Que voulez-vous faire ?')).toBeVisible();
  await expect(page).toHaveTitle('Aide de Canevif');
  // La liste de gauche et les cartes mènent aux mêmes rubriques.
  const listed = await topics(page).getByRole('link').evaluateAll(links => links.map(item => item.hash));
  expect(listed.length).toBeGreaterThan(30);
  expect(await text(page).getByRole('listitem').getByRole('link').evaluateAll(links => links.map(item => item.hash))).toEqual(listed);

  await link(topics(page), 'Vote').click();
  await expect(heading(page, 'Vote')).toBeFocused();
  await expect(page).toHaveTitle('Vote — Aide de Canevif');
  await expect(link(topics(page), 'Vote')).toHaveAttribute('aria-current', 'page');
  await addressed(page, '#vote');
  await expect(text(page)).toContainText('Tout le monde peut voter, lecteurs compris.');
  await text(page).getByRole('navigation', { name: 'Rubriques voisines', exact: true }).getByRole('link', { name: 'Mode privé', exact: true }).click();
  await expect(heading(page, 'Mode privé')).toBeVisible();

  // Une adresse reçue ouvre sa rubrique, montrée aussi dans la liste de gauche ; une rubrique inconnue le dit et propose les autres.
  await page.goto('/aide#telephone');
  await page.reload();
  await expect(heading(page, 'Sur un téléphone')).toBeVisible();
  await expect(link(topics(page), 'Sur un téléphone')).toBeInViewport({ ratio: 0.9 });
  await page.goto('/aide#autrefois');
  await expect(heading(page, 'Que voulez-vous faire ?')).toBeVisible();
  await expect(text(page)).toContainText('Cette rubrique n’existe plus. Voici les autres.');
  expect(requests.filter(path => path.startsWith('/api/'))).toEqual([]);
});

test('every topic of the help shows its text, and its links lead somewhere', async ({ page }) => {
  await page.goto('/aide');
  const listed = await topics(page).getByRole('link').evaluateAll(links => links.map(item => ({ hash: item.hash, name: item.textContent })));
  for (const { hash, name } of listed) {
    await page.goto(`/aide${hash}`);
    await expect(heading(page, name)).toBeVisible();
    const { lines, marks, targets } = await text(page).evaluate(main => ({
      lines: [...main.querySelectorAll('article section li')].map(line => line.textContent),
      marks: main.querySelector('article').textContent.match(/[`«»]/gu),
      targets: [...main.querySelectorAll('a')].map(item => item.hash).filter(Boolean),
    }));
    expect(lines.length, name).toBeGreaterThan(0);
    // Les noms et les touches sont mis en forme : ni guillemet ni accent grave ne reste dans le texte.
    expect(marks, name).toBeNull();
    for (const target of targets) expect(listed.map(entry => entry.hash), name).toContain(target);
  }
});

test('the search of the help answers while typing, by mouse and by keyboard', async ({ page }) => {
  await page.goto('/aide');
  // Le nombre de réponses s’annonce dans une zone présente dès l’ouverture : sinon un lecteur d’écran se tait.
  await expect(text(page).getByRole('status')).toHaveText('');
  await search(page).fill('Comment relier deux post-it ?');
  await expect(heading(page, 'Résultats')).toBeVisible();
  await expect(text(page).getByRole('status')).toHaveText(/^\d+ rubriques trouvées\.$/u);
  const results = answers(page);
  await expect(results.first()).toContainText('Flèches et liens');
  await expect(results.first().locator('mark').first()).toHaveText('relier');
  await results.first().click();
  await expect(heading(page, 'Flèches et liens')).toBeFocused();
  await expect(search(page)).toHaveValue('');

  // Entrée ouvre la première réponse, même quand sa rubrique est déjà derrière les résultats.
  for (let time = 0; time < 2; time++) {
    await search(page).fill('étiquettes');
    await expect(heading(page, 'Résultats')).toBeVisible();
    await search(page).press('Enter');
    await expect(heading(page, 'Étiquettes')).toBeFocused();
    await addressed(page, '#etiquettes');
  }

  await search(page).fill('xylophone');
  await expect(heading(page, 'Aucune rubrique ne correspond')).toBeVisible();
  await expect(text(page).getByRole('status')).toHaveText('Aucune rubrique ne correspond.');
  await search(page).press('Enter');
  await expect(heading(page, 'Aucune rubrique ne correspond')).toBeVisible();
  await search(page).press('Escape');
  await expect(heading(page, 'Étiquettes'), 'Échap rend la rubrique que l’on lisait').toBeVisible();
  await search(page).fill('xylophone');
  await button(text(page), 'Voir toutes les rubriques').click();
  await expect(heading(page, 'Que voulez-vous faire ?')).toBeVisible();
});

test('going back finds the page as it was left, its height, its search and the link followed', async ({ page }) => {
  // Une fenêtre basse : la rubrique, les cartes et la liste de gauche dépassent toutes l’écran.
  await page.setViewportSize({ width: 1200, height: 460 });
  await page.goto('/aide#selection');
  const next = text(page).getByRole('navigation', { name: 'Rubriques voisines', exact: true }).getByRole('link', { name: 'Couleurs et mise en forme', exact: true });
  await next.scrollIntoViewIfNeeded();
  const left = await scrolled(page);
  expect(left).toBeGreaterThan(100);
  await next.click();
  await expect(heading(page, 'Couleurs et mise en forme')).toBeFocused();
  expect(await settledHeight(page)).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 300));
  await expect.poll(() => scrolled(page)).toBe(300);
  await page.goBack();
  await expect(next).toBeFocused();
  expect(await settledHeight(page)).toBe(left);
  // En avançant aussi, on retrouve la hauteur que l’on avait. Le titre a le clavier : la rubrique est annoncée.
  await page.goForward();
  await expect(heading(page, 'Couleurs et mise en forme')).toBeFocused();
  expect(await settledHeight(page)).toBe(300);
  const listed = link(topics(page), 'Sur un téléphone');
  await listed.click();
  await expect(heading(page, 'Sur un téléphone')).toBeFocused();
  await page.goBack();
  await expect(heading(page, 'Couleurs et mise en forme')).toBeVisible();
  await expect(listed).toBeFocused();

  // Une recherche commencée au milieu d’une rubrique montre ses réponses depuis la première.
  await page.evaluate(() => window.scrollTo(0, 300));
  await expect.poll(() => scrolled(page)).toBeGreaterThan(100);
  await search(page).fill('minuteur');
  await expect(heading(page, 'Résultats')).toBeInViewport({ ratio: 1 });
  expect(await scrolled(page)).toBe(0);
  await search(page).press('ArrowDown');
  await expect(answers(page).first()).toBeFocused();
  await answers(page).first().press('ArrowDown');
  const second = answers(page).nth(1);
  await expect(second).toBeFocused();
  await second.press('Enter');
  await expect(heading(page, 'Résultats')).toHaveCount(0);
  await page.goBack();
  await expect(search(page)).toHaveValue('minuteur');
  await expect(second).toBeFocused();
  await second.press('ArrowUp');
  await answers(page).first().press('ArrowUp');
  await expect(search(page)).toBeFocused();
});

test('a lone letter that is no key leaves the page where it is, and a key finds its topics', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 460 });
  await page.goto('/aide#selection');
  const title = heading(page, 'Sélectionner, aligner et grouper');
  await expect(title).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 300));
  await search(page).focus();
  const left = await settledHeight(page);
  expect(left).toBeGreaterThan(100);
  await page.keyboard.type('w');
  await expect(search(page)).toHaveValue('w');
  await expect(heading(page, 'Résultats')).toHaveCount(0);
  await expect(title).toHaveCount(1);
  await expect(page.getByText('Aucune rubrique ne correspond.', { exact: true })).toHaveCount(0);
  expect(await settledHeight(page)).toBe(left);
  // L’effacer ne bouge pas non plus la lecture.
  await page.keyboard.press('Backspace');
  await expect(search(page)).toHaveValue('');
  expect(await settledHeight(page)).toBe(left);

  await page.keyboard.type('d');
  await expect(heading(page, 'Résultats')).toBeInViewport({ ratio: 1 });
  expect(await settledHeight(page)).toBe(0);
  await expect(answers(page).filter({ hasText: 'Dessin' }).first()).toBeVisible();
});

test('a topic opens in another tab without changing the one being read', async ({ page }) => {
  await page.goto('/aide#post-it');
  await expect(heading(page, 'Post-it')).toBeVisible();
  const [other] = await Promise.all([page.context().waitForEvent('page'), link(topics(page), 'Vote').click({ modifiers: ['ControlOrMeta'] })]);
  await expect(heading(other, 'Vote')).toBeVisible();
  await expect(heading(page, 'Post-it')).toBeVisible();
  await addressed(page, '#post-it');
  await other.close();
});

test('a help that did not load is tried again at the topic asked for', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const code = /\/assets\/HelpPage-[^/]+\.js$/u;
    await page.route(code, route => route.abort());
    await page.goto('/aide#vote');
    await expect(page.getByRole('alert')).toHaveText('L’aide n’a pas pu être chargée.');
    await page.unroute(code);
    await button(page, 'Réessayer').click();
    await expect(heading(page, 'Vote')).toBeVisible();
  } finally { await context.close(); }
});

test('the help is read with the keyboard alone', async ({ page }) => {
  await page.goto('/aide');
  await expect(heading(page, 'Que voulez-vous faire ?')).toBeVisible();
  const skip = link(page, 'Aller au texte');
  await skip.focus();
  await expect(skip).toBeInViewport({ ratio: 1 });
  await skip.press('Enter');
  await expect(heading(page, 'Que voulez-vous faire ?')).toBeFocused();

  const card = text(page).getByRole('link', { name: /^Pointeur laser/u });
  await card.focus();
  await expect(card).toBeInViewport({ ratio: 1 });
  await card.press('Enter');
  await expect(heading(page, 'Pointeur laser')).toBeFocused();
  expect(await scrolled(page)).toBe(0);
  await page.goBack();
  await expect(card).toBeFocused();
  await expect(card).toBeInViewport({ ratio: 1 });
  await expectAccessible(page);
  await page.goto('/aide#ecran');
  await expect(heading(page, 'Se repérer sur un tableau')).toBeVisible();
  await expectAccessible(page);
  await search(page).fill('vote');
  await expect(heading(page, 'Résultats')).toBeVisible();
  await expectAccessible(page);
});

test('the help fits a phone, and each target is large enough for a finger', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.goto('/aide');
    await expect(heading(page, 'Que voulez-vous faire ?')).toBeVisible();
    await expect(topics(page)).toBeHidden();
    expect(await fits()).toBe(0);
    const small = () => page.locator('.help-header a, .help-header input, .help-header button, .help-main a, .help-main button').evaluateAll(targets => targets
      .filter(target => target.getBoundingClientRect().height < 44).map(target => target.textContent || target.ariaLabel));
    expect(await small()).toEqual([]);

    await text(page).getByRole('link', { name: /^Sur un téléphone/u }).tap();
    await expect(heading(page, 'Sur un téléphone')).toBeVisible();
    expect(await fits()).toBe(0);
    await link(page, 'Toutes les rubriques').tap();
    await expect(heading(page, 'Que voulez-vous faire ?')).toBeVisible();
    await page.goto('/aide#ecran');
    await expect(page.getByRole('img', { name: /^Écran d’un tableau/u })).toBeVisible();
    expect(await fits()).toBe(0);
    expect(await small()).toEqual([]);
    await search(page).fill('lignes et colonnes');
    await expect(heading(page, 'Résultats')).toBeVisible();
    expect(await small()).toEqual([]);
    await text(page).getByRole('link', { name: /^Tableau en lignes et colonnes/u }).tap();
    await expect(heading(page, 'Tableau en lignes et colonnes')).toBeVisible();
    expect(await fits()).toBe(0);
  } finally {
    await context.close();
  }
});

test('the help opens beside the board, the home page and the list of shortcuts', async ({ page }) => {
  await registerByApi(page, 'Anne Curieuse');
  const id = await createBoardByApi(page, 'Tableau en cours');
  await page.goto('/');
  await openedBeside(page, () => link(page, 'Aide').click());

  await openAtStartView(page, id);
  await button(page, 'Aide').click();
  await openedBeside(page, () => page.getByRole('menu', { name: 'Aide', exact: true }).getByRole('menuitem', { name: 'Documentation (nouvel onglet)', exact: true }).click());
  await page.keyboard.press('?');
  await openedBeside(page, () => link(shortcutsPanel(page), 'Ouvrir la documentation dans un nouvel onglet').click());
  await expect(page).toHaveURL(new RegExp(`board=${id}`, 'u'));
  await expect(page.locator('#connection-status')).toContainText('En direct');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(link(page, 'Aide')).toHaveCount(0);
  await openedBeside(page, () => chooseAccountCommand(page, 'Aide (nouvel onglet)'));
});
