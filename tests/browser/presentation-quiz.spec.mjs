import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const panel = page => page.getByRole('region', { name: 'Quiz de la présentation', exact: true });
const current = page => page.getByRole('combobox', { name: 'Zone présentée', exact: true });
const mobileReader = { viewport: { width: 390, height: 760 }, hasTouch: true };

async function openRound(page, prompt, configure) {
  const scope = panel(page);
  await button(scope, 'Ouvrir le quiz de cette zone').press('Enter');
  const question = scope.getByRole('textbox', { name: 'Question de l’activité', exact: true });
  await question.fill(prompt);
  await question.press('Home');
  await expect(question).toHaveValue(prompt);
  await scope.getByRole('textbox', { name: 'Option 1', exact: true }).fill('Bonne réponse proposée');
  await scope.getByRole('textbox', { name: 'Option 2', exact: true }).fill('Autre réponse proposée');
  await scope.getByRole('combobox', { name: 'Réponse correcte', exact: true }).selectOption('1');
  if (configure) await configure(scope);
  await button(scope, 'Démarrer l’activité').press('Enter');
}

async function answerIn(scope) {
  const option = scope.getByRole('radio', { name: 'Bonne réponse proposée', exact: true });
  await expect(option).toBeEnabled();
  await option.focus();
  await expect(option).toBeFocused();
  await option.press('Space');
  await expect(option).toBeChecked();
  await button(scope, 'Envoyer ma réponse').press('Enter');
  await expect(scope.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
}

const answer = page => answerIn(panel(page));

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

async function prepareFirstRound(host, readers, openFirst = true) {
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
  await showBoardOptionsGroup(host, 'Vues et présentation');
  await button(host, 'Lancer une présentation commune').click();
  for (const { page } of readers) await button(page, 'Rejoindre la présentation').click();
  await expect(current(host)).toHaveValue(first.id);

  await button(host, 'Quiz de la présentation').press('Enter');
  await expect(panel(host)).toBeFocused();
  await button(panel(host), 'Nouveau classement de quiz').press('Enter');
  for (const frame of [first, second]) {
    await panel(host).getByRole('combobox', { name: 'Zone à ajouter', exact: true }).selectOption(frame.id);
    await button(panel(host), 'Ajouter la zone de quiz').press('Enter');
  }
  await panel(host).getByRole('combobox', { name: 'Zone des résultats', exact: true }).selectOption(final.id);
  await button(panel(host), 'Préparer le classement').press('Enter');
  if (openFirst) await openRound(host, 'Première manche');
  return { board, second, final };
}

test('opening the quiz directly styles its close action and keeps it keyboard accessible on mobile', async ({ page, browser, baseURL }) => {
  const mobile = await browser.newContext({ baseURL, ...mobileReader, serviceWorkers: 'block' });
  try {
    const reader = await mobile.newPage();
    await prepareFirstRound(page, [{ page: reader, name: 'Participant sur mobile' }]);
    const toggle = button(reader, 'Quiz de la présentation');
    const scope = panel(reader);
    await expect(scope).toBeVisible();
    await toggle.press('Enter');
    await expect(scope).toHaveCount(0);
    await toggle.press('Enter');
    const close = button(scope, 'Fermer');
    await expect(scope).toBeFocused();
    await expect(close).toHaveCSS('min-height', '28px');
    await expect(close).toHaveCSS('display', 'flex');
    await expect(close).toHaveCSS('border-top-width', '0px');
    expect(await scope.evaluate(element => {
      const { left, right } = element.getBoundingClientRect();
      return left >= 0 && right <= innerWidth && element.scrollWidth <= element.clientWidth;
    })).toBe(true);
    await reader.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('outline-width', '2px');
    await reader.keyboard.press('Enter');
    await expect(scope).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
    await expect(current(reader)).toBeVisible();
  } finally { await mobile.close(); }
});

test('a timed round keeps its opening identity and stops keyboard answers without publishing results', async ({ page, browser, baseURL }) => {
  test.setTimeout(75_000);
  const mobile = await browser.newContext({ baseURL, viewport: { width: 360, height: 760 } });
  const other = await browser.newContext({ baseURL });
  try {
    const [reader, waiting] = await Promise.all([mobile.newPage(), other.newPage()]);
    const { board } = await prepareFirstRound(page, [
      { page: reader, name: 'Participant chronométré' }, { page: waiting, name: 'Participant en attente' },
    ], false);
    const hostQuiz = panel(page);
    const readerQuiz = panel(reader);
    const endpoint = /\/api\/boards\/[^/?]+\/presentation-quiz\?/u;
    await expect(button(hostQuiz, 'Ouvrir le quiz de cette zone')).toBeVisible();
    await page.evaluate(() => {
      const request = window.fetch;
      const attempts = window.quizOpenAttempts = [];
      window.fetch = async (input, options) => {
        if (typeof input === 'string' && input.includes('/presentation-quiz?') && options?.method === 'POST') {
          const command = JSON.parse(options.body);
          if (command.action === 'open') {
            attempts.push(command);
            if (attempts.length <= 3) return Response.json({ message: 'Confirmation indisponible.' }, { status: 503 });
          }
        }
        return request(input, options);
      };
    });
    const openingAttempts = () => page.evaluate(() => window.quizOpenAttempts);

    await button(hostQuiz, 'Ouvrir le quiz de cette zone').press('Enter');
    await hostQuiz.getByRole('textbox', { name: 'Question de l’activité', exact: true }).fill('Manche chronométrée');
    await hostQuiz.getByRole('textbox', { name: 'Option 1', exact: true }).fill('Premier choix');
    await hostQuiz.getByRole('textbox', { name: 'Option 2', exact: true }).fill('Second choix');
    await hostQuiz.getByRole('combobox', { name: 'Réponse correcte', exact: true }).selectOption('1');
    const mode = hostQuiz.getByRole('combobox', { name: 'Temps de réponse' });
    const duration = hostQuiz.getByRole('spinbutton', { name: 'Durée en secondes' });
    const start = button(hostQuiz, 'Démarrer l’activité');
    await expect(mode).toHaveValue('unlimited');
    await expect(duration).toHaveCount(0);
    await mode.selectOption({ label: 'Chronométrée' });
    await expect(duration).toHaveValue('30');
    for (const invalid of ['14', '121', '15.5']) {
      await duration.fill(invalid);
      await start.press('Enter');
      expect(await duration.evaluate(field => field.validity.valid)).toBe(false);
    }
    expect(await openingAttempts()).toHaveLength(0);
    await duration.fill('30');
    for (let sent = 1; sent <= 2; sent++) {
      await start.press('Enter');
      await expect.poll(openingAttempts).toHaveLength(sent);
      await expect(hostQuiz.getByRole('alert')).toHaveText('Confirmation indisponible.');
      await expect(start).toBeEnabled();
    }
    const [initial, replay] = await openingAttempts();
    expect(replay).toEqual(initial);
    expect(initial.durationSeconds).toBe(30);
    expect(initial.activity).not.toHaveProperty('durationSeconds');

    const bonus = hostQuiz.getByRole('radio', { name: 'Bonus de vitesse', exact: true });
    await bonus.press('Space');
    await start.press('Enter');
    await expect.poll(openingAttempts).toHaveLength(3);
    await expect(start).toBeEnabled();
    const [, , changedMode] = await openingAttempts();
    expect(changedMode.activity.id).not.toBe(initial.activity.id);
    expect(changedMode).toMatchObject({ durationSeconds: 30, speedBonus: true });

    await duration.fill('15');
    const [opened] = await Promise.all([
      page.waitForResponse(response => endpoint.test(response.url()) && response.request().postDataJSON()?.action === 'open'),
      start.press('Enter'),
    ]);
    expect(opened.status()).toBe(200);
    const changed = opened.request().postDataJSON();
    expect(changed.activity.id).not.toBe(initial.activity.id);
    expect(changed.durationSeconds).toBe(15);
    expect(changed.speedBonus).toBe(true);
    const { frame } = await opened.json();
    expect(frame.activity.timing.endsAt).toBeGreaterThan(frame.activity.timing.serverNow);
    await expect(readerQuiz.getByRole('timer', { name: 'Temps restant pour répondre' })).toBeVisible();
    await expect(button(readerQuiz, 'Participer au classement')).toBeEnabled();
    const waitingEnrollment = button(panel(waiting), 'Participer au classement');
    await waitingEnrollment.focus();
    await expect(waitingEnrollment).toBeFocused();
    const radio = readerQuiz.getByRole('radio', { name: 'Premier choix', exact: true });
    await radio.focus();
    await radio.press('Space');
    await button(readerQuiz, 'Envoyer ma réponse').press('Enter');
    await expect(readerQuiz.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
    await radio.focus();

    const lateRead = await mobile.newPage();
    await lateRead.addInitScript(path => {
      const request = window.fetch;
      let firstRead = true;
      window.fetch = async (input, options) => {
        if (typeof input !== 'string' || input !== path || !firstRead) return request(input, options);
        firstRead = false;
        // Model slow outbound delivery before the server observes the remaining time.
        await new Promise(resolve => setTimeout(resolve, 3_000));
        const response = await request(input, options);
        const { activity: { timing } } = await response.clone().json();
        window.quizObservation = { remaining: timing.endsAt - timing.serverNow, receivedAt: performance.now() };
        return response;
      };
    }, `/api/boards/${board.id}/activities`);
    await lateRead.goto(`/?atelier=${board.id}`);
    const lateTimer = lateRead.getByRole('timer', { name: 'Temps restant pour répondre' });
    await expect(lateTimer).toBeVisible();
    const observation = await lateTimer.evaluate(node => {
      const [minutes, seconds] = node.textContent.split(':').map(Number);
      const { remaining, receivedAt } = window.quizObservation;
      return { displayed: 60 * minutes + seconds, expected: Math.ceil((remaining - (performance.now() - receivedAt)) / 1000) };
    });
    expect(observation.expected).toBeGreaterThan(3);
    expect(observation.displayed).toBeGreaterThanOrEqual(observation.expected - 1);
    await lateRead.close();

    const expired = readerQuiz.getByRole('status').filter({ hasText: 'Temps écoulé. Les réponses sont arrêtées.' });
    await expect(expired).toBeVisible({ timeout: 16_000 });
    await expect(expired).toHaveCount(1);
    await expect(radio).toBeFocused();
    await expect(radio).toBeDisabled();
    await expect(button(readerQuiz, 'Envoyer ma réponse')).toBeDisabled();
    await expect(button(readerQuiz, 'Participer au classement')).toHaveCount(0);
    await expect(waitingEnrollment).toBeDisabled();
    await expect(waitingEnrollment).toBeFocused();
    await expect(readerQuiz.getByText(/Bonne réponse ·/u)).toHaveCount(0);
    const { user } = await (await reader.request.get('/api/auth/me')).json();
    const stillOpen = await reader.request.get(`/api/boards/${board.id}/activities`, { headers: { 'X-MonApp-Account': user.id } });
    expect((await stillOpen.json()).activity).toMatchObject({ active: true, results: null, myResponse: { value: 1 } });
    const workshop = await mobile.newPage();
    await workshop.goto(`/?atelier=${board.id}`);
    await expect(workshop.getByRole('timer', { name: 'Temps restant pour répondre' })).toHaveText('0:00');
    await expect(workshop.getByRole('radio', { name: 'Premier choix', exact: true })).toBeChecked();
    await expect(button(workshop, 'Envoyer ma réponse')).toBeDisabled();
    await workshop.close();
    await waiting.reload();
    const resumePresentation = button(waiting, 'Rejoindre la présentation');
    const waitingTimer = panel(waiting).getByRole('timer', { name: 'Temps restant pour répondre' });
    await expect(resumePresentation.or(waitingTimer).filter({ visible: true })).toBeVisible();
    if (await resumePresentation.isVisible()) await resumePresentation.click();
    await expect(waitingTimer).toHaveText('0:00');
    await expect(waitingEnrollment).toHaveCount(0);
    await button(hostQuiz, 'Clore l’activité').press('Enter');
    await expect(readerQuiz.getByText(/Bonne réponse ·/u)).toBeVisible();
  } finally { await Promise.all([mobile.close(), other.close()]); }
});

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

test('a timed speed round announces its scoring in both panels and publishes a mixed leaderboard', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const memberContext = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const reader = await memberContext.newPage();
    const { board, second, final } = await prepareFirstRound(page, [{ page: reader, name: 'Membre du quiz vitesse' }], false);
    const labels = { fixed: /^Barème fixe · 1\s000 points par bonne réponse\.$/u, bonus: /500 à 1\s000 points/u };
    await openRound(page, 'Manche à bonus', async scope => {
      const duration = scope.getByRole('combobox', { name: 'Temps de réponse' });
      const bonus = scope.getByRole('radio', { name: 'Bonus de vitesse', exact: true });
      const fixed = scope.getByRole('radio', { name: 'Barème fixe', exact: true });
      await expect(bonus).toHaveCount(0);
      await duration.selectOption('timed');
      await expect(fixed).toBeChecked();
      await bonus.press('Space');
      await expect(bonus).toBeChecked();
      await duration.selectOption('unlimited');
      await expect(bonus).toHaveCount(0);
      await duration.selectOption('timed');
      await expect(fixed).toBeChecked();
      await bonus.press('Space');
      await scope.getByRole('spinbutton', { name: 'Durée en secondes' }).fill('120');
    });
    await expect(panel(reader).getByText(labels.bonus)).toBeVisible();
    await button(panel(reader), 'Participer au classement').press('Enter');
    await expect(panel(reader).getByText('Vous participez au classement sous un pseudonyme.', { exact: true })).toBeVisible();

    const workshop = await memberContext.newPage();
    await workshop.goto(`/?atelier=${board.id}`);
    const activityPanel = workshop.getByRole('region', { name: 'Activités', exact: true });
    await expect(activityPanel.getByText(labels.bonus)).toBeVisible();
    await answerIn(activityPanel);
    await workshop.close();

    await button(panel(page), 'Clore l’activité').press('Enter');
    await current(page).selectOption(second.id);
    await expect(current(reader)).toHaveValue(second.id);
    await openRound(page, 'Manche au barème fixe');
    await expect(panel(reader).getByText(labels.fixed)).toBeVisible();
    await answer(reader);
    await button(panel(page), 'Clore l’activité').press('Enter');
    await current(page).selectOption(final.id);
    await expect(panel(reader).getByText('Le classement sera visible après sa publication.', { exact: true })).toBeVisible();
    const [published] = await Promise.all([
      page.waitForResponse(response => response.request().method() === 'POST'
        && response.url().includes('/presentation-quiz?') && response.request().postDataJSON()?.action === 'publish'),
      button(panel(page), 'Publier le classement').press('Enter'),
    ]);
    expect(published.status()).toBe(200);
    const { user } = await (await reader.request.get('/api/auth/me')).json();
    const result = await reader.request.get(published.url(), { headers: { 'X-MonApp-Account': user.id } });
    expect(result.status()).toBe(200);
    const { entries, mine } = (await result.json()).frame.results;
    expect(entries).toEqual([mine]);
    expect(Object.keys(mine).sort()).toEqual(['points', 'pseudonym', 'rank']);
    expect(mine).toMatchObject({ rank: 1, pseudonym: expect.stringMatching(/^Joueur [a-f0-9]{16}$/u) });
    expect(mine.points).toBeGreaterThanOrEqual(1500);
    expect(mine.points).toBeLessThan(2000);
    const score = panel(reader).getByRole('region', { name: 'Résultats affichés', exact: true })
      .locator('p').filter({ hasText: /^Votre résultat/u });
    const format = new Intl.NumberFormat('fr-FR');
    await expect(score).toContainText(`${format.format(mine.points)} points`);
    await reader.reload();
    const rejoin = button(reader, 'Rejoindre la présentation');
    await expect(rejoin.or(score).filter({ visible: true })).toBeVisible();
    if (await rejoin.isVisible()) await rejoin.click();
    await expect(score).toContainText(`${format.format(mine.points)} points`);
  } finally { await memberContext.close(); }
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
