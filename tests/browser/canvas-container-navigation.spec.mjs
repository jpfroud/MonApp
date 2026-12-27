import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, expectBoardFocused, grantByApi, openBoardSearch, openFacilitation, registerByApi } from './support.mjs';
import { announced } from './announcement-support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const item = (type, text, x, y, w, h, fields = {}) => ({ id: randomUUID(), type, text, x, y, w, h, ...fields });

function watchBoard(page, path) {
  let view;
  let workshop;
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const command = JSON.parse(String(payload));
      if (command.type === 'view') view = command.view;
      if (command.type === 'op' || command.type.startsWith('op-')) writes.push(command.type);
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'breakout-state') workshop = message.session;
    });
  });
  return { view: () => view, workshop: () => workshop, writes };
}

test('enters nested frames and groups without moving objects or escaping the visible children', async ({ browser, baseURL, page: owner }) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(owner, 'Sacha Zones'), registerByApi(reader, 'Camille Groupes')]);
    const root = item('frame', 'Atelier Azur', -445, -185, 345, 280);
    const nested = item('frame', 'Discussion Quartz', -418, -149, 160, 140, { frameParentId: root.id, layer: 5 });
    const nestedNote = item('sticky', 'Idée imbriquée', -402, -101, 100, 72, { frameParentId: nested.id, layer: 100 });
    const first = item('sticky', 'Consigne Azur', -248, -113, 120, 71, { frameParentId: root.id, layer: -4 });
    const last = item('text', 'Conclusion Azur', -244, -6, 116, 46, { frameParentId: root.id, layer: 3 });
    const groupId = randomUUID();
    const groupFirst = item('sticky', 'Repère Indigo', 4, 56, 125, 86, { groupId, layer: -3 });
    const groupOrigin = item('rect', 'Repère Opale', 163, 62, 120, 78, { groupId, layer: 7 });
    const hidden = item('sticky', 'Repère invisible', 12, 208, 112, 80, { groupId, layer: -100, opacity: 0 });
    const distant = item('sticky', 'Repère hors limites', 786, 205, 128, 80, { groupId, layer: 140 });
    const ungrouped = item('sticky', 'Repère indépendant', 331, -106, 122, 80, { layer: 120 });
    const objects = [root, nested, nestedNote, first, last, groupFirst, groupOrigin, hidden, distant, ungrouped];
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Navigation des conteneurs', objects } });
    expect(imported.status()).toBe(201);
    const { board: { id } } = await imported.json();
    const path = '/api/boards/' + id;
    const url = '/?board=' + id;
    await grantByApi(owner, id, readerEmail, 'viewer');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const initial = await owner.request.get(path);
    expect(initial.status()).toBe(200);
    const { draftScope } = await initial.json();
    const bounded = await owner.request.patch(path + '/appearance/canvas-bounds', {
      headers: { 'X-Canevif-Account': user.id },
      data: { draftScope, expectedVersion: 0, bounds: { width: 1120, height: 900 } },
    });
    expect(bounded.status()).toBe(200);
    expect((await owner.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    const boardScene = async () => {
      const response = await owner.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects: persisted } = await response.json();
      return { revision, objects: persisted };
    };
    const before = await boardScene();
    const editing = watchBoard(owner, path);
    const reading = watchBoard(reader, path);
    await owner.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([owner.goto(url), reader.goto(url)]);
    await Promise.all([owner, reader].map(page => expect(page.locator('#connection-status')).toContainText('En direct')));
    await expect.poll(editing.view).toBeTruthy();
    await expect.poll(reading.view).toBeTruthy();

    function surface(page) {
      const canvas = page.getByTestId('board-canvas');
      const plan = page.getByRole('complementary', { name: 'Rechercher', exact: true });
      const announce = page.getByTestId('canvas-object-announcement');
      const labels = { frame: 'Zone', sticky: 'Post-it', text: 'Texte', rect: 'Rectangle arrondi' };
      const row = object => plan.getByRole('button', { name: new RegExp('^' + object.text + ' ' + (object.type === 'sticky' ? 'Post-it' : labels[object.type]) + '(?:$| )', 'u') });
      async function selected(object) {
        await canvas.press('Alt+KeyD');
        await expect(announce).toHaveText(announced(labels[object.type], object.text));
        await expectBoardFocused(page);
      }
      return { canvas, announce, selected,
        async choose(object) {
          if (!await plan.isVisible()) await openBoardSearch(page);
          await row(object).click();
          await selected(object);
        },
        async contextAction(label) {
          await canvas.press('Control+Enter');
          const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
          const action = await contextCommand(menu, label);
          await expect(action).toBeVisible();
          return action;
        },
      };
    }

    const editor = surface(owner);
    await editor.choose(root);
    const zoomBeforeFrame = editing.view().zoom;
    await editor.contextAction('Entrer dans la zone');
    await owner.keyboard.press('Escape');
    await owner.keyboard.press('Escape');
    await expect(owner.getByRole('menu', { name: 'Actions de la sélection', exact: true })).toHaveCount(0);
    await editor.canvas.press('Alt+KeyH');
    await expect(editor.announce).toHaveText('Dans la zone « Atelier Azur ».');
    await editor.selected(nested);
    await expect.poll(() => editing.view().zoom).toBeGreaterThan(zoomBeforeFrame);
    const frameSteps = [['Alt+ArrowRight', first], ['Alt+End', last], ['Alt+ArrowRight', nested],
      ['Alt+Home', nested]];
    for (const [shortcut, expected] of frameSteps) {
      await editor.canvas.press(shortcut);
      await editor.selected(expected);
    }
    // Un type choisi ne garde que ses objets, à ce niveau, sans bouger la sélection.
    await editor.canvas.press('Alt+ArrowDown');
    await expect(editor.announce).toHaveText(/^Post-it, \d+ objets?\./u);
    await editor.selected(nested);
    await editor.canvas.press('Alt+ArrowRight');
    await editor.selected(first);
    await editor.canvas.press('Escape');
    await expect(editor.announce).toHaveText('Tous les objets.');
    await editor.canvas.press('Alt+Home');
    await editor.selected(nested);
    await editor.canvas.press('Alt+KeyH');
    await expect(editor.announce).toHaveText('Dans la zone « Discussion Quartz ».');
    await editor.selected(nestedNote);
    await editor.canvas.press('Alt+Shift+KeyH');
    await expect(editor.announce).toHaveText('Retour au niveau précédent.');
    await editor.selected(nested);
    const exitFrame = await editor.contextAction('Sortir du conteneur');
    await exitFrame.press('Enter');
    await expect(editor.announce).toHaveText('Retour au niveau précédent.');
    await editor.selected(root);

    const viewer = surface(reader);
    await viewer.choose(groupOrigin);
    const enterGroup = await viewer.contextAction('Entrer dans le groupe');
    await enterGroup.press('Enter');
    await expect(viewer.announce).toHaveText('Dans le groupe de 2 objets visibles.');
    await viewer.selected(groupFirst);
    const groupSteps = [['Alt+End', groupOrigin], ['Alt+ArrowRight', groupFirst]];
    for (const [shortcut, expected] of groupSteps) {
      await viewer.canvas.press(shortcut);
      await viewer.selected(expected);
    }
    await viewer.canvas.press('Alt+Shift+KeyH');
    await expect(viewer.announce).toHaveText('Retour au niveau précédent.');
    await viewer.selected(groupOrigin);
    await viewer.canvas.press('Alt+End');
    await viewer.selected(ungrouped);
    expect(await boardScene()).toEqual(before);
    expect(editing.writes).toEqual([]);
    expect(reading.writes).toEqual([]);
  } finally { await readerContext.close(); }
});

test('switches reading between layers, position and creation without changing the table', async ({ page }) => {
  await registerByApi(page, 'Camille Lecture');
  const firstCreated = item('sticky', 'Première idée saisie', 110, -20, 75, 38, { layer: 4 });
  const topRight = item('sticky', 'Idée en haut à droite', 80, -110, 75, 38, { layer: 5 });
  const topLeft = item('sticky', 'Idée en haut à gauche', -100, -110, 75, 38, { layer: 9 });
  const firstLayer = item('sticky', 'Idée sur le premier calque', -100, 90, 75, 38, { layer: -8 });
  const hidden = item('sticky', 'Idée masquée', -150, -245, 75, 38, { layer: -10, opacity: 0 });
  const imported = await page.request.post('/api/boards/import', { data: {
    name: 'Ordre de lecture', objects: [firstCreated, topRight, topLeft, firstLayer, hidden],
  } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = '/api/boards/' + id;
  const before = await (await page.request.get(path)).json();
  const activity = watchBoard(page, path);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const announcement = page.getByTestId('canvas-object-announcement');
  async function checkSelection(shortcut, target) {
    await canvas.press(shortcut);
    await canvas.press('Alt+KeyD');
    await expect(announcement).toHaveText(announced('Post-it', target.text));
    await expect(canvas).toBeFocused();
  }
  await checkSelection('Alt+Home', firstLayer);

  await canvas.press('Alt+KeyR');
  await expect(announcement).toHaveText('Ordre de lecture par position.');
  await checkSelection('Alt+Home', topLeft);
  await checkSelection('Alt+ArrowRight', topRight);
  await checkSelection('Alt+End', firstLayer);

  await canvas.press('Alt+KeyR');
  await expect(announcement).toHaveText('Ordre de lecture par création.');
  await checkSelection('Alt+Home', firstCreated);
  await checkSelection('Alt+ArrowRight', topRight);
  await checkSelection('Alt+End', firstLayer);

  await canvas.press('Alt+KeyR');
  await expect(announcement).toHaveText('Ordre de lecture par calque.');
  await checkSelection('Alt+Home', firstLayer);
  const after = await (await page.request.get(path)).json();
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
  expect(activity.writes).toEqual([]);
});

test('flat and per-level navigation preserve the reading order for a reader on a bounded board', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Sacha Niveau'), registerByApi(reader, 'Camille Niveau')]);
    const frame = item('frame', 'Zone de préparation', -455, -182, 348, 280);
    const childFrame = item('frame', 'Petite zone', -421, -145, 161, 130, { frameParentId: frame.id, layer: 5 });
    const insideChild = item('sticky', 'Idée au deuxième niveau', -408, -110, 115, 77, { frameParentId: childFrame.id, layer: 100 });
    const onFirstLevel = item('sticky', 'Idée du premier niveau', -248, -106, 113, 62, { frameParentId: frame.id, layer: -4 });
    const groupId = randomUUID();
    const groupFirstLayer = item('sticky', 'Premier post-it du groupe', -4, 86, 122, 76, { groupId, layer: -3 });
    const groupFirstPosition = item('sticky', 'Post-it du groupe en haut', 158, 36, 119, 72, { groupId, layer: 20 });
    const hidden = item('sticky', 'Groupe masqué', 37, 220, 112, 80, { groupId, layer: 101, opacity: 0 });
    const outside = item('sticky', 'Groupe hors des limites', 786, 205, 128, 80, { groupId, layer: 999 });
    const loose = item('sticky', 'Post-it indépendant', 331, -103, 120, 76, { layer: 80 });
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Parcours par niveau', objects: [frame, childFrame,
      insideChild, onFirstLevel, groupFirstLayer, groupFirstPosition, hidden, outside, loose] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(owner, board.id, email, 'viewer');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    async function scene() {
      const { revision, draftScope, objects } = await (await owner.request.get(path)).json();
      return { revision, draftScope, objects };
    }
    const { draftScope } = await scene();
    const bounded = await owner.request.patch(path + '/appearance/canvas-bounds', { headers: { 'X-Canevif-Account': user.id },
      data: { draftScope, expectedVersion: 0, bounds: { width: 1120, height: 900 } } });
    expect(bounded.status()).toBe(200);
    const before = await scene();
    const activity = watchBoard(reader, path);
    await reader.goto('/?board=' + board.id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const canvas = reader.getByTestId('board-canvas');
    const announcement = reader.getByTestId('canvas-object-announcement');
    async function selected(shortcut, target) {
      for (const key of shortcut ? [shortcut, 'Alt+KeyD'] : ['Alt+KeyD']) await canvas.press(key);
      await expect(announcement).toHaveText(announced(target.type === 'frame' ? 'Zone' : 'Post-it', target.text));
      await expect(canvas).toBeFocused();
    }

    await selected('Alt+End', insideChild);
    await canvas.press('Alt+KeyN');
    await expect(announcement).toHaveText('Navigation par niveau.');
    await selected(undefined, insideChild);
    await selected('Alt+ArrowRight', groupFirstLayer);
    await selected('Alt+ArrowRight', loose);
    await selected('Alt+Home', frame);
    await canvas.press('Alt+KeyH');
    await expect(announcement).toHaveText('Dans la zone « Zone de préparation ».');
    await selected(undefined, childFrame);
    await selected('Alt+ArrowRight', onFirstLevel);
    await selected('Alt+ArrowRight', childFrame);
    await canvas.press('Alt+KeyH');
    await selected(undefined, insideChild);
    await canvas.press('Alt+Shift+KeyH');
    await selected(undefined, childFrame);
    await canvas.press('Alt+Shift+KeyH');
    await selected(undefined, frame);
    await selected('Alt+ArrowRight', groupFirstLayer);
    await canvas.press('Alt+KeyH');
    await expect(announcement).toHaveText('Dans le groupe de 2 objets visibles.');
    await selected('Alt+End', groupFirstPosition);
    await canvas.press('Alt+Shift+KeyH');
    await selected(undefined, groupFirstLayer);

    await canvas.press('Alt+KeyR');
    await expect(announcement).toHaveText('Ordre de lecture par position.');
    await selected('Alt+ArrowLeft', loose);
    await selected('Alt+ArrowRight', groupFirstPosition);
    await canvas.press('Alt+KeyN');
    await expect(announcement).toHaveText('Navigation à plat.');
    await selected('Alt+ArrowRight', groupFirstLayer);
    expect(await scene()).toEqual(before);
    expect(activity.writes).toEqual([]);
  } finally { await context.close(); }
});

test('per-level navigation exposes visible descendants through a hidden frame inside a locked workshop', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const member = await context.newPage();
    const memberName = 'Noa Atelier Niveau';
    const [, email] = await Promise.all([registerByApi(owner, 'Nora Animation Niveau'), registerByApi(member, memberName)]);
    const frame = item('frame', 'Groupe des retours', 140, 180, 600, 440);
    const otherFrame = item('frame', 'Autre groupe', 950, 210, 510, 440);
    const child = item('frame', 'Zone de synthèse', 185, 220, 251, 198, { frameParentId: frame.id });
    const hiddenFrame = item('frame', 'Sous-zone masqué', 192, 230, 215, 164, { frameParentId: child.id, opacity: 0 });
    const groupId = randomUUID();
    const promoted = item('sticky', 'Post-it de synthèse', 205, 245, 145, 52, { frameParentId: hiddenFrame.id, groupId, layer: 51 });
    const second = item('sticky', 'Autre post-it de synthèse', 205, 310, 142, 58, { frameParentId: hiddenFrame.id, groupId, layer: 99 });
    const hidden = item('sticky', 'Post-it invisible', 205, 374, 122, 18, { frameParentId: hiddenFrame.id, groupId, opacity: 0, layer: 101 });
    const direct = item('sticky', 'Post-it du groupe', 530, 290, 143, 82, { frameParentId: frame.id, groupId, layer: 40 });
    const outside = item('sticky', 'Post-it extérieur', 980, 280, 134, 83, { frameParentId: otherFrame.id, layer: 999 });
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Atelier borné',
      objects: [frame, otherFrame, child, hiddenFrame, promoted, second, hidden, direct, outside] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(owner, board.id, email, 'editor');
    const activity = watchBoard(member, path);
    const url = '/?board=' + board.id;
    await Promise.all([owner.goto(url), member.goto(url)]);
    await Promise.all([owner, member].map(page => expect(page.locator('#connection-status')).toContainText('En direct')));
    await openFacilitation(owner, 'Groupes d’atelier');
    const settings = owner.getByRole('dialog', { name: 'Groupes d’atelier' });
    for (const room of [frame, otherFrame]) await settings.getByRole('checkbox', { name: room.text, exact: true }).check();
    await settings.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe' }).check();
    await settings.getByRole('combobox', { name: `Groupe de ${memberName}` }).selectOption(frame.id);
    await button(settings, 'Démarrer les groupes').click();
    await expect.poll(activity.workshop).toMatchObject({ frameId: frame.id, lockNavigation: true });

    const canvas = member.getByTestId('board-canvas');
    const announcement = member.getByTestId('canvas-object-announcement');
    await canvas.press('Alt+KeyN');
    await expect(announcement).toHaveText('Navigation par niveau.');
    for (const [key, expected] of [['Alt+Home', announced('Zone', 'Zone de synthèse')], ['Alt+End', announced('Post-it', 'Post-it du groupe')],
      ['Alt+ArrowRight', announced('Zone', 'Zone de synthèse')]]) {
      await canvas.press(key);
      await canvas.press('Alt+KeyD');
      await expect(announcement).toHaveText(expected);
    }
    await canvas.press('Alt+KeyH');
    await expect(announcement).toHaveText('Dans la zone « Zone de synthèse ».');
    await canvas.press('Alt+KeyD');
    await expect(announcement).toHaveText(announced('Post-it', 'Post-it de synthèse'));
    await canvas.press('Alt+KeyH');
    await expect(announcement).toHaveText('Dans le groupe de 2 objets visibles.');
    await canvas.press('Alt+End');
    await canvas.press('Alt+KeyD');
    await expect(announcement).toHaveText(announced('Post-it', 'Autre post-it de synthèse'));
    await canvas.press('Alt+Shift+KeyH');
    await expect(announcement).toHaveText('Retour au niveau précédent.');
    await canvas.press('Alt+Shift+KeyH');
    await expect(announcement).toHaveText('Retour au niveau précédent.');
    await canvas.press('Alt+KeyN');
    await expect(announcement).toHaveText('Navigation à plat.');
    await canvas.press('Alt+KeyH');
    await canvas.press('Alt+KeyD');
    await expect(announcement).toHaveText(announced('Zone', 'Zone de synthèse'));
    await canvas.press('Alt+End');
    await canvas.press('Alt+KeyD');
    await expect(announcement).toHaveText(announced('Post-it', 'Autre post-it de synthèse'));
    expect((await (await owner.request.get(path)).json()).revision).toBe(0);
    expect(activity.writes).toEqual([]);
  } finally { await context.close(); }
});
