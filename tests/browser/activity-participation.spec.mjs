import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openFacilitation, register, registerByApi } from './support.mjs';

const activityPanel = page => page.getByRole('region', { name: 'Activités', exact: true });
const exactButton = (container, name) => container.getByRole('button', { name, exact: true });

test('a mobile reader answers from the member link, sees closed results and loses the view when revoked', async ({ page, browser, baseURL }) => {
  const mobile = await browser.newContext({ baseURL, viewport: { width: 360, height: 760 }, hasTouch: true });
  const outsider = await browser.newContext({ baseURL });
  try {
    await registerByApi(page, 'Lou Animation');
    const boardId = await createBoardByApi(page, 'Décisions en atelier');
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        async writeText(text) { window.copiedParticipationLink = text; },
      } });
    });
    await page.goto(`/?board=${boardId}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await openFacilitation(page, 'Activités');
    const owner = activityPanel(page);
    await exactButton(owner, 'Copier le lien de participation').click();
    await expect(owner.getByText('Lien de participation copié.', { exact: true })).toBeVisible();
    const link = await page.evaluate(() => window.copiedParticipationLink);
    expect(link).toBe(new URL(`/?atelier=${boardId}`, baseURL).href);

    const reader = await mobile.newPage();
    const email = await register(reader, 'Sam Téléphone', link, '.activity-participant');
    const account = await (await reader.request.get('/api/auth/me')).json();
    await grantByApi(page, boardId, email, 'viewer');
    const apiRequests = [];
    const sockets = [];
    reader.on('request', request => {
      const pathname = new URL(request.url()).pathname;
      if (pathname.startsWith('/api/')) apiRequests.push({ pathname, pin: request.headers()['x-monapp-account'] });
    });
    reader.on('websocket', socket => sockets.push(socket.url()));
    await reader.reload();
    await expect(reader.getByRole('heading', { name: 'Participer à l’atelier', exact: true })).toBeVisible();
    const participant = activityPanel(reader);
    await expect(participant.getByText('Aucune activité ouverte.', { exact: true })).toBeVisible();
    await expect(reader.locator('canvas')).toHaveCount(0);
    expect(await reader.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    const outsiderPage = await outsider.newPage();
    await registerByApi(outsiderPage, 'Alex Hors atelier');
    await outsiderPage.goto(link);
    await expect(outsiderPage.getByText('Cet atelier n’est plus accessible avec ce compte.', { exact: true })).toBeVisible();

    await exactButton(owner, 'Créer une activité').click();
    await owner.getByRole('combobox', { name: 'Type d’activité', exact: true }).selectOption('quiz');
    const question = 'Quel document est validé ?';
    await owner.getByRole('textbox', { name: 'Question de l’activité', exact: true }).fill(question);
    await owner.getByRole('textbox', { name: 'Option 1', exact: true }).fill('Le compte rendu');
    await owner.getByRole('textbox', { name: 'Option 2', exact: true }).fill('La proposition initiale');
    await owner.getByRole('combobox', { name: 'Réponse correcte', exact: true }).selectOption('1');
    await exactButton(owner, 'Démarrer l’activité').click();

    await expect(participant.getByText(question, { exact: true })).toBeVisible();
    await expect(exactButton(participant, 'Créer une activité')).toHaveCount(0);
    await expect(exactButton(participant, 'Clore l’activité')).toHaveCount(0);
    const results = participant.getByRole('region', { name: 'Résultats de l’activité', exact: true });
    await expect(results).toHaveCount(0);
    await participant.getByRole('radio', { name: 'La proposition initiale' }).check();
    await exactButton(participant, 'Envoyer ma réponse').click();
    await expect(participant.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
    await participant.getByRole('radio', { name: 'Le compte rendu' }).check();
    await exactButton(participant, 'Envoyer ma réponse').click();
    await expect(participant.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
    const path = `/api/boards/${boardId}/activities`;
    const response = await reader.request.get(path, { headers: { 'X-MonApp-Account': account.user.id } });
    expect(response.status()).toBe(200);
    expect((await response.json()).activity).toMatchObject({ active: true, results: null, myResponse: { version: 2 } });

    await exactButton(owner, 'Clore l’activité').click();
    await expect(results).toBeVisible();
    await expect(results.getByText(/Bonne réponse/u)).toContainText('Le compte rendu');
    await expect(results.getByText('Sam Téléphone')).toHaveCount(0);
    const revoked = await page.request.delete(`/api/boards/${boardId}/share?email=${encodeURIComponent(email)}`);
    expect(revoked.status()).toBe(200);
    await reader.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(reader.getByText('Cet atelier n’est plus accessible avec ce compte.', { exact: true })).toBeVisible();
    await expect(participant.getByText(question, { exact: true })).toHaveCount(0);
    await expect(results).toHaveCount(0);
    const boardRequests = apiRequests.filter(request => request.pathname.startsWith('/api/boards'));
    expect(boardRequests.length).toBeGreaterThan(1);
    expect(boardRequests.every(request => request.pathname === path && request.pin === account.user.id)).toBe(true);
    expect(apiRequests.some(request => request.pathname.includes('draft-key'))).toBe(false);
    expect(sockets).toEqual([]);

    await reader.getByRole('link', { name: 'Mes tableaux', exact: true }).click();
    await expect(reader.getByRole('heading', { name: 'Mes tableaux', exact: true })).toBeVisible();
    expect(new URL(reader.url()).search).toBe('');
  } finally {
    await Promise.all([mobile.close(), outsider.close()]);
  }
});

test('ambiguous participation links do not load a board or its activities', async ({ page }) => {
  await registerByApi(page, 'Léa Recette');
  const id = randomUUID();
  const boardRequests = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (/^\/api\/boards\//u.test(path)) boardRequests.push(path);
  });
  for (const url of [`/?atelier=${id}&atelier=${id}`, `/?atelier=${id}&board=${id}`, '/?atelier=tableau-invalide']) {
    await page.goto(url);
    await expect(page.getByText('Ce lien de participation est invalide.', { exact: true })).toBeVisible();
    await expect(page.locator('canvas')).toHaveCount(0);
  }
  expect(boardRequests).toEqual([]);
});
