import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { expect, test as base } from '@playwright/test';
import { createCanevifServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';

const ranking = page => page.getByRole('region', { name: 'Classement du quiz' });
const button = (container, name) => container.getByRole('button', { name, exact: true });
const entry = { rank: 1, pseudonym: 'Cèdre 123', points: 2000 };
const mine = { rank: 2, pseudonym: 'Nuage 456', points: 1000 };
const nextCursor = 'position-opaque.2';
const publication = { state: 'published', expiresInMs: 300_000, entries: [entry], mine, nextCursor };
const sessionHeader = 'x-canevif-activity-session';

// A loopback service supplies controlled responses to the real UI. Authorization and TLS are tested separately.
const test = base.extend({ audience: async ({ page }, use) => {
  const state = {
    scope: randomUUID(), active: true, enabled: true, ranking: { state: 'consent-available', expiresInMs: 300_000 },
    rankedReads: [], consent: [], ordinaryReads: 0, ordinary304: 0, vote: null, routeRanking: null, audienceLifetime: 300_000,
  };
  const id = randomUUID();
  const activity = {
    id, kind: 'quiz', prompt: 'Quelle direction ?',
    settings: { options: ['Nord', 'Sud'] }, results: null,
  };
  const round = () => ({
    activity: { ...activity, active: state.active, myResponse: state.vote },
    expiresInMs: state.audienceLifetime, ...(state.enabled ? { quizRankingEnabled: true } : {}),
  });
  const index = await readFile(new URL('../../dist/index.html', import.meta.url));
  const database = await temporaryDatabase();
  const app = createCanevifServer({ dbPath: database.path });
  const errors = [];
  let origin;

  async function body(request) {
    let json = '';
    for await (const chunk of request) {
      json += chunk;
      if (json.length > 1024) throw new Error('Unexpected fixture request size');
    }
    return JSON.parse(json);
  }

  function send(response, data, status = 200) {
    if (response.destroyed) return;
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(data === undefined ? undefined : JSON.stringify(data));
  }

  async function serve(request, response) {
    const url = new URL(request.url, origin);
    if (url.pathname === '/participer') {
      response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
      return response.end(index);
    }
    if (url.pathname === '/api/audience/join') return send(response, { ...round(), scope: state.scope });
    if (url.pathname === '/api/audience/round') {
      expect(request.headers[sessionHeader]).toBe(state.scope);
      if (request.method === 'POST') {
        const { action, value } = await body(request);
        expect(action).toBe('answer');
        state.vote = { version: 1, value };
      } else {
        state.ordinaryReads++;
        if (!state.active && request.headers['if-none-match'] === `"${state.scope}.${id}"`) {
          state.ordinary304++;
          return send(response, undefined, 304);
        }
      }
      return send(response, round());
    }
    if (url.pathname === '/api/audience/quiz-ranking') {
      const requestScope = request.headers[sessionHeader];
      expect(requestScope).toBe(state.scope);
      expect(request.headers['if-none-match']).toBeUndefined();
      const cursor = url.searchParams.get('cursor');
      if (request.method === 'POST') {
        state.consent.push(await body(request));
        state.ranking = { state: 'joined', expiresInMs: 300_000 };
      } else {
        state.rankedReads.push(cursor);
      }
      const result = state.routeRanking ? await state.routeRanking({ cursor, scope: requestScope }) : { json: state.ranking };
      return send(response, result.json, result.status);
    }
    app.server.emit('request', request, response);
  }

  const server = createServer((request, response) => void serve(request, response).catch(error => {
    errors.push(error);
    send(response, undefined, 500);
  }));
  server.listen(0, '127.0.0.1');
  async function join() {
    await page.goto(`${origin}/participer#code=ABCDE23456`);
    await button(page, 'Rejoindre l’activité').click();
    await expect(page.getByRole('region', { name: 'Activités' })
      .getByText(state.active ? 'En cours' : 'Clôturée', { exact: true })).toBeVisible();
  }
  try {
    await once(server, 'listening');
    origin = `http://127.0.0.1:${server.address().port}`;
    await page.clock.install();
    await use({ state, join });
    expect(errors).toEqual([]);
  } finally {
    const closed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    server.closeAllConnections();
    await closed;
    await app.close();
    await database.close();
  }
} });
test.use({ viewport: { width: 360, height: 760 }, trace: 'off', screenshot: 'off' });

test('a guest consents, reaches independently published results and pages by keyboard', async ({ page, audience }) => {
  const { state, join } = audience;
  await join();
  const consent = button(ranking(page), 'Participer au classement');
  await expect(consent).toBeVisible();
  expect(state.consent).toEqual([]);
  const { ordinaryReads } = state;
  const rankedReads = state.rankedReads.length;
  await page.clock.fastForward(9500);
  await expect.poll(() => state.ordinaryReads).toBeGreaterThan(ordinaryReads);
  expect(state.rankedReads).toHaveLength(rankedReads);
  await consent.focus();
  await consent.press('Enter');
  await expect(ranking(page).getByRole('status')).toContainText('Inscription confirmée');
  expect(state.consent).toEqual([{ consent: true }]);
  await expect(page.getByRole('radio', { name: 'Sud', exact: true })).toBeVisible();
  state.active = false;
  await page.clock.fastForward(9500);
  await expect(page.getByText('Clôturée', { exact: true })).toBeVisible();
  await expect(ranking(page).getByRole('status')).toContainText('Inscription confirmée');

  state.ranking = publication;
  await page.clock.fastForward(9500);
  await expect(ranking(page).getByRole('table')).toBeVisible();
  expect(state.ordinary304).toBeGreaterThan(0);
  await expect(ranking(page).getByText(/Nuage 456, rang 2/u)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  state.routeRanking = ({ cursor }) => ({ json: cursor ? { ...publication, entries: [mine], nextCursor: null } : publication });
  const next = button(ranking(page), 'Page suivante');
  await next.focus();
  await next.press('Enter');
  await expect(ranking(page).getByRole('table', { name: 'Résultats publiés · page 2' })).toBeVisible();
  await expect(ranking(page).getByRole('heading', { name: 'Classement du quiz' })).toBeFocused();
  expect(state.rankedReads).toContain(nextCursor);
  await expect(ranking(page).getByRole('rowheader', { name: entry.pseudonym })).toHaveCount(0);
  await page.reload();
  await expect(ranking(page).getByRole('table', { name: 'Résultats publiés · page 1' })).toBeVisible();
  expect(state.consent).toHaveLength(1);
  state.routeRanking = () => ({ json: { ...publication, mine: null } });
  await page.clock.fastForward(9500);
  await expect(ranking(page).getByText(/Vous n’avez pas de rang/u)).toBeVisible();
});

test('guests can vote with feature disabled or decline the ranking', async ({ page, audience }) => {
  const { state, join } = audience;
  state.enabled = false;
  await join();
  await page.clock.fastForward(8500);
  await expect(ranking(page)).toHaveCount(0);
  expect(state.rankedReads).toEqual([]);
  state.enabled = true;
  await page.reload();
  await expect(button(ranking(page), 'Participer au classement')).toBeVisible();

  state.ranking = { state: 'consent-locked', expiresInMs: 300_000 };
  await page.getByRole('radio', { name: 'Nord', exact: true }).check();
  await button(page, 'Envoyer ma réponse').click();
  await expect(page.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
  await expect(ranking(page).getByText('Les inscriptions au classement sont closes.')).toBeVisible();
  expect(state.consent).toEqual([]);
  expect(state.vote.version).toBe(1);
});

test('expiration clears the publication and a pending page cannot restore it', async ({ page, audience }) => {
  const { state, join } = audience;
  state.ranking = { ...publication, expiresInMs: 3800 };
  await join();
  await expect(ranking(page).getByRole('table')).toBeVisible();
  const nextStarted = Promise.withResolvers();
  const release = Promise.withResolvers();
  state.routeRanking = async ({ cursor }) => {
    if (!cursor) return { json: state.ranking };
    nextStarted.resolve();
    await release.promise;
    return { json: { ...publication, entries: [mine], nextCursor: null } };
  };
  try {
    await button(ranking(page), 'Page suivante').click();
    await nextStarted.promise;
    await page.clock.fastForward(4500);
    await expect(ranking(page)).toHaveCount(0);
  } finally { release.resolve(); }
  await expect(page.getByText('Quelle direction ?', { exact: true })).toBeVisible();
  await expect(ranking(page)).toHaveCount(0);
});

test('the dedicated route clears an already visible publication on refusal', async ({ page, audience }) => {
  const { state, join } = audience;
  state.active = false;
  state.ranking = publication;
  await join();
  await expect(ranking(page).getByRole('table')).toBeVisible();
  state.routeRanking = () => ({ status: 401, json: { error: 'activity_audience_session_missing' } });
  await page.clock.fastForward(9500);
  await expect(ranking(page)).toHaveCount(0);
  expect(state.ordinary304).toBeGreaterThan(0);
});

test('changing the audience scope removes the current page and ignores its delayed successor', async ({ page, audience }) => {
  const { state, join } = audience;
  state.ranking = publication;
  await join();
  await expect(ranking(page).getByRole('table')).toBeVisible();
  const oldScope = state.scope;
  const nextStarted = Promise.withResolvers();
  const release = Promise.withResolvers();
  state.routeRanking = async ({ cursor, scope }) => {
    if (scope !== oldScope) return { json: { state: 'unavailable', expiresInMs: 300_000 } };
    if (!cursor) return { json: publication };
    nextStarted.resolve();
    await release.promise;
    return { json: { ...publication, entries: [mine], nextCursor: null } };
  };
  try {
    await button(ranking(page), 'Page suivante').click();
    await nextStarted.promise;
    await button(page, 'Saisir un autre code').click();
    await expect(ranking(page)).toHaveCount(0);
    state.scope = randomUUID();
    await page.getByRole('textbox', { name: 'Code de participation' }).fill('ABCDE23457');
    await button(page, 'Rejoindre l’activité').click();
    await expect(page.getByText('Quelle direction ?', { exact: true })).toBeVisible();
  } finally { release.resolve(); }
  await expect(ranking(page)).toHaveCount(0);
});

test('a late pagination result respects focus the guest moved elsewhere', async ({ page, audience }) => {
  const { state, join } = audience;
  state.ranking = publication;
  await join();
  await expect(ranking(page).getByRole('table')).toBeVisible();
  const nextStarted = Promise.withResolvers();
  const release = Promise.withResolvers();
  state.routeRanking = async ({ cursor }) => {
    if (!cursor) return { json: publication };
    nextStarted.resolve();
    await release.promise;
    return { json: { ...publication, entries: [mine], nextCursor: null } };
  };
  const next = button(ranking(page), 'Page suivante');
  const vote = page.getByRole('radio', { name: 'Nord', exact: true });
  try {
    await next.focus();
    await next.press('Enter');
    await nextStarted.promise;
    await vote.focus();
  } finally { release.resolve(); }
  await expect(ranking(page).getByRole('table', { name: 'Résultats publiés · page 2' })).toBeVisible();
  await expect(vote).toBeFocused();
});
