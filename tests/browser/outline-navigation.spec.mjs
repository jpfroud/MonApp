import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import {
  chooseOutlineAction, freeAreaCenter, grantByApi, openBoardSearch, openOutlineActions, outlineActionsTrigger, presentationOutlinePanel,
  registerByApi, showBoardOptionsGroup, showObjectProperties,
} from './support.mjs';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

import { connectBoard } from '../product/support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const options = page => button(page, 'Options du tableau');
const unavailable = 'Cette étape n’est plus disponible dans le plan de présentation.';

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
  const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Paragraphs': '1' };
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
    pinNote: () => change(pinned.version, { action: 'add', kind: 'sticky', objectId: note.id }),
    async unpinNote() {
      const { outline: current } = await (await page.request.get(endpoint, { headers })).json();
      return change(current.version, { action: 'remove', objectId: note.id });
    },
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
  const plan = presentationOutlinePanel(page);
  await expect(plan).toBeVisible();
  return plan;
}

function distance(view, { x, y, w, h }) {
  return view ? Math.hypot(view.x - x - w / 2, view.y - y - h / 2) * view.zoom : Infinity;
}

/** Une zone cadrée arrive au centre de la surface libre, à moins de 300 px de celui de la fenêtre ; les autres vues restent bien plus loin. */
const isFramed = (view, target) => distance(view, target) < 300;

/** Le canevas passe sous les barres : seule la surface qu’elles et le volet laissent libre, `free`, montre la cible. */
function fitsInCanvas(view, target, free) {
  if (!view || view.zoom <= 1) return false;
  const left = free.width / 2 + (target.x - view.x) * view.zoom;
  const top = free.height / 2 + (target.y - view.y) * view.zoom;
  return left >= free.left + 16 && top >= free.top + 16 && left + target.w * view.zoom <= free.right - 16
    && top + target.h * view.zoom <= free.bottom - 16;
}

const clipboard = (control, type) => control.evaluate((target, action) => {
  const contents = new DataTransfer();
  if (action === 'paste') contents.setData('text/plain', 'Texte depuis le presse-papiers');
  const event = new ClipboardEvent(action, { bubbles: true, cancelable: true, clipboardData: contents });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}, type);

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

test('enchaîner deux cadrages dans le volet garde les tuiles, le focus et la scène', async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const board = await fixture(page, baseURL);
  await board.pinNote();
  const views = watchCamera(page, board.path);
  const scene = async () => {
    const { revision, objects } = await (await page.request.get(board.path)).json();
    return { revision, objects };
  };
  const before = await scene();
  const plan = await open(page, board.url);
  await expect(page.getByRole('dialog', { name: 'Plan de présentation', exact: true })).toHaveCount(0);
  const canvas = page.getByTestId('board-canvas');
  const free = await freeAreaCenter(page);
  expect(free.right).toBeGreaterThan(free.width / 2);
  expect(free.right).toBeLessThanOrEqual((await plan.boundingBox()).x - (await canvas.boundingBox()).x);

  const tiles = button(plan, 'Tuiles');
  await tiles.press('Enter');
  const first = button(plan, 'Cadrer ' + board.area.text);
  const second = button(plan, 'Cadrer ' + board.note.text);
  for (const [step, target] of [[first, board.area], [second, board.note]]) {
    await step.press('Enter');
    await expect.poll(() => fitsInCanvas(views.at(-1), target, free)).toBe(true);
    expect(isFramed(views.at(-1), target)).toBe(true);
    await expect(step).toBeFocused();
    await expect(step).toHaveAttribute('aria-current', 'true');
    await expect(tiles).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(first).not.toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  for (const action of ['copy', 'cut', 'paste']) expect(await clipboard(second, action)).toBe(false);
  await expect(second).toBeFocused();
  expect(await scene()).toEqual(before);
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('plan-et-canevas.png') });
  const stepMenu = await openOutlineActions(plan, board.note.text, 'keyboard');
  const copyLink = stepMenu.getByRole('menuitem', { name: 'Copier le lien', exact: true });
  for (const action of ['copy', 'cut', 'paste']) expect(await clipboard(copyLink, action)).toBe(false);
  await page.keyboard.press('Backspace');
  await expect(stepMenu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(outlineActionsTrigger(plan, board.note.text)).toBeFocused();
  await chooseOutlineAction(plan, board.note.text, 'Renommer', 'keyboard');
  const title = plan.getByRole('textbox', { name: 'Titre de l’étape' });
  await title.fill(board.note.text + 'x');
  await title.press('End');
  await title.press('Backspace');
  await expect(title).toHaveValue(board.note.text);
  expect(await clipboard(title, 'copy')).toBe(false);
  await title.press('Escape');
  await canvas.focus();
  expect(await clipboard(canvas, 'copy')).toBe(true);

  // Un seul volet à droite : Propriétés remplace le Plan, que son bouton rouvre.
  const properties = await showObjectProperties(page);
  await expect(plan).toHaveCount(0);
  await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(board.note.text);
  await expect(plan).toHaveCount(0);
  const planTrigger = button(page, 'Plan de présentation');
  await openBoardSearch(page);
  const search = page.getByRole('searchbox', { name: 'Rechercher un objet' });
  await search.fill(board.area.text);
  await planTrigger.press('Enter');
  await expect(button(plan, 'Cadrer ' + board.note.text)).toBeVisible();
  await button(plan, 'Fermer le volet').click();
  await expect(planTrigger).toBeFocused();
  await openBoardSearch(page);
  await expect(search).toHaveValue(board.area.text);
});

test('le retrait distant du repère focalisé rend le focus au Plan et protège la sélection', async ({ page, baseURL }) => {
  const board = await fixture(page, baseURL);
  await board.pinNote();
  const plan = await open(page, board.url);
  const step = button(plan, 'Cadrer ' + board.note.text);
  const objects = async () => (await (await page.request.get(board.path)).json()).objects;
  const before = await objects();
  await step.press('Enter');
  await expect(step).toHaveAttribute('aria-current', 'true');
  await expect(step).toBeFocused();
  await board.unpinNote();
  await expect(step).toHaveCount(0);
  await expect(button(plan, 'Liste')).toBeFocused();
  await page.keyboard.press('Delete');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await expect(page).toHaveURL(board.url);
  expect(await objects()).toEqual(before);

  const canvas = page.getByTestId('board-canvas');
  await canvas.focus();
  await page.keyboard.press('Delete');
  await expect.poll(objects).toEqual(before.filter(object => object.id !== board.note.id));
  await expect(plan).toBeVisible();
});

test('un zoom récent prime sur un cadrage du plan en cours de vérification', async ({ page, baseURL }) => {
  const board = await fixture(page, baseURL);
  const views = watchCamera(page, board.path);
  const plan = await open(page, board.url);
  const step = button(plan, 'Cadrer ' + board.area.text);
  const release = Promise.withResolvers();
  let pending = false;
  await page.route('**' + board.endpoint, async route => {
    const response = await route.fetch();
    pending = true;
    await release.promise;
    await route.fulfill({ response });
  }, { times: 1 });
  try {
    await step.press('Enter');
    await expect.poll(() => pending).toBe(true);
    await expect(step).toBeFocused();
    await expect(step).toBeDisabled();
    await button(page, 'Augmenter le zoom').click();
    await expect.poll(() => views.at(-1)?.zoom).toBeGreaterThan(board.start.zoom);
    release.resolve();
    await expect(step).toBeEnabled();
    expect(views.some(view => isFramed(view, board.area))).toBe(false);
    await expect(plan).toBeVisible();
  } finally { release.resolve(); }
});

test('franchir 840 px dans les deux sens ferme le Plan et restitue son point d’ouverture', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 840, height: 720 });
  const board = await fixture(page, baseURL);
  await page.goto(board.url);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const trigger = button(page, 'Plan de présentation');
  await trigger.press('Enter');
  const plan = presentationOutlinePanel(page);
  const row = button(plan, 'Cadrer ' + board.area.text);
  await expect(row).toBeVisible();
  await row.focus();
  await page.setViewportSize({ width: 839, height: 720 });
  await expect(plan).toHaveCount(0);
  // Sous 840 px, le Plan s’ouvre depuis « Plus de commandes ».
  const more = page.getByRole('button', { name: /^Plus de commandes/u });
  const openFromMore = async () => {
    await more.press('Enter');
    await page.getByRole('menu', { name: 'Plus de commandes', exact: true }).getByRole('menuitem', { name: 'Plan de présentation', exact: true }).press('Enter');
  };
  await expect(more).toBeFocused();
  await openFromMore();
  const dialog = presentationOutlinePanel(page);
  await expect(button(dialog, 'Cadrer ' + board.area.text)).toBeVisible();
  await page.setViewportSize({ width: 840, height: 720 });
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.setViewportSize({ width: 839, height: 720 });
  await expect(more).toHaveAttribute('aria-haspopup', 'menu');
  await openFromMore();
  await button(dialog, 'Cadrer ' + board.area.text).press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('board-canvas')).toBeFocused();
});

test('le lien copié au clavier dans le plan latéral zone la zone intérieure seulement après attribution de la lecture', async ({ browser, baseURL, page }, testInfo) => {
  const board = await fixture(page, baseURL);
  await board.nest();
  const plan = await open(page, board.url);
  await button(plan, 'Déplier Atelier').press('Enter');
  const bounds = await plan.boundingBox();
  expect(bounds.x).toBeGreaterThan(page.viewportSize().width / 2);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width);
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('plan-lateral.png') });
  await chooseOutlineAction(plan, 'Décision', 'Copier le lien', 'keyboard');
  await expect(plan.getByText('Lien de l’étape copié.', { exact: true })).toBeVisible();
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
    // La zone, titre compris, est au centre de la surface que les barres laissent libre, pas de la fenêtre.
    const titled = { ...board.area, y: board.area.y - 35, h: board.area.h + 35 };
    await expect.poll(async () => {
      const view = views.at(-1), free = await freeAreaCenter(reader);
      return view && distance({ ...view, x: view.x + (free.x - free.width / 2) / view.zoom, y: view.y + (free.y - free.height / 2) / view.zoom }, titled);
    }).toBeLessThan(2);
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
  const address = plan.getByRole('textbox', { name: 'Adresse de l’étape', exact: true });
  await expect(address).toHaveValue(board.address);
  await address.press('Control+a');
  expect(await address.evaluate(field => field.value.slice(field.selectionStart, field.selectionEnd))).toBe(board.address);
  await expect(plan.getByText('Lien de l’étape copié.')).toHaveCount(0);
  const list = plan.getByRole('list', { name: 'Étapes du plan de présentation' });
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
    expect(views.some(view => isFramed(view, board.area))).toBe(false);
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
    await showObjectProperties(page);
    const text = page.getByRole('textbox', { name: 'Texte', exact: true });
    await expect(text).toHaveValue(board.note.text);
    release.resolve();
    await page.unrouteAll({ behavior: 'wait' });
    await expect.poll(() => settled).toBe(true);
    await expect.poll(() => distance(views.at(-1), board.note)).toBeLessThan(32);
    expect(views.some(view => isFramed(view, board.area))).toBe(false);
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
  await expect(plan.getByText('Aucune étape dans le plan de présentation.')).toBeVisible();
  await expect(button(plan, 'Fermer le volet')).toBeFocused();
  expect((await plan.boundingBox()).x).toBe(left);
});

test('la copie suivante retire immédiatement le lien de secours précédent', async ({ page, baseURL }) => {
  const board = await fixture(page, baseURL);
  await board.nest();
  const plan = await open(page, board.url, true);
  await button(plan, 'Déplier Atelier').click();
  await chooseOutlineAction(plan, 'Décision', 'Copier le lien');
  const address = plan.getByLabel('Adresse de l’étape');
  await expect(address).toHaveValue(board.address);
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => new Promise(resolve => { window.completeCopy = resolve; });
  });
  await chooseOutlineAction(plan, 'Atelier', 'Copier le lien');
  try { await expect(address).toHaveCount(0); }
  finally { await page.evaluate(() => window.completeCopy()); }
  await expect(plan.getByText('Lien de l’étape copié.', { exact: true })).toBeVisible();
});

// Depuis la 1.0.6, l’étape revient avec la zone que le journal remet, sous une nouvelle création ; une autre zone du même identifiant s’épingle à nouveau.
for (const same of [true, false]) test(same ? 'un ancien lien ne cadre pas la même zone supprimée puis restaurée, dont l’étape est revenue'
  : 'un ancien lien ne cadre pas une autre zone du même identifiant, épinglée à nouveau', async ({ page, baseURL }) => {
  const board = await fixture(page, baseURL);
  const { headers, draftScope, endpoint, path, area } = board;
  const session = (await page.context().cookies()).find(cookie => cookie.name === 'canevif_session');
  const writer = connectBoard(baseURL, board.id, session.name + '=' + session.value, [['account', board.user.id]]);
  try {
    await writer.open;
    await writer.next(message => message.type === 'snapshot');
    const op = { id: randomUUID(), kind: 'delete', objectId: area.id };
    writer.send({ type: 'op', op, draftScope });
    const removed = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
    expect(removed.type).toBe('op');
    if (same) {
      const restored = await page.request.post(path + '/history/' + removed.revision, { headers,
        data: { operationId: randomUUID(), draftScope } });
      expect(restored.status()).toBe(200);
    } else {
      const creation = { id: randomUUID(), kind: 'create', object: { ...area, text: 'Autre zone' } };
      writer.send({ type: 'op', op: creation, draftScope });
      expect((await writer.next(message => message.op?.id === creation.id || message.opId === creation.id)).type).toBe('op');
    }
    const { outline } = await (await page.request.get(endpoint, { headers })).json();
    expect(outline.steps.map(({ id, generation }) => [id, generation])).toEqual(same ? [[area.id, removed.revision + 1]] : []);
    if (!same) {
      const pinned = await page.request.patch(endpoint, { headers, data: { action: 'add', kind: 'frame',
        objectId: area.id, observedRevision: removed.revision + 1, expectedVersion: outline.version, draftScope } });
      expect(pinned.status()).toBe(200);
      expect((await pinned.json()).outline.steps[0].generation).toBe(removed.revision + 1);
    }
    const views = watchCamera(page, path);
    await page.goto(board.address);
    await expect(page.getByText(unavailable, { exact: true })).toBeVisible();
    await expect.poll(() => views.at(-1)).toMatchObject(board.start);
    expect(views.some(view => isFramed(view, area))).toBe(false);
  } finally { await writer.close(); }
});
