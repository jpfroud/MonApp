import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const panel = page => page.getByRole('region', { name: 'Quiz de la présentation', exact: true });
const current = page => page.getByRole('combobox', { name: 'Cadre présenté', exact: true });
const mobileReader = { viewport: { width: 390, height: 760 }, hasTouch: true };

async function openRound(page, prompt) {
  const scope = panel(page);
  await button(scope, 'Ouvrir le quiz de ce cadre').press('Enter');
  const question = scope.getByRole('textbox', { name: 'Question de l’activité', exact: true });
  await question.fill(prompt);
  await question.press('Home');
  await expect(question).toHaveValue(prompt);
  await scope.getByRole('textbox', { name: 'Option 1', exact: true }).fill('Bonne réponse proposée');
  await scope.getByRole('textbox', { name: 'Option 2', exact: true }).fill('Autre réponse proposée');
  await scope.getByRole('combobox', { name: 'Réponse correcte', exact: true }).selectOption('1');
  await button(scope, 'Démarrer l’activité').press('Enter');
}

async function answer(page) {
  const scope = panel(page);
  const option = scope.getByRole('radio', { name: 'Bonne réponse proposée', exact: true });
  await expect(option).toBeEnabled();
  await option.focus();
  await expect(option).toBeFocused();
  await option.press('Space');
  await expect(option).toBeChecked();
  await button(scope, 'Envoyer ma réponse').press('Enter');
  await expect(scope.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
}

async function closeDuringJoin(page) {
  const scope = panel(page);
  const enroll = button(scope, 'Participer au classement');
  const toggle = button(page, 'Quiz de la présentation');
  const endpoint = /\/api\/boards\/[^/?]+\/presentation-quiz\?/u;
  const isJoin = request => request.method() === 'POST' && request.postDataJSON()?.action === 'join';
  const message = 'L’inscription a été interrompue.';
  const release = Promise.withResolvers();
  const captured = Promise.withResolvers();
  let fulfillment;
  const hold = route => {
    const request = route.request();
    if (!isJoin(request)) return route.fallback();
    fulfillment = release.promise.then(() => route.fulfill({ status: 503, json: { message } }));
    captured.resolve(request);
    return fulfillment;
  };
  await page.route(endpoint, hold);
  const response = page.waitForResponse(received => endpoint.test(received.url()) && isJoin(received.request()));
  const intercepted = Promise.race([captured.promise, response.then(received => {
    throw new Error(`Le POST d’inscription a répondu ${received.status()} avant interception.`);
  })]);
  try {
    const [request] = await Promise.all([intercepted, enroll.press('Enter')]);
    await expect(enroll).toBeDisabled();
    await expect(enroll).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
    await expect(current(page)).toBeVisible();
    release.resolve();
    const [failed] = await Promise.all([response, fulfillment]);
    expect(failed.request()).toBe(request);
    expect(failed.status()).toBe(503);
    await page.unroute(endpoint, hold);
    await toggle.press('Enter');
    await expect(scope.getByRole('alert')).toHaveText(message);
    await expect(enroll).toBeEnabled();
  } finally {
    release.resolve();
    if (fulfillment) await Promise.allSettled([fulfillment, response]);
  }
}

async function prepareFirstRound(host, readers) {
  const [, ...readerEmails] = await Promise.all([registerByApi(host, 'Alix Classement'),
    ...readers.map(({ page, name }) => registerByApi(page, name))]);
  const [first, second, final] = ['Quiz des parcours', 'Quiz de décision', 'Résultats de l’équipe'].map((text, index) => ({
    id: randomUUID(), text, type: 'frame', x: index * 480, y: 0, w: 420, h: 270,
  }));
  const creation = await host.request.post('/api/boards/import', { data: { name: 'Recette du classement', objects: [first, second, final] } });
  expect(creation.status()).toBe(201);
  const { board } = await creation.json();
  for (const email of readerEmails) await grantByApi(host, board.id, email, 'viewer');
  const views = [host, ...readers.map(({ page }) => page)];
  await Promise.all(views.map(view => view.goto(`/?board=${board.id}`)));
  for (const view of views) await expect(view.locator('#connection-status')).toContainText('En direct');
  await button(host, 'Options du tableau').click();
  await button(host, 'Lancer une présentation commune').click();
  for (const { page } of readers) await button(page, 'Rejoindre la présentation').click();
  await expect(current(host)).toHaveValue(first.id);

  await button(host, 'Quiz de la présentation').press('Enter');
  await expect(panel(host)).toBeFocused();
  await button(panel(host), 'Nouveau classement de quiz').press('Enter');
  for (const frame of [first, second]) {
    await panel(host).getByRole('combobox', { name: 'Cadre à ajouter', exact: true }).selectOption(frame.id);
    await button(panel(host), 'Ajouter le cadre de quiz').press('Enter');
  }
  await panel(host).getByRole('combobox', { name: 'Cadre des résultats', exact: true }).selectOption(final.id);
  await button(panel(host), 'Préparer le classement').press('Enter');
  await openRound(host, 'Première manche');
  return { board, second, final };
}

test('a presentation publishes a keyboard-accessible quiz leaderboard with an opt-in reader and private ordinary replies', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const mobile = await browser.newContext({ baseURL, ...mobileReader });
  const other = await browser.newContext({ baseURL });
  try {
    const [reader, privateReader] = await Promise.all([mobile.newPage(), other.newPage()]);
    const { board, second, final } = await prepareFirstRound(page, [
      { page: reader, name: 'Camille Heureuse' }, { page: privateReader, name: 'Ciel Anonyme' },
    ]);
    await button(panel(reader), 'Participer au classement').press('Enter');
    await expect(panel(reader).getByText('Vous participez au classement sous un pseudonyme.', { exact: true })).toBeVisible();
    await expect(panel(reader)).toBeFocused();
    await Promise.all([answer(reader), answer(privateReader)]);
    await expect(panel(reader).getByText(/^Bonne réponse ·/u)).toHaveCount(0);
    await button(panel(page), 'Clore l’activité').press('Enter');
    await expect(panel(reader).getByText(/Bonne réponse ·/u)).toBeVisible();

    await current(page).selectOption(second.id);
    await expect(current(reader)).toHaveValue(second.id);
    await openRound(page, 'Deuxième manche');
    await expect(panel(privateReader).getByRole('heading', { name: 'Deuxième manche', exact: true })).toBeVisible();
    await expect(button(panel(privateReader), 'Participer au classement')).toHaveCount(0);
    await Promise.all([answer(reader), answer(privateReader)]);
    await button(panel(page), 'Clore l’activité').press('Enter');
    await expect(panel(reader).getByText(/Bonne réponse ·/u)).toBeVisible();
    await current(page).selectOption(final.id);
    await expect(panel(reader).getByText('Le classement sera visible après sa publication.', { exact: true })).toBeVisible();
    await expect(panel(reader).getByRole('table')).toHaveCount(0);
    await button(panel(page), 'Publier le classement').press('Enter');
    const ownScore = panel(reader).getByRole('region', { name: 'Résultats affichés', exact: true })
      .locator('p').filter({ hasText: /^Votre résultat/u });
    await expect(ownScore).toContainText(/rang 1, 2\s000 points/u);
    await expect(panel(privateReader).getByRole('table').getByRole('row')).toHaveCount(2);
    await expect(panel(privateReader).getByText(/Votre résultat|Camille Heureuse|Ciel Anonyme/u)).toHaveCount(0);
    await expect(panel(reader).getByRole('table').getByRole('row').last()).toContainText(/Joueur [a-f0-9]{16}/u);
    await button(panel(reader), 'Fermer').press('Escape');
    await expect(button(reader, 'Quiz de la présentation')).toBeFocused();
    await button(page, 'Voile de projection').click();
    await expect(panel(privateReader)).toHaveCount(0);
    expect((await (await page.request.get(`/api/boards/${board.id}`)).json()).revision).toBe(0);
  } finally { await Promise.all([mobile.close(), other.close()]); }
});

test('Escape closes only the quiz while enrollment is pending', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const mobile = await browser.newContext({ baseURL, ...mobileReader, serviceWorkers: 'block' });
  try {
    const reader = await mobile.newPage();
    await prepareFirstRound(page, [{ page: reader, name: 'Camille Patiente' }]);
    await closeDuringJoin(reader);
  } finally { await mobile.close(); }
});
