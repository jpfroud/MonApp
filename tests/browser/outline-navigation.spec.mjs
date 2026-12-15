import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseOutlineAction, grantByApi, openOutlineActions, outlineActionsTrigger, registerByApi, showBoardOptionsGroup } from './support.mjs';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

import { connectBoard } from '../product/support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const options = page => button(page, 'Options du tableau');
const unavailable = 'Ce repère n’est plus disponible dans le plan de présentation.';

async function fixture(page, baseURL) {
  await registerByApi(page, 'Lou Présentation');
  const area = { id: randomUUID(), type: 'frame', text: 'Décision', x: 4700, y: 1800, w: 240, h: 150 };
  const note = { id: randomUUID(), type: 'sticky', text: 'Autre destination', x: 5500, y: 2150, w: 150, h: 120 };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Plan lié', objects: [area, note] } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = '/api/boards/' + id;
  const endpoint = path + '/presentation-outline';
  const start = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(path + '/start-view', { data: start })).ok()).toBe(true);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Outline-Frames': '1', 'X-MonApp-Outline-Paragraphs': '1' };
  const { revision, draftScope } = await (await page.request.get(path)).json();
  const { outline } = await (await page.request.get(endpoint, { headers })).json();
  async function change(expectedVersion, fields) {
    const response = await page.request.patch(endpoint, { headers, data: {
      objectId: area.id, observedRevision: revision, expectedVersion, draftScope, ...fields,
    } });
    expect(response.status()).toBe(200);
    return (await response.json()).outline;
  }
  const pinned = await change(outline.version, { action: 'add', kind: 'frame' });
  const url = new URL('/?board=' + id, baseURL).href;
  const link = generation => url + '#step=' + area.id + '&generation=' + generation;
  const generation = pinned.steps[0].generation;
  return { id, path, endpoint, start, area, note, url, headers, draftScope, user, address: link(generation), wrong: link(generation + 1),
    remove: () => change(pinned.version, { action: 'remove' }),
    async nest() {
      const data = { requestId: randomUUID(), draftScope, noteIds: [area.id, note.id],
        title: 'Atelier', parentArea: true, addToOutline: true };
      const preview = await page.request.post(path + '/note-clusters/preview', { headers, data });
      expect(preview.status()).toBe(200);
      const previewToken = (await preview.json()).preview.token;
      const saved = await page.request.post(path + '/note-clusters', { headers, data: { ...data, previewToken } });
      expect(saved.status()).toBe(201);
    },
  };
}

async function open(page, url, denied = false) {
  await page.addInitScript(blocked => {
    Object.defineProperty(navigator, 'clipboard', { value: { async writeText(text) {
      if (blocked) throw new DOMException('Refus', 'NotAllowedError');
      window.copiedStep = text;
    } } });
  }, denied);
  await page.goto(url);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await options(page).click();
  const views = await showBoardOptionsGroup(page, 'Vues et présentation');
  await button(views, 'Plan de présentation').click();
  const plan = page.getByRole('dialog', { name: 'Plan de présentation', exact: true });
  await expect(plan).toBeVisible();
  return plan;
}

function distance(view, { x, y, w, h }) {
  return view ? Math.hypot(view.x - x - w / 2, view.y - y - h / 2) * view.zoom : Infinity;
}

function watchCamera(page, path) {
  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') views.push(message.view);
    });
  });
  return views;
}

test('le lien copié au clavier dans le plan latéral cadre la zone intérieure seulement après attribution de la lecture', async ({ browser, baseURL, page }, testInfo) => {
  const board = await fixture(page, baseURL);
  await board.nest();
  const plan = await open(page, board.url);
  await button(plan, 'Déplier Atelier').press('Enter');
  const bounds = await plan.boundingBox();
  expect(bounds.x).toBeGreaterThan(page.viewportSize().width / 2);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width);
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('plan-lateral.png') });
  await chooseOutlineAction(plan, 'Décision', 'Copier le lien', 'keyboard');
  await expect(plan.getByText('Lien du repère copié.', { exact: true })).toBeVisible();
  const address = await page.evaluate(() => window.copiedStep);
  expect(address).toBe(board.address);
  const menu = await openOutlineActions(plan, 'Décision', 'keyboard');
  await expect(menu).toBeVisible();
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('plan-lateral-actions.png') });
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(outlineActionsTrigger(plan, 'Décision')).toBeFocused();
  await expect(plan).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(plan).toHaveCount(0);
  await expect(options(page)).toBeFocused();

  const reader = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  try {
    const email = await registerByApi(reader, 'Camille Lecture');
    await reader.goto(address);
    await expect(reader.getByRole('alert')).toContainText('Tableau introuvable');
    await expect(reader.getByTestId('board-canvas')).toHaveCount(0);
    await reader.goto('/');
    await grantByApi(page, board.id, email, 'viewer');
    const views = watchCamera(reader, board.path);
    await reader.goto(address);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => distance(views.at(-1), board.area)).toBeLessThan(32);
    await expect(reader.getByText(unavailable)).toHaveCount(0);
  } finally { await reader.close(); }
});

test('à 340 px le menu rend le focus avec Échap et un refus de copie laisse une adresse sélectionnable', async ({ page, baseURL }, testInfo) => {
  const board = await fixture(page, baseURL);
  await page.setViewportSize({ width: 340, height: 760 });
  const plan = await open(page, board.url, true);
  const trigger = outlineActionsTrigger(plan, 'Décision');
  await expect(trigger).toBeVisible();
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('plan-reperes.png') });
  const menu = await openOutlineActions(plan, 'Décision', 'keyboard');
  await expect(menu.getByRole('menuitem', { name: 'Renommer', exact: true })).toBeFocused();
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('plan-actions-repere.png') });
  const menuBounds = await menu.boundingBox();
  expect(menuBounds.x).toBeGreaterThanOrEqual(0);
  expect(menuBounds.x + menuBounds.width).toBeLessThanOrEqual(340);
  await page.keyboard.press('End');
  await expect(menu.getByRole('menuitem', { name: 'Retirer du plan', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await chooseOutlineAction(plan, 'Décision', 'Copier le lien');
  const address = plan.getByRole('textbox', { name: 'Adresse du repère', exact: true });
  await expect(address).toHaveValue(board.address);
  await address.press('Control+a');
  expect(await address.evaluate(field => field.value.slice(field.selectionStart, field.selectionEnd))).toBe(board.address);
  await expect(plan.getByText('Lien du repère copié.')).toHaveCount(0);
  const list = plan.getByRole('list', { name: 'Repères du plan de présentation' });
  expect(await list.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await button(plan, 'Fermer le lien').press('Enter');
  await expect(trigger).toBeFocused();
  await button(plan, 'Fermer').click();
  await expect(options(page)).toBeFocused();
});

for (const reason of ['repère retiré', 'génération différente']) {
  test('le tableau conserve la vue de départ en cas de ' + reason, async ({ page, baseURL }) => {
    const board = await fixture(page, baseURL);
    const removed = reason === 'repère retiré';
    if (removed) await board.remove();
    const views = watchCamera(page, board.path);
    await page.goto(removed ? board.address : board.wrong);
    await expect(page.getByText(unavailable, { exact: true })).toBeVisible();
    await expect.poll(() => views.at(-1)).toMatchObject(board.start);
    expect(views.some(view => distance(view, board.area) < 32)).toBe(false);
  });
}

test('une lecture en retard ne remplace pas le cadrage demandé entre-temps par un lien d’objet', async ({ page, baseURL }) => {
  const board = await fixture(page, baseURL);
  const release = Promise.withResolvers();
  let pending = false, settled = false;
  const finish = request => {
    if (new URL(request.url()).pathname === board.endpoint) settled = true;
  };
  page.on('requestfinished', finish);
  page.on('requestfailed', finish);
  await page.route('**' + board.endpoint, async route => {
    const response = await route.fetch();
    pending = true;
    await release.promise;
    await route.fulfill({ response });
  }, { times: 1 });
  const views = watchCamera(page, board.path);
  try {
    await page.goto(board.address);
    await expect.poll(() => pending).toBe(true);
    await page.goto(board.url + '#object=' + board.note.id);
    const text = page.getByRole('textbox', { name: 'Texte', exact: true });
    await expect(text).toHaveValue(board.note.text);
    release.resolve();
    await page.unrouteAll({ behavior: 'wait' });
    await expect.poll(() => settled).toBe(true);
    await expect.poll(() => distance(views.at(-1), board.note)).toBeLessThan(32);
    expect(views.some(view => distance(view, board.area) < 32)).toBe(false);
    await expect(text).toHaveValue(board.note.text);
    await expect(page.getByText(unavailable)).toHaveCount(0);
  } finally { release.resolve(); }
});

test('le plan reste latéral même après le retrait du dernier repère', async ({ page, baseURL }) => {
  const board = await fixture(page, baseURL);
  const plan = await open(page, board.url);
  await expect(outlineActionsTrigger(plan, 'Décision')).toBeVisible();
  const left = (await plan.boundingBox()).x;
  await chooseOutlineAction(plan, 'Décision', 'Retirer du plan');
  await expect(plan.getByText('Aucun repère dans le plan de présentation.')).toBeVisible();
  await expect(button(plan, 'Fermer')).toBeFocused();
  expect((await plan.boundingBox()).x).toBe(left);
});

test('la copie suivante retire immédiatement le lien de secours précédent', async ({ page, baseURL }) => {
  const board = await fixture(page, baseURL);
  await board.nest();
  const plan = await open(page, board.url, true);
  await button(plan, 'Déplier Atelier').click();
  await chooseOutlineAction(plan, 'Décision', 'Copier le lien');
  const address = plan.getByLabel('Adresse du repère');
  await expect(address).toHaveValue(board.address);
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => new Promise(resolve => { window.completeCopy = resolve; });
  });
  await chooseOutlineAction(plan, 'Atelier', 'Copier le lien');
  try { await expect(address).toHaveCount(0); }
  finally { await page.evaluate(() => window.completeCopy()); }
  await expect(plan.getByText('Lien du repère copié.', { exact: true })).toBeVisible();
});

test('un ancien lien ne cadre pas la même zone restaurée puis épinglée à nouveau', async ({ page, baseURL }) => {
  const board = await fixture(page, baseURL);
  const { headers, draftScope, endpoint, path, area } = board;
  const session = (await page.context().cookies()).find(cookie => cookie.name === 'monapp_session');
  const writer = connectBoard(baseURL, board.id, session.name + '=' + session.value, [['account', board.user.id]]);
  try {
    await writer.open;
    await writer.next(message => message.type === 'snapshot');
    const op = { id: randomUUID(), kind: 'delete', objectId: area.id };
    writer.send({ type: 'op', op, draftScope });
    const removed = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
    expect(removed.type).toBe('op');
    const restored = await page.request.post(path + '/history/' + removed.revision, { headers,
      data: { operationId: randomUUID(), draftScope } });
    expect(restored.status()).toBe(200);
    const { outline } = await (await page.request.get(endpoint, { headers })).json();
    expect(outline.steps).toEqual([]);
    const pinned = await page.request.patch(endpoint, { headers, data: { action: 'add', kind: 'frame',
      objectId: area.id, observedRevision: removed.revision + 1, expectedVersion: outline.version, draftScope } });
    expect(pinned.status()).toBe(200);
    expect((await pinned.json()).outline.steps[0].generation).toBe(removed.revision + 1);
    const views = watchCamera(page, path);
    await page.goto(board.address);
    await expect(page.getByText(unavailable, { exact: true })).toBeVisible();
    await expect.poll(() => views.at(-1)).toMatchObject(board.start);
    expect(views.some(view => distance(view, area) < 32)).toBe(false);
  } finally { await writer.close(); }
});
