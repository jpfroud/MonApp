import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

async function openSelection(page) {
  await page.setViewportSize({ width: 1300, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Taille de texte');
  const first = { id: randomUUID(), type: 'sticky', text: 'Première idée', x: -250, y: -79, w: 138, h: 96,
    color: '#bde9e1', fontWeight: 'bold', stickySketch: [[[200, 300], [750, 300]]] };
  const second = { ...first, id: randomUUID(), text: 'Deuxième idée', x: -28, color: '#cbdcfa', fill: '#f5c8d3', fontSize: 22,
    fontWeight: 'normal', fontStyle: 'italic', textAlign: 'left' };
  const created = await page.request.post('/api/boards/import', {
    data: { name: 'Taille du texte de plusieurs post-it', objects: [first, second] },
  });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  const path = '/api/boards/' + id;
  const startView = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(path + '/start-view', { data: startView })).status()).toBe(200);

  async function scene() {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, objects };
  }

  let view;
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') view = message.view;
      if (message.type.startsWith('op')) writes.push(message);
    });
  });
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view).toMatchObject(startView);
  const plan = page.getByRole('complementary', { name: 'Rechercher', exact: true });
  await expect(plan).toHaveCount(0);

  const before = await scene();
  const canvas = page.getByTestId('board-canvas');
  async function pick(object, add = false) {
    const box = await canvas.boundingBox();
    const position = {
      x: box.width / 2 + (object.x + object.w / 2 - view.x) * view.zoom,
      y: box.height / 2 + (object.y + object.h / 2 - view.y) * view.zoom,
    };
    await canvas.click({ position, modifiers: add ? ['Shift'] : [] });
  }

  const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const size = toolbar.getByRole('spinbutton', { name: 'Taille du texte des post-it sélectionnés', exact: true });
  // « Auto » est le premier choix de la liste des tailles.
  const auto = toolbar.getByRole('menuitemradio', { name: 'Ajuster automatiquement la taille du texte', exact: true });
  async function expectAuto(checked) {
    await size.click();
    await expect(auto).toHaveAttribute('aria-checked', String(checked));
    await page.keyboard.press('Escape');
    await expect(auto).toHaveCount(0);
  }
  const undo = button(page, 'Annuler (Ctrl+Z)');
  return { pick, first, second, before, undo, canvas, scene, toolbar, size, auto, expectAuto, writes };
}

test('sticky typography reports mixed styles, aligns text separately and undoes the entire selection', async ({ page }) => {
  const { pick, first, second, before, undo, canvas, scene, toolbar, writes } = await openSelection(page);
  await pick(first);
  await pick(second, true);
  const bold = button(toolbar, 'Gras');
  const format = button(toolbar, 'Format du texte');
  const italic = button(toolbar.getByRole('group', { name: 'Format du texte', exact: true }), 'Italique');
  const align = button(toolbar, 'Alignement du texte');
  const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
  const menu = page.getByRole('menu', { name: 'Alignement du texte', exact: true });
  const option = name => menu.getByRole('menuitemradio', { name, exact: true });
  const expected = (delta, patch = {}) => ({ revision: before.revision + delta,
    objects: before.objects.map(source => ({ ...source, ...patch })) });
  await expect(bold).toHaveAttribute('aria-pressed', 'mixed');
  await format.press('Enter');
  await expect(italic).toHaveAttribute('aria-pressed', 'mixed');
  await page.keyboard.press('Escape');
  await expect(format).toBeFocused();
  await bold.press('Enter');
  await expect.poll(scene).toEqual(expected(2, { fontWeight: 'bold' }));
  await expect(bold).toHaveAttribute('aria-pressed', 'true');
  await bold.click();
  await expect.poll(scene).toEqual(expected(4, { fontWeight: 'normal' }));
  await expect(bold).toHaveAttribute('aria-pressed', 'false');
  await undo.click();
  await expect.poll(scene).toEqual(expected(6, { fontWeight: 'bold' }));
  await undo.click();
  await expect.poll(scene).toEqual(expected(8));
  await expect(bold).toHaveAttribute('aria-pressed', 'mixed');
  await format.click();
  await italic.click();
  await expect.poll(scene).toEqual(expected(10, { fontStyle: 'italic' }));
  await undo.click();
  await expect.poll(scene).toEqual(expected(12));
  await redo.click();
  await expect.poll(scene).toEqual(expected(14, { fontStyle: 'italic' }));
  await align.click();
  await expect(menu.getByRole('menuitemradio')).toHaveCount(3);
  await expect(menu.getByRole('menuitemradio', { checked: true })).toHaveCount(0);
  await option('Aligner le texte à droite').press('Enter');
  await expect.poll(scene).toEqual(expected(16, { fontStyle: 'italic', textAlign: 'right' }));
  await expect(align).toBeFocused();
  await align.press('Enter');
  await expect(option('Aligner le texte à droite')).toHaveAttribute('aria-checked', 'true');
  // Le choix déjà en place ne réécrit rien.
  await option('Aligner le texte à droite').click();
  await undo.click();
  await expect.poll(scene).toEqual(expected(18, { fontStyle: 'italic' }));
  expect(writes).toHaveLength(9);
  for (const packet of writes) {
    expect(packet.type).toBe('op-batch');
    expect(packet.operations).toHaveLength(2);
    expect(new Set(packet.operations.map(op => op.expectedFrameLayout.stickyTypography.field)).size).toBe(1);
  }
});

test('a remote style change during a pointer press cannot reverse the intended batch', async ({ page }) => {
  const { pick, first, second, before, canvas, scene, toolbar, writes } = await openSelection(page);
  await pick(first);
  await pick(second, true);
  const bold = button(toolbar, 'Gras');
  await expect(bold).toHaveAttribute('aria-pressed', 'mixed');
  const other = await page.context().newPage();
  try {
    await other.goto(page.url());
    await expect(other.locator('#connection-status')).toContainText('En direct');
    const plan = other.getByRole('complementary', { name: 'Rechercher', exact: true });
    if (await plan.isVisible()) await button(plan, 'Fermer le volet').click();
    const remoteCanvas = other.getByTestId('board-canvas');
    const box = await remoteCanvas.boundingBox();
    await remoteCanvas.click({ position: { x: box.width / 2 + second.x + second.w / 2, y: box.height / 2 + second.y + second.h / 2 } });
    const remoteBold = button(other, 'Gras');
    await expect(remoteBold).toHaveAttribute('aria-pressed', 'false');
    await page.bringToFront();
    await bold.hover();
    await page.mouse.down();
    try {
      await remoteBold.evaluate(element => element.click());
      await expect(bold).toHaveAttribute('aria-pressed', 'true');
    } finally { await page.mouse.up(); }
    await canvas.press('Escape');
    await expect(toolbar).toHaveCount(0);
    expect(writes).toEqual([]);
    expect(await scene()).toEqual({ revision: before.revision + 1, objects: [first, { ...second, fontWeight: 'bold' }] });
  } finally { await other.close(); }
});

test('changes selected sticky text sizes together and restores their mixed automatic and fixed sizes on undo', async ({ page }) => {
  const { pick, first, second, before, undo, scene, size, auto, expectAuto, writes } = await openSelection(page);
  await page.evaluate(() => {
    window.toolbarVisibilityTransitions = 0;
    document.addEventListener('transitionrun', event => {
      if (event.propertyName === 'visibility' && event.target.closest('.monapp-canvas__selection-toolbar')) {
        window.toolbarVisibilityTransitions += 1;
      }
    });
  });
  const sizes = (fontSize, delta) => ({ revision: before.revision + delta, objects: before.objects.map(source => {
    const object = { ...source };
    if (fontSize === null) delete object.fontSize;
    else object.fontSize = fontSize;
    return object;
  }) });

  await pick(first);
  const singleSize = page.getByRole('spinbutton', { name: 'Taille du texte de la note', exact: true });
  await expect(singleSize).toHaveValue('');
  await expect(singleSize).toHaveAttribute('placeholder', 'Auto');
  await singleSize.click();
  await expect(page.getByRole('menuitemradio', { name: 'Ajuster automatiquement la taille du texte', exact: true })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await pick(second, true);
  await expect(size).toHaveValue('');
  await expect(size).toHaveAttribute('placeholder', '–');
  await expectAuto(false);
  await expect(undo).toBeDisabled();

  await size.fill('42');
  await size.press('Enter');
  await expect.poll(scene).toEqual(sizes(42, 2));
  await expect(size).toHaveValue('42');
  await expectAuto(false);

  await size.click();
  await auto.click();
  await expect.poll(scene).toEqual(sizes(null, 4));
  await expect(size).toHaveValue('');
  await expect(size).toHaveAttribute('placeholder', 'Auto');
  await expectAuto(true);

  await undo.click();
  await expect.poll(scene).toEqual(sizes(42, 6));
  await expect(size).toHaveValue('42');
  await undo.click();
  await expect.poll(scene).toEqual({ revision: before.revision + 8, objects: before.objects });
  await expect(size).toHaveValue('');
  await expect(size).toHaveAttribute('placeholder', '–');

  // A delayed visibility transition on the input can blur it after typing and before Enter in WebKit.
  expect(await page.evaluate(() => window.toolbarVisibilityTransitions)).toBe(0);
  const expected = [[42, 42], [null, null], [42, 42], [null, 22]];
  expect(writes).toHaveLength(expected.length);
  for (const [index, packet] of writes.entries()) {
    expect(packet.type).toBe('op-batch');
    expect(packet.operations).toHaveLength(2);
    for (const [noteIndex, object] of [first, second].entries()) {
      expect(packet.operations.find(operation => operation.objectId === object.id)?.patch)
        .toEqual({ fontSize: expected[index][noteIndex] });
    }
  }
});

test('reducing the text on a densely filled note never increases its automatic size', async ({ page }) => {
  await registerByApi(page, 'Anne Petite taille');
  const note = { id: randomUUID(), type: 'sticky', text: 'Une note avec plusieurs lignes de texte. '.repeat(3), x: 0, y: 0, w: 60, h: 60 };
  const created = await page.request.post('/api/boards/import', {
    data: { name: 'Petite note', objects: [note] },
  });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  await page.goto('/?board=' + board.id + '#object=' + note.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const size = page.getByRole('spinbutton', { name: 'Taille du texte de la note', exact: true });
  await expect(size).toHaveAttribute('placeholder', 'Auto');
  await expect(button(page, 'Réduire la taille du texte')).toHaveAttribute('aria-disabled', 'true');
  // Au clavier non plus, réduire n’écrit rien : le palier 8 agrandirait ce texte.
  await size.press('ArrowDown');
  await button(page, 'Réduire la taille du texte').press('Enter');
  await button(page, 'Augmenter la taille du texte').click();
  await expect(size).toHaveValue('8');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect(size).toHaveValue('');
  await expect(size).toHaveAttribute('placeholder', 'Auto');
});

for (const [kind, third] of [['notes', { type: 'sticky', w: 160, h: 160 }], ['notes and a text', { type: 'text', w: 160, h: 37 }]]) {
  test(`reducing a selection of ${kind} leaves its densely filled notes at their automatic size`, async ({ page }) => {
    await registerByApi(page, 'Anne Petites tailles');
    const text = 'Une note avec plusieurs lignes de texte. '.repeat(3);
    const dense = (x, extra) => ({ id: randomUUID(), type: 'sticky', text, x, y: 0, w: 60, h: 60, ...extra });
    const created = await page.request.post('/api/boards/import', {
      data: { name: 'Petites notes', objects: [dense(-140), dense(-60), { ...dense(20), text: 'Titre', fontSize: 24, ...third }] },
    });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const scene = async () => (await page.request.get(`/api/boards/${board.id}`)).json();
    const before = await scene();
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.getByTestId('board-canvas').press('Control+a');
    const reduce = button(page, 'Réduire la taille du texte');
    await reduce.click();
    await expect.poll(async () => (await scene()).objects.map(object => object.fontSize)).toEqual([undefined, undefined, 16]);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
  });
}
