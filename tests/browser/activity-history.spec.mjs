import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { parseTableText } from '../../server/table-text.mjs';
import { createBoardByApi, grantByApi, openFacilitation, registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const activities = page => page.getByRole('region', { name: 'Activités', exact: true });
const history = panel => panel.getByRole('region', { name: 'Activités clôturées', exact: true });
const detail = panel => panel.getByRole('region', { name: 'Détail de l’activité', exact: true });
const results = panel => panel.getByRole('region', { name: 'Résultats de l’activité', exact: true });
const publication = panel => panel.getByRole('group', { name: 'Publication des résultats', exact: true });
const gridLabel = 'Ajouter les résultats en grilles';

async function snapshot(page, path) {
  const response = await page.request.get(path);
  expect(response.status()).toBe(200);
  return response.json();
}

async function command(page, path, accountId, data) {
  const response = await page.request.post(path, { headers: { 'X-Canevif-Account': accountId }, data });
  expect(response.status()).toBe(200);
  return (await response.json()).activity;
}

function observeHistoryReads(page, prefix) {
  const observed = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname.startsWith(`${prefix}/`)) {
      observed.push({ path: url.pathname, query: url.search, account: request.headers()['x-canevif-account'] });
    }
  });
  return observed;
}

async function showList(panel, newer, older, active) {
  const open = button(panel, 'Historique des activités');
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await open.press('Enter');
  await expect(open).toHaveAttribute('aria-expanded', 'true');
  const list = history(panel);
  const entries = list.getByRole('list').getByRole('button');
  await expect(entries).toHaveCount(2);
  await expect(entries.nth(0)).toHaveAccessibleName(newer);
  await expect(entries.nth(1)).toHaveAccessibleName(older);
  await expect(button(list, active)).toHaveCount(0);
  await expect(button(list, 'Activités plus anciennes')).toHaveCount(0);
  return list;
}

async function requestGrid(panel) {
  const publish = publication(panel);
  await button(publish, gridLabel).click();
  const confirmation = publish.getByRole('group', {
    name: 'Toutes les personnes qui ont accès au tableau pourront voir ces résultats agrégés.', exact: true,
  });
  await expect(button(confirmation, 'Annuler')).toBeFocused();
  return confirmation;
}

test('closed activity history keeps an older publication recoverable and revokes mobile read access', async ({ page, browser, baseURL }) => {
  const mobile = await browser.newContext({ baseURL, viewport: { width: 360, height: 760 }, hasTouch: true, serviceWorkers: 'block' });
  try {
    const reader = await mobile.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Hugo Animation'), registerByApi(reader, 'Inès Téléphone')]);
    const boardId = await createBoardByApi(page, 'Suivi des ateliers');
    await grantByApi(page, boardId, readerEmail, 'viewer');
    const boardPath = `/api/boards/${boardId}`;
    const activityPath = `${boardPath}/activities`;
    const before = await snapshot(page, boardPath);
    const ownerId = before.board.ownerId;
    const readerId = (await (await reader.request.get('/api/auth/me')).json()).user.id;
    const old = { id: randomUUID(), prompt: 'Les objectifs étaient-ils clairs ?' };
    const newer = { id: randomUUID(), prompt: 'Quelle décision a été validée ?' };
    const active = { id: randomUUID(), prompt: 'Quelle suite proposer ?' };

    await command(page, activityPath, ownerId, { action: 'start', ...old, kind: 'scale',
      settings: { minLabel: 'Peu clairs', maxLabel: 'Très clairs', steps: 5 } });
    await command(reader, activityPath, readerId, { action: 'answer', id: old.id, expectedResponseVersion: 0, value: 4 });
    await command(page, activityPath, ownerId, { action: 'close', id: old.id });
    await command(page, activityPath, ownerId, { action: 'start', ...newer, kind: 'quiz',
      settings: { options: ['Poursuivre les essais', 'Livrer aujourd’hui'], correctOption: 1 } });
    await command(page, activityPath, ownerId, { action: 'close', id: newer.id });
    await command(page, activityPath, ownerId, { action: 'start', ...active, kind: 'text', settings: {} });

    const oldPath = `${activityPath}/${old.id}`;
    const attempts = [];
    let firstReceipt;
    let commitStatus;
    await page.route(url => url.pathname === oldPath, async route => {
      const request = route.request();
      if (request.method() !== 'POST') return route.fallback();
      attempts.push({ payload: request.postDataJSON(), account: request.headers()['x-canevif-account'] });
      if (attempts.length > 1) return route.continue();
      const committed = await route.fetch();
      commitStatus = committed.status();
      firstReceipt = await committed.json();
      await route.abort('failed');
    });

    const ownerReads = observeHistoryReads(page, activityPath);
    const readerReads = observeHistoryReads(reader, activityPath);
    await Promise.all([page.goto(`/?board=${boardId}`), reader.goto(`/?atelier=${boardId}`)]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await openFacilitation(page, 'Activités');
    await expect(reader.getByRole('heading', { name: 'Participer à l’atelier', exact: true })).toBeVisible();
    const ownerPanel = activities(page);
    const readerPanel = activities(reader);
    for (const panel of [ownerPanel, readerPanel]) await expect(panel.getByText(active.prompt, { exact: true })).toBeVisible();
    expect(ownerReads).toEqual([]);
    expect(readerReads).toEqual([]);

    const ownerList = await showList(ownerPanel, newer.prompt, old.prompt, active.prompt);
    const readerList = await showList(readerPanel, newer.prompt, old.prompt, active.prompt);
    expect(ownerReads[0]).toEqual({ path: `${activityPath}/history`, query: '?limit=20', account: ownerId });
    expect(readerReads[0]).toEqual({ path: `${activityPath}/history`, query: '?limit=20', account: readerId });
    await expect(button(ownerList, old.prompt)).toHaveAccessibleDescription(/Échelle.*1 réponse/u);
    await button(ownerList, old.prompt).press('Enter');
    await button(readerList, old.prompt).click();

    const ownerDetail = detail(ownerPanel);
    const readerDetail = detail(readerPanel);
    for (const view of [ownerDetail, readerDetail]) {
      await expect(results(view).getByText(old.prompt, { exact: true })).toBeVisible();
      await expect(results(view).getByText('Moyenne · 4 / 5', { exact: true })).toBeVisible();
    }
    await expect(publication(readerDetail)).toHaveCount(0);
    await expect(reader.locator('canvas')).toHaveCount(0);
    expect(await reader.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    const initial = await requestGrid(ownerDetail);
    await button(initial, 'Confirmer l’ajout').click();
    await expect(publication(ownerDetail).getByRole('alert')).toContainText('L’ajout n’a pas pu être confirmé.');
    expect(commitStatus).toBe(201);
    expect(firstReceipt).toMatchObject({ firstRevision: before.revision + 1, lastRevision: before.revision + 1 });
    expect(firstReceipt.objectIds).toHaveLength(1);
    expect(attempts).toEqual([{ account: ownerId, payload: { format: 'table', draftScope: before.draftScope,
      x: expect.any(Number), y: expect.any(Number), requestId: expect.any(String) } }]);
    const committed = await snapshot(reader, boardPath);
    expect(committed.revision).toBe(firstReceipt.lastRevision);
    expect(committed.objects.map(object => object.id)).toEqual(firstReceipt.objectIds);
    expect(committed.objects[0].type).toBe('table');
    expect(parseTableText(committed.objects[0].text)).toEqual([
      ['Question', old.prompt], ['Réponses', '1'], ['Moyenne', '4 / 5'], ['Minimum', 'Peu clairs'], ['Maximum', 'Très clairs'],
      ['Note', 'Réponses'], ['1', '0'], ['2', '0'], ['3', '0'], ['4', '1'], ['5', '0'],
    ]);

    await ownerDetail.getByRole('heading', { name: 'Détail de l’activité', exact: true }).press('Escape');
    await expect(button(ownerList, old.prompt)).toBeFocused();
    await button(ownerList, newer.prompt).click();
    await expect(results(ownerDetail).getByText(newer.prompt, { exact: true })).toBeVisible();
    await expect(results(ownerDetail).getByText(/Bonne réponse/u)).toContainText('Poursuivre les essais');
    const other = await requestGrid(ownerDetail);
    await expect(button(other, 'Confirmer l’ajout')).toBeVisible();
    await button(other, 'Annuler').click();
    await button(ownerDetail, 'Retour à la liste').click();
    await button(ownerList, old.prompt).click();
    const retry = await requestGrid(ownerDetail);
    const [recovered] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === oldPath && response.request().method() === 'POST'),
      button(retry, 'Réessayer l’ajout').click(),
    ]);
    expect(recovered.status()).toBe(200);
    expect(await recovered.json()).toEqual(firstReceipt);
    expect(attempts).toEqual([attempts[0], attempts[0]]);
    await expect(publication(ownerDetail).getByText('Résultats ajoutés au tableau.', { exact: true })).toBeVisible();
    const after = await snapshot(page, boardPath);
    expect(after.revision).toBe(committed.revision);
    expect(after.objects).toEqual(committed.objects);

    const revoked = await page.request.delete(`${boardPath}/share?email=${encodeURIComponent(readerEmail)}`);
    expect(revoked.status()).toBe(200);
    await reader.bringToFront();
    await reader.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(reader.getByText('Cet atelier n’est plus accessible avec ce compte.', { exact: true })).toBeVisible();
    await expect(button(readerPanel, 'Historique des activités')).toHaveCount(0);
    await expect(readerDetail).toHaveCount(0);
    await expect(readerPanel.getByText(old.prompt, { exact: true })).toHaveCount(0);
    expect(readerReads.some(request => request.path === oldPath)).toBe(true);
    expect(readerReads.every(request => request.account === readerId)).toBe(true);
    await expect(results(ownerDetail).getByText(old.prompt, { exact: true })).toBeVisible();

    await button(ownerDetail, 'Fermer l’historique').click();
    await expect(button(ownerPanel, 'Historique des activités')).toBeFocused();
    await expect(ownerDetail).toHaveCount(0);
  } finally {
    await mobile.close();
  }
});
