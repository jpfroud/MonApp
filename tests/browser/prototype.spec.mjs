import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';
import { connectBoard } from '../product/support.mjs';

const dialogName = 'Prototype du tableau';
const button = (view, name) => view.getByRole('button', { name, exact: true });
const player = view => view.getByRole('dialog', { name: dialogName, exact: true })
  .getByRole('region', { name: 'Lecteur du prototype', exact: true });
const screenSelect = view => view.getByRole('combobox', { name: 'Écran du prototype', exact: true });

async function snapshot(view, boardId) {
  const response = await view.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

async function actualScreen(view, frame) {
  await expect(screenSelect(view)).toHaveValue(frame.id);
  await expect(view.getByRole('heading', { name: frame.text, exact: true })).toBeVisible();
  const image = view.getByRole('img', { name: `Aperçu de l’écran ${frame.text}`, exact: true });
  await expect(image).toHaveAttribute('src', /^blob:/u);
  await expect.poll(() => image.evaluate(el => [el.naturalWidth, el.naturalHeight])).toEqual([frame.w * 2, frame.h * 2]);
  return image;
}

test('a board owner authors a prototype link and readers navigate without changing the board', async ({ page, browser, baseURL }) => {
  const [readerContext, strangerContext] = await Promise.all([
    browser.newContext({ baseURL, reducedMotion: 'reduce' }), browser.newContext({ baseURL }),
  ]);
  try {
    const [reader, stranger] = await Promise.all([readerContext.newPage(), strangerContext.newPage()]);
    const [, email] = await Promise.all([
      registerByApi(page, 'Noa Maquette'), registerByApi(reader, 'Lou Lecture'), registerByApi(stranger, 'Alix Hors tableau'),
    ]);
    const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 400, h: 200, text: 'Accueil du parcours' };
    const last = { id: randomUUID(), type: 'frame', x: 550, y: 0, w: 300, h: 180, text: 'Confirmation' };
    const control = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: 50, y: 50, w: 100, h: 70,
      frameParentId: first.id, text: 'Continuer <b>', fill: '#10c26f' };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Parcours de recette', objects: [first, last, control] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    const before = await snapshot(page, board.id);
    const location = `/?board=${board.id}`;
    const linkedObject = `${location}#object=${control.id}`;

    await page.goto(linkedObject);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const target = page.getByRole('combobox', { name: 'Écran cible du prototype', exact: true });
    await expect(target).toHaveValue('');
    await expect(target.locator('option').filter({ hasText: last.text })).toHaveAttribute('value', last.id);
    await target.selectOption(last.id);
    const expected = { revision: before.revision + 1,
      objects: before.objects.map(object => object.id === control.id ? { ...object, prototypeTargetId: last.id } : object),
    };
    await expect.poll(() => snapshot(page, board.id)).toEqual(expected);

    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Prévisualiser le prototype').click();
    await actualScreen(player(page), first);

    const deepLink = `${location}#prototype=${last.id}`;
    await Promise.all([reader.goto(deepLink), stranger.goto(deepLink)]);
    const readPlayer = player(reader);
    await actualScreen(readPlayer, last);
    const previous = button(readPlayer, 'Écran précédent');
    await expect(previous).toBeDisabled();
    await screenSelect(readPlayer).selectOption(first.id);
    const image = await actualScreen(readPlayer, first);
    const overlay = readPlayer.locator('.prototype-player__screen');
    const hotspot = button(overlay, control.text);
    await expect(hotspot).toBeVisible();
    const placement = await hotspot.evaluate(element => {
      const box = element.getBoundingClientRect();
      const container = element.parentElement.getBoundingClientRect();
      return [(box.left - container.left) / container.width * 100, (box.top - container.top) / container.height * 100,
        box.width / container.width * 100, box.height / container.height * 100];
    });
    for (const [index, value] of [12.5, 25, 25, 35].entries()) expect(placement[index]).toBeCloseTo(value, 1);
    // A broad color range allows the JPEG encoder used by each browser to vary.
    const painted = await image.evaluate(element => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      context.drawImage(element, element.naturalWidth / 4, element.naturalHeight / 2, 1, 1, 0, 0, 1, 1);
      const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
      return red < 65 && green > 145 && blue < 155 && alpha === 255;
    });
    expect(painted).toBe(true);
    await hotspot.click();
    await actualScreen(readPlayer, last);
    await previous.click();
    await actualScreen(readPlayer, first);

    await reader.goto(linkedObject);
    const readProperties = reader.getByRole('group', { name: 'Interaction du prototype', exact: true });
    await expect(readProperties.getByText(last.text, { exact: true })).toBeVisible();
    await expect(reader.getByRole('combobox', { name: 'Écran cible du prototype', exact: true })).toHaveCount(0);
    await expect(stranger.getByRole('alert').filter({ hasText: 'Tableau introuvable.' })).toBeVisible();
    await expect(player(stranger)).toHaveCount(0);
    expect((await stranger.request.get(`/api/boards/${board.id}`)).status()).toBe(404);
    expect(await snapshot(page, board.id)).toEqual(expected);
  } finally {
    await Promise.all([readerContext.close(), strangerContext.close()]);
  }
});

test('dragging a prototype link on the canvas saves only its destination and supports cancellation and undo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Noa Liaison');
  const first = { id: randomUUID(), type: 'frame', x: -380, y: -170, w: 340, h: 280, text: 'Départ du prototype' };
  const last = { id: randomUUID(), type: 'frame', x: 25, y: -170, w: 320, h: 280, layer: 5, text: 'Écran de confirmation' };
  const behind = { id: randomUUID(), type: 'frame', x: 135, y: -90, w: 140, h: 130, layer: 2, text: 'Cadre arrière plus petit' };
  const control = { id: randomUUID(), type: 'rect', x: -310, y: -65, w: 130, h: 62, text: 'Continuer', frameParentId: first.id };
  const imported = await page.request.post('/api/boards/import', {
    data: { name: 'Liaison visuelle', objects: [first, last, control, behind] },
  });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const view = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: view })).status()).toBe(200);
  let liveView;
  const sent = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${board.id}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'view') liveView = message.view;
      if (message.type === 'op' || message.type === 'op-batch') sent.push(message);
    });
  });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => liveView).toEqual(view);

  const canvas = page.getByTestId('board-canvas');
  async function point(object) {
    return canvas.evaluate((surface, { object, view }) => {
      const rect = surface.getBoundingClientRect();
      return {
        x: rect.left + surface.clientWidth / 2 + (object.x + object.w / 2 - view.x) * view.zoom,
        y: rect.top + surface.clientHeight / 2 + (object.y + object.h / 2 - view.y) * view.zoom,
      };
    }, { object, view });
  }
  const source = await point(control);
  await page.mouse.click(source.x, source.y);
  const properties = page.getByRole('group', { name: 'Interaction du prototype', exact: true });
  const choose = properties.getByRole('combobox', { name: 'Écran cible du prototype', exact: true });
  const arm = button(properties, 'Relier sur le canevas');
  const cancel = button(properties, 'Annuler la liaison');
  const changedNotice = page.getByText('Le contrôle ou l’écran a changé. Relancez la liaison.', { exact: true });
  await expect(choose).toHaveValue('');
  const initial = await snapshot(page, board.id);

  async function beginDrag(destination = last) {
    await arm.click();
    await expect(cancel).toBeVisible();
    const [from, to] = await Promise.all([point(control), point(destination)]);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
  }

  await beginDrag();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(cancel).toHaveCount(0);
  await expect(changedNotice).toHaveCount(0);
  expect(await snapshot(page, board.id)).toEqual(initial);
  expect(sent).toHaveLength(0);

  const origin = new URL(page.url()).origin;
  const session = (await page.context().cookies(origin)).find(cookie => cookie.name === 'monapp_session');
  expect(Boolean(session)).toBe(true);
  const peer = connectBoard(origin, board.id, `monapp_session=${session.value}`);
  try {
    await peer.open;
    const { draftScope } = await peer.next(message => message.type === 'snapshot');
    await beginDrag();
    last.text = 'Confirmation actualisée';
    const op = { id: randomUUID(), kind: 'update', objectId: last.id, patch: { text: last.text } };
    peer.send({ type: 'op', op, draftScope });
    const committed = await peer.next(message => message.op?.id === op.id || message.opId === op.id);
    expect(committed).toMatchObject({ type: 'op', revision: initial.revision + 1, op });
    await expect(choose.locator('option').filter({ hasText: last.text })).toHaveCount(1);
    await page.mouse.up();
    await expect(cancel).toHaveCount(0);
    await expect(changedNotice).toBeVisible();
    await expect(choose).toHaveValue('');
    expect(sent).toHaveLength(0);
  } finally { await peer.close(); }

  const before = await snapshot(page, board.id);
  expect(before).toEqual({ revision: initial.revision + 1,
    objects: initial.objects.map(object => object.id === last.id ? { ...object, text: last.text } : object) });

  await beginDrag();
  expect(await snapshot(page, board.id)).toEqual(before);
  await page.mouse.up();
  await expect(cancel).toHaveCount(0);
  await expect(choose).toHaveValue(last.id);
  const updated = before.objects.map(object => object.id === control.id ? { ...object, prototypeTargetId: last.id } : object);
  await expect.poll(() => snapshot(page, board.id)).toEqual({ revision: before.revision + 1, objects: updated });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ type: 'op', op: { objectId: control.id, patch: { prototypeTargetId: last.id }, expectedPrototypeTargetId: null } });
  expect(liveView).toEqual(view);

  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Vues et présentation');
  await button(page, 'Prévisualiser le prototype').click();
  await actualScreen(player(page), first);
  await button(player(page).locator('.prototype-player__screen'), control.text).click();
  await actualScreen(player(page), last);
  await page.keyboard.press('Escape');
  await expect(player(page)).toHaveCount(0);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await snapshot(page, board.id)).objects.find(object => object.id === control.id)?.prototypeTargetId).toBeNull();
  await expect.poll(async () => (await snapshot(page, board.id)).revision).toBe(before.revision + 2);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(() => snapshot(page, board.id)).toEqual({ revision: before.revision + 3, objects: updated });

  await beginDrag(first);
  await page.mouse.up();
  await expect(choose).toHaveValue(first.id);
  await expect.poll(() => snapshot(page, board.id)).toEqual({ revision: before.revision + 4,
    objects: updated.map(object => object.id === control.id ? { ...object, prototypeTargetId: first.id } : object) });
});
