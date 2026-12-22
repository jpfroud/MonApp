import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, request, test } from '@playwright/test';
import { createMonAppServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { openFacilitation, registerByApi, showBoardOptionsGroup } from './support.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const button = (view, name) => view.getByRole('button', { name, exact: true });
const quizPanel = page => page.getByRole('region', { name: 'Quiz de la présentation', exact: true });
const resultsPanel = page => page.getByRole('region', { name: 'Classement du quiz', exact: true });
const present = page => page.getByRole('combobox', { name: 'Cadre présenté', exact: true });

test.use({ trace: 'off', screenshot: 'off', video: 'off', actionTimeout: 15_000 });

function application(origin, dbPath) {
  const settings = { MONAPP_PUBLIC_ORIGIN: origin, MONAPP_ACTIVITY_AUDIENCE: '1', MONAPP_AUDIENCE_QUIZ_RANKING: '1' };
  const previous = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  Object.assign(process.env, settings);
  try { return createMonAppServer({ dbPath, secureCookies: true, authRateLimit: false }); }
  finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function openRound(page, prompt, withBonus = false) {
  const panel = quizPanel(page);
  await button(panel, 'Ouvrir le quiz de ce cadre').press('Enter');
  await panel.getByRole('textbox', { name: 'Question de l’activité', exact: true }).fill(prompt);
  await panel.getByRole('textbox', { name: 'Option 1', exact: true }).fill('Bonne réponse proposée');
  await panel.getByRole('textbox', { name: 'Option 2', exact: true }).fill('Autre réponse proposée');
  await panel.getByRole('combobox', { name: 'Réponse correcte', exact: true }).selectOption('1');
  if (withBonus) {
    await panel.getByRole('combobox', { name: 'Temps de réponse' }).selectOption('timed');
    await panel.getByRole('spinbutton', { name: 'Durée en secondes' }).fill('120');
    await panel.getByRole('radio', { name: 'Bonus de vitesse', exact: true }).check();
  }
  await button(panel, 'Démarrer l’activité').press('Enter');
}

async function answer(page, prompt) {
  await page.bringToFront();
  const activity = page.getByRole('region', { name: 'Activités', exact: true });
  await expect(activity.getByRole('heading', { name: prompt, exact: true })).toBeVisible();
  const choice = activity.getByRole('radio', { name: 'Bonne réponse proposée', exact: true });
  await choice.press('Space');
  await expect(choice).toBeChecked();
  const submit = button(activity, 'Envoyer ma réponse');
  await expect(submit).toBeEnabled();
  const [submitted] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/audience/round'),
    submit.press('Enter'),
  ]);
  expect(submitted.status()).toBe(200);
  const { activity: confirmed } = await submitted.json();
  expect(confirmed).toMatchObject({ id: submitted.request().postDataJSON().id, prompt, myResponse: { value: 1, version: 1 } });
  await expect(activity.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
}

async function seedRankedBallot(origin, code) {
  const guest = await request.newContext({ baseURL: origin, ignoreHTTPSErrors: true, extraHTTPHeaders: { Origin: origin } });
  try {
    const joined = await guest.post('/api/audience/join', { data: { code } });
    expect(joined.status()).toBe(200);
    const { scope, activity } = await joined.json();
    const headers = { 'X-MonApp-Activity-Session': scope };
    const enrolled = await guest.post('/api/audience/quiz-ranking', { headers, data: { consent: true } });
    expect(enrolled.status()).toBe(200);
    const answered = await guest.post('/api/audience/round', {
      headers, data: { action: 'answer', id: activity.id, value: 1, expectedResponseVersion: 0 },
    });
    expect(answered.status()).toBe(200);
  } finally { await guest.dispose(); }
}

const paths = [
  { title: 'a guest joins, answers two fixed rounds and pages the published ranking until revocation', withBonus: false },
  { title: 'a fixed round and a speed round produce one separate guest ranking', withBonus: true },
];

for (const { title, withBonus } of paths) test(title, async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  test.setTimeout(110_000);
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  let app;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = application(origin, database.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    async function page(mobile = false) {
      const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, serviceWorkers: 'block',
        ...(mobile && { viewport: { width: 360, height: 760 }, hasTouch: true }) });
      contexts.push(context);
      return context.newPage();
    }
    const [host, guest, ordinary] = await Promise.all([page(), page(true), page(true)]);
    await registerByApi(host, 'Équipe de recette');
    const [first, second, final] = ['Quiz 1', 'Quiz 2', 'Résultats'].map((text, index) => ({
      id: randomUUID(), text, type: 'frame', x: index * 480, y: 0, w: 420, h: 270,
    }));
    const creation = await host.request.post('/api/boards/import', { data: { name: 'Recette du classement invité', objects: [first, second, final] } });
    expect(creation.status()).toBe(201);
    const { board } = await creation.json();
    await host.goto(`/?board=${board.id}`);
    await expect(host.locator('#connection-status')).toContainText('En direct');
    await button(host, 'Options du tableau').click();
    await showBoardOptionsGroup(host, 'Vues et présentation');
    await button(host, 'Lancer une présentation commune').click();
    await expect(present(host)).toHaveValue(first.id);
    await button(host, 'Quiz de la présentation').press('Enter');
    const quiz = quizPanel(host);
    await button(quiz, 'Nouveau classement de quiz').press('Enter');
    for (const frame of [first, second]) {
      await quiz.getByRole('combobox', { name: 'Cadre à ajouter', exact: true }).selectOption(frame.id);
      await button(quiz, 'Ajouter le cadre de quiz').press('Enter');
    }
    await quiz.getByRole('combobox', { name: 'Cadre des résultats', exact: true }).selectOption(final.id);
    await button(quiz, 'Préparer le classement').press('Enter');
    await openRound(host, 'Première manche');

    await quiz.getByText('Participation sans compte', { exact: true }).click();
    const invitationPath = `/api/boards/${board.id}/activities/audience`;
    const [issued] = await Promise.all([
      host.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === invitationPath),
      button(quiz, 'Créer une invitation').click(),
    ]);
    expect(issued.status()).toBe(201);
    const { code } = await issued.json();
    for (const actor of [guest, ordinary]) {
      await actor.bringToFront();
      await actor.goto(`/participer#code=${encodeURIComponent(code)}`);
      const field = actor.getByRole('textbox', { name: 'Code de participation', exact: true });
      await expect.poll(async () => (await field.inputValue()) === code && new URL(actor.url()).hash === '').toBe(true);
      const [joined] = await Promise.all([
        actor.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/audience/join', { timeout: 10_000 }),
        button(actor, 'Rejoindre l’activité').click(),
      ]);
      expect(joined.status()).toBe(200);
      await expect(actor.getByText('Première manche', { exact: true })).toBeVisible();
      await expect(resultsPanel(actor)).toHaveCount(0);
    }
    await button(quiz, 'Lier l’invitation en cours').press('Enter');
    await expect(quiz.getByText('Fermez toutes les manches avant de publier le classement des invités.', { exact: true })).toBeVisible();
    await button(resultsPanel(guest), 'Participer au classement').press('Enter');
    await expect(resultsPanel(guest).getByText('Inscription confirmée.', { exact: false })).toBeVisible();
    await answer(guest, 'Première manche');
    await answer(ordinary, 'Première manche');
    const additionalBallots = withBonus ? 0 : 25;
    for (let seat = 0; seat < additionalBallots; seat++) await seedRankedBallot(origin, code);
    await button(quiz, 'Clore l’activité').press('Enter');
    await expect(button(quiz, 'Clore l’activité')).toHaveCount(0);

    await present(host).selectOption(second.id);
    await openRound(host, 'Deuxième manche', withBonus);
    await quiz.getByText('Participation sans compte', { exact: true }).click();
    await button(quiz, 'Partager l’activité suivante').click();
    await button(quiz, 'Confirmer le passage').click();
    await expect(guest.getByText('Deuxième manche', { exact: true })).toBeVisible();
    if (withBonus) await expect(guest.getByText(/^Bonus de vitesse · .*500 à 1\s*000 points/u)).toBeVisible();
    await guest.reload();
    await expect(resultsPanel(guest).getByText('Inscription confirmée.', { exact: false })).toBeVisible();
    await answer(guest, 'Deuxième manche');
    await answer(ordinary, 'Deuxième manche');
    await button(quiz, 'Clore l’activité').press('Enter');
    await expect(button(quiz, 'Clore l’activité')).toHaveCount(0);

    await present(host).selectOption(final.id);
    await button(quiz, 'Publier le classement').press('Enter');
    await expect(button(quiz, 'Publier le classement')).toHaveCount(0);
    await expect(resultsPanel(guest).getByRole('table')).toHaveCount(0);
    await button(quiz, 'Publier le classement des invités').press('Enter');
    const scores = resultsPanel(guest).getByRole('table', { name: 'Résultats publiés · page 1' });
    await expect(scores).toBeVisible();
    await expect(scores.getByRole('row')).toHaveCount(withBonus ? 2 : 26);
    const pointText = await scores.getByRole('row').nth(1).getByRole('cell').last().textContent();
    const points = Number(pointText?.replace(/\s/gu, ''));
    expect(points).toBeLessThanOrEqual(2000);
    expect(points).toBeGreaterThanOrEqual(withBonus ? 1500 : 2000);
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(resultsPanel(ordinary).getByRole('table')).toHaveCount(0);
    if (!withBonus) {
      await guest.bringToFront();
      await button(resultsPanel(guest), 'Page suivante').press('Enter');
      const nextPage = resultsPanel(guest).getByRole('table', { name: 'Résultats publiés · page 2' });
      await expect(nextPage.getByRole('row')).toHaveCount(2);
      await expect(nextPage.getByRole('row').nth(1)).toContainText(/1\s*000/u);
      await expect(resultsPanel(guest).getByRole('heading', { name: 'Classement du quiz' })).toBeFocused();
    }

    await button(host, 'Arrêter la présentation commune').click();
    await guest.reload();
    await expect(scores).toBeVisible();
    await openFacilitation(host, 'Activités');
    const activities = host.getByRole('region', { name: 'Activités', exact: true });
    await activities.getByText('Participation sans compte', { exact: true }).click();
    await button(activities, 'Retirer l’invitation').click();
    await button(activities, 'Confirmer le retrait').click();
    await expect(scores).toHaveCount(0);
  } finally {
    try { await Promise.allSettled(contexts.map(context => context.close())); }
    finally {
      tls.closeAllConnections();
      try { await Promise.all([app?.close(), new Promise(resolve => tls.close(resolve))]); }
      finally { await database.close(); }
    }
  }
});
