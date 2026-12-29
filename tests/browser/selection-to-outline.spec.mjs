import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseOutlineAction, contextCommand, facilitateByApi, grantByApi, openOutlineActions, presentationOutlinePanel, registerByApi, showBoardOptionsGroup } from './support.mjs';

const add = 'Ajouter au plan de présentation';
const create = 'Créer une zone autour de la sélection';
const title = 'Décisions du groupe';
const instruction = 'Recueillir les avis avant le vote.';
const button = (where, name) => where.getByRole('button', { name, exact: true });
const zone = 'Zone';
const toOutline = 'Plan de présentation';
const actions = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const item = (page, name) => contextCommand(actions(page), name);
const canvas = page => page.getByTestId('board-canvas');
const confirm = form => button(form, 'Créer la zone et ajouter au plan');

/** Un serveur sans gestes de zone garde la fenêtre d’avant : elle demande le titre, montre l’aperçu, puis confirme. */
const withoutAreaGestures = page => page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
  const server = socket.connectToServer();
  server.onMessage(raw => {
    const message = JSON.parse(String(raw));
    if (message.type !== 'snapshot') return socket.send(raw);
    delete message.areaBatches;
    socket.send(JSON.stringify(message));
  });
});

async function load(page, id) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
}

async function fixture(page, peer, role = 'viewer') {
  await registerByApi(page, 'Anne Atelier');
  const box = (type, text, x) => ({ id: randomUUID(), type, text, x, y: -48, w: 120, h: 96 });
  const frame = box('frame', 'Séance', -350);
  const note = box('sticky', 'Options', -180);
  const paragraph = box('text', 'Décider', 0);
  const summary = box('sticky', 'Bilan', 180);
  const objects = [frame, note, paragraph, summary];
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Les étapes', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = '/api/boards/' + id;
  const outlinePath = path + '/presentation-outline';
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  if (peer) await grantByApi(page, id, await registerByApi(peer, 'Camille Atelier'), role);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Outline-Paragraphs': '1',
    'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Instructions': '1' };
  const scene = async () => {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, draftScope, objects } = await response.json();
    return { revision, draftScope, objects };
  };
  const plan = async () => {
    const response = await page.request.get(outlinePath, { headers });
    expect(response.status()).toBe(200);
    return (await response.json()).outline;
  };
  const before = await scene();
  const scope = { observedRevision: before.revision, draftScope: before.draftScope };
  // Deliberately different from canvas order, with one of the two selected roots pinned.
  let outline = await plan();
  const order = [summary, note, frame];
  for (const object of order) {
    const response = await page.request.patch(outlinePath, { headers, data: {
      ...scope, action: 'add', expectedVersion: outline.version, objectId: object.id, kind: object.type,
    } });
    expect(response.status()).toBe(200);
    ({ outline } = await response.json());
  }
  const saved = await page.request.patch(outlinePath + '/instructions', { headers, data: {
    ...scope, objectId: note.id, generation: outline.steps[1].generation, text: instruction,
    expectedVersion: null, expectedOutlineVersion: outline.version,
  } });
  expect(saved.status()).toBe(200);
  if (peer) await load(peer, id);
  await load(page, id);
  return { id, path, outlinePath, scene, plan, before, order, summary, note, paragraph, frame };
}

async function openPlan(page) {
  await button(page, 'Options du tableau').click();
  const views = await showBoardOptionsGroup(page, 'Vues et présentation');
  await button(views, 'Plan de présentation').click();
  const panel = presentationOutlinePanel(page);
  await expect(panel).toBeVisible();
  return panel;
}

async function expectOrder(panel, objects) {
  const rows = panel.getByRole('list', { name: 'Étapes du plan de présentation' });
  const entries = rows.getByRole('button', { name: /^Cadrer / });
  await expect(entries).toHaveCount(objects.length);
  for (const [index, object] of objects.entries()) {
    await expect(entries.nth(index)).toHaveAccessibleName('Cadrer ' + object.text);
  }
}

async function keyboardMenu(page) {
  await canvas(page).press('Control+a');
  await canvas(page).press('Shift+F10');
  await expect(await item(page, 'Zoomer sur la sélection')).toBeVisible();
}

async function preview(page) {
  const form = page.getByRole('dialog', { name: add, exact: true });
  const field = form.getByLabel('Titre de la zone');
  await expect(field).toHaveValue('Nouvelle zone');
  await expect(confirm(form)).toHaveCount(0);
  await field.fill(title);
  await button(form, 'Prévisualiser la zone').press('Enter');
  const region = form.getByRole('region', { name: 'Aperçu de la zone' });
  await expect(region).toContainText(title);
  await expect(form).toContainText('fin du plan');
  await expect(confirm(form)).toBeEnabled();
  return form;
}

async function previewAll(page) {
  await keyboardMenu(page);
  await expect(await item(page, zone)).toBeVisible();
  await (await item(page, toOutline)).press('Enter');
  return preview(page);
}

test('cartes, grille, dessin et liaison groupés deviennent une étape, et la zone les emporte ensemble', async ({ page }) => {
  await withoutAreaGestures(page);
  await registerByApi(page, 'Anne Atelier');
  const groupId = randomUUID();
  const card = { id: randomUUID(), type: 'card', text: 'Lancer le pilote', x: -320, y: -80, w: 200, h: 130, groupId };
  const grid = { id: randomUUID(), type: 'table', text: 'Qui\tQuand\nAnne\tMars', x: -40, y: -60, w: 240, h: 96, groupId };
  const drawing = { id: randomUUID(), type: 'pen', text: '', x: 240, y: -40, w: 90, h: 60, groupId, points: [{ x: 0, y: 0 }, { x: 40, y: 60 }, { x: 90, y: 10 }] };
  const link = { id: randomUUID(), type: 'connector', text: '', x: 0, y: 0, w: 0, h: 0, fromId: card.id, toId: grid.id };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Décisions mêlées', objects: [card, grid, drawing, link] } });
  expect(imported.status()).toBe(201);
  const path = '/api/boards/' + (await imported.json()).board.id;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  await load(page, path.split('/').at(-1));

  await keyboardMenu(page);
  await (await item(page, toOutline)).press('Enter');
  const form = await preview(page);
  await confirm(form).click();
  await expect(form).toHaveCount(0);
  const panel = await openPlan(page);
  await expectOrder(panel, [{ text: title }]);
  const { objects } = await (await page.request.get(path)).json();
  const area = objects.find(object => object.type === 'frame');
  expect(objects.filter(object => object.frameParentId === area.id).map(object => object.id).sort()).toEqual([card.id, grid.id, drawing.id].sort());
  // Une liaison attachée à ses deux bouts les suit déjà.
  expect(objects.find(object => object.id === link.id)).toMatchObject({ fromId: card.id, toId: grid.id });
  // Rien n’a bougé, et la zone entoure tout ce qui la compose.
  for (const object of [card, grid, drawing]) {
    const { x, y, w, h } = objects.find(({ id }) => id === object.id);
    expect([x, y]).toEqual([object.x, object.y]);
    expect(area.x < x && area.y < y && area.x + area.w > x + w && area.y + area.h > y + h).toBe(true);
  }

  await panel.getByRole('button', { name: 'Cadrer ' + title, exact: true }).click();
  await canvas(page).press('ArrowRight');
  await expect.poll(async () => {
    const moved = (await (await page.request.get(path)).json()).objects;
    return [area, card, grid, drawing].map(({ id }) => moved.find(object => object.id === id).x - objects.find(object => object.id === id).x > 0);
  }).toEqual([true, true, true, true]);
});

test('le clic droit ajoute la zone en dernier, le retrait permet d’annuler et de retrouver les repères et la consigne', async ({ browser, baseURL, page }) => {
  await withoutAreaGestures(page);
  const reader = await browser.newPage({ baseURL });
  try {
    const { outlinePath, scene, plan, before, order, summary, note, paragraph, frame } = await fixture(page, reader);
    const initial = await plan();
    await keyboardMenu(reader);
    await expect(await item(reader, toOutline)).toHaveCount(0);
    await reader.keyboard.press('Escape');
    const remote = await openPlan(reader);
    await expectOrder(remote, order);
    await expect(remote).toContainText(instruction);

    const surface = canvas(page);
    const point = object => surface.evaluate((node, obj) => ({
      x: node.clientWidth / 2 + obj.x + obj.w / 2, y: node.clientHeight / 2 + obj.y + obj.h / 2,
    }), object);
    // The first click folds the unused side panel while preserving the scene's screen position.
    const notePoint = await point(note);
    const paragraphPoint = await point(paragraph);
    await surface.click({ position: notePoint });
    await surface.click({ position: paragraphPoint, modifiers: ['Control'] });
    await surface.click({ position: paragraphPoint, button: 'right' });
    await expect(await item(page, zone)).toBeVisible();
    await (await item(page, toOutline)).click();
    const form = await preview(page);
    await expect(form).toContainText('2 objets');
    await expect(form).toContainText('Toutes les étapes actuelles resteront visibles.');
    await expect(form).not.toContainText(instruction);
    await confirm(form).click();
    await expect(form).toHaveCount(0);
    await expect(button(page, 'Couleur du fond de la zone')).toBeVisible();
    const grouped = await scene();
    const area = grouped.objects.find(object => object.text === title);
    // La marge du haut laisse la place du titre, à l’intérieur de la zone.
    expect(area).toMatchObject({ type: 'frame', x: -212, y: -132, w: 364, h: 212 });
    expect(grouped.objects).toHaveLength(before.objects.length + 1);
    for (const object of [note, paragraph]) {
      expect(grouped.objects.find(item => item.id === object.id)).toMatchObject({ ...object, frameParentId: area.id });
    }
    // Une note groupée garde son repère et sa consigne ; seule une zone incluse perd le sien.
    await expectOrder(remote, [summary, note, frame, area]);
    await expect(remote).toContainText(instruction);
    const readerActions = await openOutlineActions(remote, title);
    await expect(readerActions.getByRole('menuitem', { name: 'Copier le lien', exact: true })).toBeVisible();
    await expect(readerActions.getByRole('menuitem', { name: 'Retirer du plan', exact: true })).toHaveCount(0);
    await reader.keyboard.press('Escape');

    // The single-object command must still be idempotent on this already pinned area.
    const pinned = await plan();
    await surface.press('Shift+F10');
    const [repeated] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === outlinePath),
      item(page, toOutline).then(command => command.press('Enter')),
    ]);
    expect(repeated.status()).toBe(200);
    expect(await plan()).toEqual(pinned);

    const undo = button(page, 'Annuler (Ctrl+Z)');
    await undo.click();
    const conflict = page.locator('.toast').filter({ hasText: /Retirez la zone du plan de présentation avant d’annuler/ });
    await expect(conflict).toBeVisible();
    expect(await scene()).toEqual(grouped);
    expect(await plan()).toEqual(pinned);
    await button(conflict, 'Fermer').click();
    const panel = await openPlan(page);
    await chooseOutlineAction(panel, title, 'Retirer du plan');
    await expectOrder(panel, order);
    await expectOrder(remote, order);
    expect(await scene()).toEqual(grouped);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await undo.click();
    await expectOrder(remote, order);
    await expect(remote).toContainText(instruction);
    expect(await plan()).toEqual(initial);
    const detached = await scene();
    expect(detached.objects).toHaveLength(before.objects.length);
    for (const object of [note, paragraph]) {
      const current = detached.objects.find(item => item.id === object.id);
      expect(current).toMatchObject(object);
      expect(current.frameParentId ?? null).toBeNull();
    }
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(async () => (await scene()).objects.find(item => item.text === title)?.id).toEqual(expect.any(String));
    const restored = (await scene()).objects.find(item => item.text === title);
    expect(restored.id).not.toBe(area.id);
    await expectOrder(remote, order);
    expect((await plan()).steps.map(step => step.id)).toEqual(order.map(({ id }) => id));
  } finally { await reader.close(); }
});

test('Maj + F10 donne un aperçu de la zone et des repères concernés que l’on peut annuler sans écrire', async ({ page }) => {
  await withoutAreaGestures(page);
  const { scene, plan, before } = await fixture(page);
  const initial = await plan();
  const form = await previewAll(page);
  await expect(form).toContainText('4 objets');
  await expect(form).toContainText('pages indépendantes');
  await expect(form).toContainText('1 étape ne sera plus affichée séparément.');
  const region = form.getByRole('region', { name: 'Aperçu de la zone' });
  await expect(region).toContainText('714 unités');
  // Place du titre neuf, et du titre de « Séance », resté au-dessus de son bord.
  await expect(region).toContainText('234 unités');
  await page.setViewportSize({ width: 320, height: 650 });
  const confirm = button(form, 'Créer la zone et ajouter au plan');
  await expect(confirm).toBeVisible();
  expect(await confirm.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await form.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await button(form, 'Annuler').click();
  await expect(form).toHaveCount(0);
  expect(await scene()).toEqual(before);
  expect(await plan()).toEqual(initial);
});

test('une suppression pendant l’appui ne transforme pas le regroupement en ajout direct', async ({ page, browser, baseURL }) => {
  const peer = await browser.newPage({ baseURL });
  try {
    const { note, paragraph, outlinePath, scene, before, plan } = await fixture(page, peer, 'editor');
    const point = (tab, object) => canvas(tab).evaluate((node, obj) => ({
      x: node.clientWidth / 2 + obj.x + obj.w / 2, y: node.clientHeight / 2 + obj.y + obj.h / 2,
    }), object);
    await canvas(page).click({ position: await point(page, note) });
    await canvas(page).click({ position: await point(page, paragraph), modifiers: ['Control'] });
    await canvas(page).click({ position: await point(page, paragraph), button: 'right' });
    const writes = [];
    page.on('request', request => {
      if (request.method() === 'PATCH' && new URL(request.url()).pathname === outlinePath) writes.push(request.postDataJSON());
    });
    await (await item(page, toOutline)).focus();
    await page.keyboard.down('Space');
    await canvas(peer).click({ position: await point(peer, note) });
    await peer.keyboard.press('Delete');
    await expect.poll(async () => (await scene()).revision).toBe(before.revision + 1);
    // Le menu a suivi : il ne porte plus que sur un objet, dont il propose le lien.
    await expect(await item(page, 'Copier le lien')).toBeVisible();
    const changed = await plan();
    await page.keyboard.up('Space');
    await page.keyboard.press('Escape');
    await expect(actions(page)).toHaveCount(0);
    const panel = await openPlan(page);
    await expect(button(panel, 'Cadrer ' + paragraph.text)).toHaveCount(0);
    expect(writes).toEqual([]);
    expect(await plan()).toEqual(changed);
    expect((await scene()).revision).toBe(before.revision + 1);
  } finally { await peer.close(); }
});

test('le plan réordonné par un animateur rend l’aperçu caduc sans rattachement partiel', async ({ page, browser, baseURL }) => {
  await withoutAreaGestures(page);
  const peer = await browser.newPage({ baseURL });
  try {
    const { id, scene, plan, before, note, summary, frame } = await fixture(page, peer, 'editor');
    await facilitateByApi(page, id, peer);
    const form = await previewAll(page);
    const panel = await openPlan(peer);
    await chooseOutlineAction(panel, note.text, 'Monter');
    await expectOrder(panel, [note, summary, frame]);
    const changed = await plan();
    await confirm(form).click();
    await expect(form.getByRole('alert')).toContainText('Le plan ou la sélection a changé');
    await expect(confirm(form)).toHaveCount(0);
    expect(await scene()).toEqual(before);
    expect(await plan()).toEqual(changed);
  } finally { await peer.close(); }
});

test.describe('Confirmation interrompue', () => {
  // Allow Playwright to interrupt the HTTP response even after the offline worker takes control.
  test.use({ serviceWorkers: 'block' });

  test('après deux réponses perdues la même confirmation retrouve la zone et son unique repère', async ({ page }) => {
    await withoutAreaGestures(page);
    const { path, plan, scene, before, summary, note } = await fixture(page);
    const form = await previewAll(page);
    const requests = [];
    await page.route('**' + path + '/note-clusters', async route => {
      requests.push(route.request().postDataJSON());
      if (requests.length > 2) return route.continue();
      const response = await route.fetch();
      expect(response.status()).toBe(requests.length === 1 ? 201 : 200);
      await route.abort('failed');
    });
    await confirm(form).click();
    await expect(form.getByRole('alert')).toContainText('La confirmation n’a pas été reçue');
    expect(requests).toHaveLength(2);
    expect(requests[0]).toMatchObject({ parentArea: true, addToOutline: true, title, previewToken: expect.any(String) });
    const committed = await scene();
    const area = committed.objects.find(item => item.text === title);
    expect(committed.objects).toHaveLength(before.objects.length + 1);
    expect(area).toMatchObject({ type: 'frame', id: requests[0].requestId });
    const pinned = await plan();
    expect(pinned.steps).toMatchObject([{ id: summary.id }, { id: note.id }, { kind: 'frame', id: area.id }]);
    await confirm(form).press('Enter');
    await expect(form).toHaveCount(0);
    await expect(button(page, 'Couleur du fond de la zone')).toBeVisible();
    expect(requests).toEqual([requests[0], requests[0], requests[0]]);
    expect(await scene()).toEqual(committed);
    expect(await plan()).toEqual(pinned);
  });
});

test('K10 · au clic droit, la zone rejoint le plan aussitôt, sans fenêtre, et se nomme dans le plan', async ({ page }) => {
  const { scene, plan, before, note, paragraph, summary, frame } = await fixture(page);
  const point = object => canvas(page).evaluate((node, obj) => ({ x: node.clientWidth / 2 + obj.x + obj.w / 2, y: node.clientHeight / 2 + obj.y + obj.h / 2 }), object);
  const [first, second] = [await point(note), await point(paragraph)];
  await canvas(page).click({ position: first });
  await canvas(page).click({ position: second, modifiers: ['Control'] });
  await canvas(page).click({ position: second, button: 'right' });
  await (await item(page, toOutline)).click();
  const panel = presentationOutlinePanel(page);
  const field = panel.getByRole('textbox');
  await expect(field).toBeFocused();
  await expect(page.getByRole('dialog', { name: add, exact: true })).toHaveCount(0);
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('button', { name: 'Cadrer ' + title, exact: true })).toBeVisible();
  const { objects } = await scene();
  expect(objects).toHaveLength(before.objects.length + 1);
  const area = objects.find(({ id }) => !before.objects.some(object => object.id === id));
  expect(objects.filter(({ frameParentId }) => frameParentId === area.id).map(({ id }) => id).sort()).toEqual([note.id, paragraph.id].sort());
  expect((await plan()).steps.map(({ id }) => id)).toEqual([summary.id, note.id, frame.id, area.id]);
});

test('K10 · la zone rejoint le plan sans prendre le clavier à qui écrit déjà ailleurs', async ({ page }) => {
  // L’accord du serveur se fait attendre : la personne a le temps de commencer autre chose.
  let hold = false;
  const waiting = [];
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    server.onMessage(raw => { if (hold) waiting.push(() => socket.send(raw)); else socket.send(raw); });
  });
  const { plan, scene, before, note, paragraph, summary, frame } = await fixture(page);
  const point = object => canvas(page).evaluate((node, obj) => ({ x: node.clientWidth / 2 + obj.x + obj.w / 2, y: node.clientHeight / 2 + obj.y + obj.h / 2 }), object);
  const second = await point(paragraph);
  await canvas(page).click({ position: await point(note) });
  await canvas(page).click({ position: second, modifiers: ['Control'] });
  await canvas(page).click({ position: second, button: 'right' });
  const command = await item(page, toOutline);
  hold = true;
  await command.click();
  await canvas(page).dblclick({ position: { x: 640, y: 620 } });
  const field = page.getByTestId('canvas-text-editor');
  await expect(field).toBeFocused();
  await page.keyboard.type('Une idée');
  hold = false;
  for (const send of waiting.splice(0)) send();
  await expect.poll(async () => (await plan()).steps.length).toBe(4);
  await page.waitForTimeout(600);
  await expect(field).toBeFocused();
  await page.keyboard.type(' de plus');
  await expect(field).toHaveValue('Une idée de plus');
  await expect(presentationOutlinePanel(page)).toHaveCount(0);
  const area = (await scene()).objects.find(({ id, type }) => type === 'frame' && !before.objects.some(object => object.id === id));
  expect((await plan()).steps.map(({ id }) => id)).toEqual([summary.id, note.id, frame.id, area.id]);
});

test('K10 · autour d’objets déjà rangés dans une zone, la fenêtre reste et l’étape rejoint le plan', async ({ page }) => {
  await registerByApi(page, 'Anne Atelier');
  const area = { id: randomUUID(), type: 'frame', text: 'Atelier', x: -400, y: -250, w: 800, h: 500 };
  const inside = [-200, 60].map((x, index) => ({ id: randomUUID(), type: 'sticky', text: `Idée ${index + 1}`, x, y: -50, w: 120, h: 96, frameParentId: area.id }));
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Rangés', objects: [area, ...inside] } });
  expect(imported.status()).toBe(201);
  const { id } = (await imported.json()).board;
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  await load(page, id);
  const at = await canvas(page).evaluate(node => ({ x: node.clientWidth / 2, y: node.clientHeight / 2 }));
  await canvas(page).click({ position: { x: at.x - 140, y: at.y } });
  await canvas(page).click({ position: { x: at.x + 120, y: at.y }, modifiers: ['Shift'] });
  await canvas(page).click({ position: { x: at.x + 120, y: at.y }, button: 'right' });
  await expect(await contextCommand(actions(page), 'Plan, une étape par objet (2)', 'Ajouter à')).toBeVisible();
  // Une zone posée dans une autre n’est pas une étape : la fenêtre, elle, en fait une de premier niveau.
  await (await item(page, toOutline)).click();
  const form = await preview(page);
  await confirm(form).click();
  await expect(form).toHaveCount(0);
  await expectOrder(await openPlan(page), [{ text: title }]);
});

test('un serveur compatible avec la zone simple conserve ce geste seul sur une sélection multiple', async ({ page }) => {
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    server.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type !== 'snapshot') return socket.send(raw);
      delete message.parentAreaOutline;
      socket.send(JSON.stringify(message));
    });
  });
  await fixture(page);
  await keyboardMenu(page);
  await expect(await item(page, zone)).toBeVisible();
  await expect(await item(page, toOutline)).toHaveCount(0);
});
