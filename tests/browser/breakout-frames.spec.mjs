import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, grantByApi, openBoardSearch, openFacilitation, openWorkshopEntry, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const groupsLabel = 'Groupes d’atelier';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
/** Annonce posée sur le tableau, avec le bouton qui ouvre la fenêtre des groupes. */
const notice = (view, action) => view.locator('.board-attention', { has: view.getByRole('button', { name: action, exact: true }) });
async function expectNoGroups(view) {
  for (const action of ['Choisir un groupe', 'Changer de groupe']) await expect(notice(view, action)).toHaveCount(0);
  await expect(button(view, 'Animer')).toHaveCount(0);
  const menu = await showBoardOptionsGroup(view, 'Atelier');
  await expect(button(menu, 'Activités')).toBeVisible();
  await expect(button(menu, groupsLabel)).toHaveCount(0);
  await view.keyboard.press('Escape');
  await view.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
}
const groupsDialog = scope => scope.getByRole('dialog', { name: groupsLabel, exact: true });
const objectText = scope => scope.getByRole('complementary', { name: 'Propriétés', exact: true })
  .getByRole('textbox', { name: 'Texte', exact: true });

function observeBoard(page, livePath) {
  const states = [], errors = [];
  let scope;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== livePath) return;
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'snapshot') scope = message.draftScope;
      if (message.type === 'breakout-state') states.push(message.session);
      if (message.type === 'error' && message.code.startsWith('breakout_')) errors.push(message.code);
    });
  });
  return { states, errors, latest: () => states.at(-1), draftScope: () => scope };
}

async function exposeBoardSocket(page, livePath) {
  await page.addInitScript(path => {
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        if (new URL(this.url).pathname === path) window.breakoutTestSocket = this;
      }
    };
  }, livePath);
}

async function sendCommand(page, command) {
  await page.evaluate(command => window.breakoutTestSocket.send(JSON.stringify(command)), command);
}

async function zoom(page) {
  return Number((await page.locator('.zoom-percent').textContent()).match(/\d+/u)?.[0]);
}

async function drawRectangleAtViewportCenter(page, readBoard, frame) {
  const before = new Set((await readBoard()).objects.map(object => object.id));
  const canvas = page.getByTestId('board-canvas');
  const bounds = await canvas.boundingBox();
  expect(bounds).toBeTruthy();
  await armTool(page, 'r');
  await canvas.click({ position: { x: Math.floor(bounds.width / 2), y: Math.floor(bounds.height / 2) } });
  const newRectangle = async () => (await readBoard()).objects.find(object => object.type === 'rect' && !before.has(object.id));
  await expect.poll(async () => Boolean(await newRectangle())).toBe(true);
  const rectangle = await newRectangle();
  expect(rectangle.x).toBeGreaterThan(frame.x);
  expect(rectangle.y).toBeGreaterThan(frame.y);
  expect(rectangle.x + rectangle.w).toBeLessThan(frame.x + frame.w);
  expect(rectangle.y + rectangle.h).toBeLessThan(frame.y + frame.h);
}

test('breakout frames focus assigned editors but preserve navigation and keep assignments private', async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  const contexts = await Promise.all(Array.from({ length: 3 }, () => browser.newContext({ baseURL, reducedMotion: 'reduce' })));
  try {
    const [firstEditor, secondEditor, viewer] = await Promise.all(contexts.map(context => context.newPage()));
    const firstName = 'Léa Atelier';
    const secondName = 'Émile Atelier';
    const [, firstEmail, secondEmail, viewerEmail] = await Promise.all([
      registerByApi(page, 'Nora Animation'), registerByApi(firstEditor, firstName),
      registerByApi(secondEditor, secondName), registerByApi(viewer, 'Camille Lecture'),
    ]);
    const frames = [
      { id: randomUUID(), type: 'frame', x: 180, y: 240, w: 540, h: 400, text: 'Zone des idées' },
      { id: randomUUID(), type: 'frame', x: 27_000, y: 12_000, w: 2200, h: 1400, text: 'Zone des décisions' },
    ];
    const outside = { id: randomUUID(), type: 'sticky', x: 46_000, y: 700, w: 240, h: 140, text: 'Repère hors groupe' };
    const imported = await page.request.post('/api/boards/import', { data: {
      name: 'Atelier des priorités', objects: [...frames, outside],
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const firstUser = (await (await firstEditor.request.get('/api/auth/me')).json()).user;
    const secondUser = (await (await secondEditor.request.get('/api/auth/me')).json()).user;
    await Promise.all([
      grantByApi(page, board.id, firstEmail, 'editor'), grantByApi(page, board.id, secondEmail, 'editor'),
      grantByApi(page, board.id, viewerEmail, 'viewer'),
    ]);
    const path = `/api/boards/${board.id}`;
    const livePath = `${path}/live`;
    const relative = `/?board=${board.id}`;
    const [hostWire, firstWire, secondWire, viewerWire] = [page, firstEditor, secondEditor, viewer].map(view => observeBoard(view, livePath));
    await Promise.all([exposeBoardSocket(firstEditor, livePath), exposeBoardSocket(viewer, livePath)]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([page, firstEditor, secondEditor, viewer].map(async view => {
      await view.goto(relative);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));
    const readBoard = async () => {
      const response = await viewer.request.get(path);
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    await expect.poll(() => zoom(firstEditor)).toBeLessThan(20);
    await expectNoGroups(firstEditor);
    await expectNoGroups(viewer);

    await openFacilitation(page, groupsLabel);
    const host = groupsDialog(page);
    const start = button(host, 'Démarrer les groupes');
    await expect(start).toBeDisabled();
    for (const frame of frames) await host.getByRole('checkbox', { name: frame.text, exact: true }).check();
    await host.getByRole('textbox', { name: `Nom du groupe pour « ${frames[0].text} »`, exact: true }).fill('Idées');
    await host.getByRole('textbox', { name: `Nom du groupe pour « ${frames[1].text} »`, exact: true }).fill('Décisions');
    await host.getByRole('combobox', { name: `Groupe de ${firstName}`, exact: true }).selectOption(frames[0].id);
    await host.getByRole('combobox', { name: `Groupe de ${secondName}`, exact: true }).selectOption(frames[1].id);
    await expect(host.getByRole('combobox', { name: 'Groupe de Camille Lecture', exact: true })).toHaveCount(0);
    await start.click();
    await expect(button(host, 'Terminer les groupes')).toBeVisible();
    await expect.poll(() => firstWire.latest()?.frameId).toBe(frames[0].id);
    await expect.poll(() => secondWire.latest()?.frameId).toBe(frames[1].id);
    await expect.poll(() => zoom(firstEditor)).toBeGreaterThan(70);
    await expect.poll(() => zoom(secondEditor)).toBeGreaterThan(20);
    await expect.poll(() => zoom(secondEditor)).toBeLessThan(50);
    const session = hostWire.latest();
    expect(session.canControl).toBe(true);
    expect(session.assignments).toHaveLength(2);
    expect(session.assignments).toEqual(expect.arrayContaining([
      { userId: firstUser.id, frameId: frames[0].id }, { userId: secondUser.id, frameId: frames[1].id },
    ]));
    expect(session.rooms.map(room => room.count)).toEqual([1, 1]);

    await sendCommand(firstEditor, { type: 'breakout-stop', id: session.id, draftScope: firstWire.draftScope() });
    await sendCommand(viewer, { type: 'breakout-join', id: session.id, frameId: frames[0].id, draftScope: 'fixture-viewer' });
    await expect.poll(() => firstWire.errors).toContain('breakout_owner_required');
    await expect.poll(() => viewerWire.errors).toContain('breakout_forbidden');
    await expect(button(host, 'Terminer les groupes')).toBeVisible();
    await expectNoGroups(viewer);
    await expect(button(viewer, 'Sélection (V)')).toBeVisible();
    await expect(button(viewer, 'Formes et connecteurs')).toHaveCount(0);
    expect(viewerWire.states).toEqual([]);
    expect((await readBoard()).revision).toBe(0);

    const otherTab = await contexts[0].newPage();
    const tabWire = observeBoard(otherTab, livePath);
    await otherTab.goto(relative);
    await expect(otherTab.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => tabWire.latest()?.frameId).toBe(frames[0].id);
    await expect.poll(() => zoom(otherTab)).toBeGreaterThan(70);
    expect(tabWire.latest().rooms.map(room => room.count)).toEqual([1, 1]);

    // Chacun apprend sur le tableau dans quel groupe il est, et un clic suffit pour en changer.
    await expect(notice(secondEditor, 'Changer de groupe').getByRole('status')).toHaveText('Vous êtes dans « Décisions ».');
    await expect(notice(firstEditor, 'Changer de groupe').getByRole('status')).toHaveText('Vous êtes dans « Idées ».');
    await button(firstEditor, 'Changer de groupe').click();
    const firstDialog = groupsDialog(firstEditor);
    await expect(firstDialog.getByRole('status')).toHaveText('Vous êtes dans « Idées ».');
    await expect(button(firstDialog, 'Terminer les groupes')).toHaveCount(0);
    await expect(firstDialog.getByRole('combobox', { name: 'Éditeur connecté', exact: true })).toHaveCount(0);
    await button(firstDialog, 'Rejoindre Décisions').click();
    await expect(firstDialog).toHaveCount(0);
    await expect.poll(() => tabWire.latest()?.frameId).toBe(frames[1].id);
    await expect.poll(() => zoom(firstEditor)).toBeGreaterThan(20);
    await expect.poll(() => zoom(firstEditor)).toBeLessThan(50);
    await drawRectangleAtViewportCenter(firstEditor, readBoard, frames[1]);
    await expect.poll(() => hostWire.latest()?.rooms.map(room => room.count)).toEqual([0, 2]);

    // Fermée, l’annonce ne revient qu’au prochain changement de groupe.
    await expect(notice(firstEditor, 'Changer de groupe').getByRole('status')).toHaveText('Vous êtes dans « Décisions ».');
    await button(notice(firstEditor, 'Changer de groupe'), 'Fermer').click();
    await expect(notice(firstEditor, 'Changer de groupe')).toHaveCount(0);
    await button(firstEditor, 'Tout afficher (0)').click();
    await expect.poll(() => zoom(firstEditor)).toBeLessThan(20);
    await openBoardSearch(firstEditor);
    await firstEditor.getByRole('complementary', { name: 'Rechercher', exact: true })
      .getByRole('button', { name: /^Repère hors groupe/u }).click();
    const outsideText = 'Repère modifié hors groupe';
    await showObjectProperties(firstEditor);
    await objectText(firstEditor).fill(outsideText);
    await objectText(firstEditor).blur();
    await expect.poll(async () => (await readBoard()).objects.find(object => object.id === outside.id)?.text).toBe(outsideText);
    expect(firstWire.latest().frameId).toBe(frames[1].id);

    await openWorkshopEntry(firstEditor, groupsLabel);
    await expect(firstDialog.getByRole('status')).toHaveText('Vous êtes dans « Décisions ».');
    await button(firstDialog, 'Quitter mon groupe').click();
    await expect(firstDialog.getByRole('status')).toHaveText('Nora Animation a ouvert les groupes.');
    await expect.poll(() => tabWire.latest()?.frameId).toBeNull();
    await expect(notice(otherTab, 'Choisir un groupe').getByRole('status')).toHaveText('Nora Animation a ouvert les groupes.');
    await host.getByRole('combobox', { name: 'Éditeur connecté', exact: true }).selectOption(firstUser.id);
    await host.getByRole('combobox', { name: 'Groupe', exact: true }).selectOption(frames[0].id);
    await button(host, 'Appliquer').click();
    await expect(firstDialog).toHaveCount(0);
    await expect.poll(() => zoom(firstEditor)).toBeGreaterThan(70);
    await expect.poll(() => tabWire.latest()?.frameId).toBe(frames[0].id);

    for (const wire of [firstWire, secondWire, tabWire]) {
      expect(wire.states.length).toBeGreaterThan(0);
      expect(wire.states.filter(Boolean).every(state => !Object.hasOwn(state, 'assignments') && !Object.hasOwn(state, 'canControl'))).toBe(true);
    }
    // La personne qui anime garde sous les yeux que des groupes sont ouverts, et comment les terminer.
    await page.keyboard.press('Escape');
    await expect(host).toHaveCount(0);
    await expect(notice(page, 'Gérer les groupes').getByRole('status')).toHaveText('Les groupes d’atelier sont ouverts.');
    await button(page, 'Gérer les groupes').click();
    await button(host, 'Terminer les groupes').click();
    await expect(notice(page, 'Gérer les groupes')).toHaveCount(0);
    for (const [view, wire] of [[firstEditor, firstWire], [secondEditor, secondWire], [otherTab, tabWire]]) {
      await expect.poll(wire.latest).toBeNull();
      await expectNoGroups(view);
    }
    await expect(button(host, 'Démarrer les groupes')).toBeVisible();
    expect(viewerWire.states).toEqual([]);
    expect((await readBoard()).revision).toBe(2);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
