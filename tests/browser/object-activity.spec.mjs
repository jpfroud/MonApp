import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi } from './support.mjs';

const label = 'Activité de l’objet';
test.use({ serviceWorkers: 'block' });

async function seed(owner, baseURL, viewer, historyCount = 1) {
  await registerByApi(owner, 'Lou Historique');
  const email = viewer ? await registerByApi(viewer, 'Ari Lecture') : undefined;
  const note = { id: randomUUID(), type: 'sticky', text: 'Post-it cible', x: -110, y: -70, w: 220, h: 140 };
  const other = { ...note, id: randomUUID(), x: 350, text: 'Post-it distinct' };
  const created = await owner.request.post('/api/boards/import', { data: { name: 'Activité objet', objects: [note, other] } });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  if (viewer) await grantByApi(owner, board.id, email, 'viewer');
  const start = await owner.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(start.status()).toBe(200);
  const session = (await owner.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
  const { user } = await (await owner.request.get('/api/auth/me')).json();
  const socket = connectBoard(baseURL, board.id, `${session.name}=${session.value}`, [['account', user.id]]);
  await socket.open;
  const { draftScope } = await socket.next(message => message.type === 'snapshot');
  let revision, unrelated;
  try {
    for (let index = 0; index < historyCount + 1; index++) {
      const op = { id: randomUUID(), kind: 'update', objectId: index === 1 ? other.id : note.id,
        patch: { x: index === 1 ? 351 : -110 + index % 20 } };
      if (index === 0) op.patch.x = -109;
      socket.send({ type: 'op', draftScope, op });
      const response = await socket.next(message => message.op?.id === op.id || message.opId === op.id);
      expect(response.type).toBe('op');
      revision = response.revision;
      if (index === 1) unrelated = revision;
    }
  } finally { await socket.close(); }
  return { board, note, other, email, revision, unrelated };
}

async function openContext(page, board, note, pointer = false) {
  await page.goto(`/?board=${board.id}#object=${note.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  if (pointer) {
    const bounds = await canvas.boundingBox();
    await canvas.click({ button: 'right', position: { x: bounds.width / 2, y: bounds.height / 2 } });
  } else {
    await canvas.focus();
    await canvas.press('Shift+F10');
  }
  return page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
}

test('a reader opens only the selected object activity, paginates and explicitly returns to global history', async ({ browser, page, baseURL }) => {
  const viewer = await browser.newPage({ baseURL, viewport: { width: 1280, height: 820 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  try {
    const { board, note, revision, unrelated } = await seed(page, baseURL, viewer, 51);
    const menu = await openContext(viewer, board, note, true);
    await menu.getByRole('menuitem', { name: label, exact: true }).click();
    const panel = viewer.getByRole('complementary', { name: label, exact: true });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('heading', { name: label, exact: true })).toBeFocused();
    await expect(panel.getByText('Post-it cible', { exact: true })).toBeVisible();
    await expect(panel.locator('.history-list li')).toHaveCount(50);
    await expect(panel.getByText(`#${revision}`, { exact: true })).toBeVisible();
    await expect(panel.getByText(`#${unrelated}`, { exact: true })).toHaveCount(0);
    await expect(panel.getByText('Versions enregistrées')).toHaveCount(0);
    await panel.getByRole('button', { name: 'Activité plus ancienne' }).click();
    await expect(panel.locator('.history-list li')).toHaveCount(1);
    await expect(panel.getByText('#1', { exact: true })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Activité plus ancienne' })).toHaveAttribute('aria-disabled', 'true');
    await panel.getByRole('button', { name: 'Historique du tableau' }).click();
    const global = viewer.getByRole('complementary', { name: 'Historique', exact: true });
    await expect(global).toBeVisible();
    await expect(global.getByRole('heading', { name: 'Historique', exact: true })).toBeFocused();
    await expect(global.getByText(`#${unrelated}`, { exact: true })).toBeVisible();
    const canvas = viewer.getByTestId('board-canvas');
    await canvas.focus();
    await canvas.press('Shift+F10');
    await viewer.getByRole('menu', { name: 'Actions de la sélection', exact: true }).getByRole('menuitem', { name: label, exact: true }).click();
    await expect(panel.locator('.history-list li')).toHaveCount(50);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const started = await page.request.post(`/api/boards/${board.id}/private-workshop`, { headers: { 'X-MonApp-Account': user.id },
      data: { action: 'start', anonymous: true, allowOthersToClose: false } });
    expect(started.status()).toBe(200);
    await expect(panel.locator('.history-list')).toHaveCount(0);
    const { round } = await started.json();
    expect((await page.request.post(`/api/boards/${board.id}/private-workshop`, { headers: { 'X-MonApp-Account': user.id },
      data: { action: 'close', roundId: round.id } })).status()).toBe(200);
  } finally { await viewer.close(); }
});

test('a predecessor cannot advertise the object command or substitute global history under its label', async ({ page, browser, baseURL }) => {
  const viewer = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    const { board, note } = await seed(page, baseURL, viewer);
    let removed = false;
    await viewer.routeWebSocket(url => url.pathname === `/api/boards/${board.id}/live`, route => {
      route.connectToServer().onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (message.type === 'snapshot') {
          removed = message.objectActivity === true;
          delete message.objectActivity;
          route.send(JSON.stringify(message));
        } else route.send(raw);
      });
    });
    const menu = await openContext(viewer, board, note);
    await expect(menu).toBeVisible();
    expect(removed).toBe(true);
    await expect(menu.getByRole('menuitem', { name: label, exact: true })).toHaveCount(0);
    const historyPath = `/api/boards/${board.id}/object-history/${note.id}`;
    let limited = true;
    await page.route(url => url.pathname === historyPath, route => limited
      ? route.fulfill({ status: 429, json: { code: 'rate_limited', message: 'Patientez avant de consulter à nouveau l’activité de l’objet.' } })
      : route.fulfill({ json: {
      history: [{ revision: 1, kind: 'update', objectId: 'unrelated', authorName: 'HISTORIQUE GLOBAL', createdAt: new Date().toISOString() }],
    } }));
    const capable = await openContext(page, board, note);
    await capable.getByRole('menuitem', { name: label, exact: true }).click();
    const panel = page.getByRole('complementary', { name: label, exact: true });
    await expect(panel.getByRole('alert')).toHaveText('Patientez avant de consulter à nouveau l’activité de l’objet.');
    await expect(panel.locator('.history-list')).toHaveCount(0);
    limited = false;
    await panel.getByRole('button', { name: 'Actualiser l’activité' }).click();
    await expect(panel.getByRole('alert')).toHaveText('Le service ne propose pas cette activité ciblée.');
    await expect(panel.getByText('HISTORIQUE GLOBAL')).toHaveCount(0);
    await expect(panel.locator('.history-list')).toHaveCount(0);
  } finally { await viewer.close(); }
});

test('a delayed object activity page cannot reappear after board access is revoked', async ({ page, browser, baseURL }) => {
  const viewer = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  let release;
  try {
    const { board, note, email } = await seed(page, baseURL, viewer);
    let responseHeld = false;
    let completed = false;
    const gate = new Promise(resolve => { release = resolve; });
    await viewer.route(url => url.pathname === `/api/boards/${board.id}/object-history/${note.id}`, async route => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      responseHeld = true;
      await gate;
      try { await route.fulfill({ response }); }
      catch { /* The unmounted view can abort the already queued response. */ }
      completed = true;
    });
    const menu = await openContext(viewer, board, note);
    await menu.getByRole('menuitem', { name: label, exact: true }).click();
    await expect.poll(() => responseHeld).toBe(true);
    const revoked = await page.request.delete(`/api/boards/${board.id}/share?email=${encodeURIComponent(email)}`);
    expect(revoked.status()).toBe(200);
    await expect(viewer.getByRole('complementary', { name: label, exact: true })).toHaveCount(0);
    release();
    await expect.poll(() => completed).toBe(true);
    await expect(viewer.getByText('Vous n’avez plus accès à ce tableau.')).toBeVisible();
    await expect(viewer.locator('.history-list')).toHaveCount(0);
  } finally { release?.(); await viewer.close(); }
});
