import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { droppedCommand, registerByApi, slowReceipts } from './support.mjs';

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
      if (event.propertyName === 'visibility' && event.target.closest('.canevif-canvas__selection-toolbar')) {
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
  await expect(size).toHaveAccessibleDescription('Plusieurs tailles sont sélectionnées.');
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
  await expect(size).toHaveAccessibleDescription('Plusieurs tailles sont sélectionnées.');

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

test.describe('pendant un enregistrement lent', () => {
  test('les commandes partent une à une, dans l’ordre, sans en perdre', async ({ page }) => {
    const receipts = await slowReceipts(page);
    const { pick, first, second, before, undo, scene, toolbar, size, writes } = await openSelection(page);
    await pick(first);
    await pick(second, true);
    await size.fill('24');
    await size.press('Enter');
    await expect.poll(async () => (await scene()).objects.map(note => note.fontSize)).toEqual([24, 24]);
    await expect(undo).toBeEnabled();
    writes.length = 0;
    receipts.hold();

    // Trois paliers, puis un format, une police et une couleur, plus vite que la première réponse.
    const larger = button(toolbar, 'Augmenter la taille du texte');
    await larger.click();
    await expect.poll(() => writes.length).toBe(1);
    await expect(toolbar).not.toHaveAttribute('aria-busy');
    await larger.click();
    await expect(toolbar).toHaveAttribute('aria-busy', 'true');
    await larger.click();
    await button(toolbar, 'Format du texte').click();
    const format = toolbar.getByRole('group', { name: 'Format du texte', exact: true });
    await button(format, 'Italique').click();
    await button(format, 'Sérif').click();
    await button(toolbar, 'Couleur des post-it').click();
    await button(toolbar.getByRole('group', { name: 'Palette', exact: true }), 'Appliquer la couleur Menthe').click();
    expect(writes).toHaveLength(1);

    // Chaque réponse laisse partir la commande suivante, et elle seule : celle du dernier envoi compté reste retenue.
    for (const sent of [2, 3, 4, 5, 6]) {
      await expect.poll(() => { if (writes.length < sent) receipts.confirm(); return writes.length; }).toBe(sent);
      if (sent < 6) await expect(toolbar).toHaveAttribute('aria-busy', 'true');
    }
    await expect(toolbar).not.toHaveAttribute('aria-busy');
    receipts.resume();
    const serif = async () => {
      await button(toolbar, 'Format du texte').click();
      const pressed = await button(format, 'Sérif').getAttribute('aria-pressed');
      await page.keyboard.press('Escape');
      await expect(format).toHaveCount(0);
      return pressed === 'true';
    };
    const applied = async () => (await scene()).objects.map(({ fontSize, fontStyle, fill }) => ({ fontSize, fontStyle, fill }));
    const [plain, slanted] = before.objects.map(({ fontStyle, fill }) => ({ fontStyle, fill }));
    const mint = { fontStyle: 'italic', fill: '#bde9e1' };
    await expect.poll(applied).toEqual([{ fontSize: 60, ...mint }, { fontSize: 60, ...mint }]);
    await expect(undo).toBeEnabled();
    expect(await serif()).toBe(true);

    // Chacune s’annule séparément, la dernière d’abord.
    const back = async expected => {
      await undo.click();
      await expect.poll(applied).toEqual(expected);
      await expect(undo).toBeEnabled();
    };
    await back([{ fontSize: 60, ...plain, fontStyle: 'italic' }, { fontSize: 60, ...slanted }]);
    expect(await serif()).toBe(true);
    await back([{ fontSize: 60, ...plain, fontStyle: 'italic' }, { fontSize: 60, ...slanted }]);
    expect(await serif()).toBe(false);
    for (const fontSize of [60, 48, 36, 24]) await back([{ fontSize, ...plain }, { fontSize, ...slanted }]);
  });

  test('changer de sélection abandonne la commande en attente et le dit', async ({ page }) => {
    const receipts = await slowReceipts(page);
    const { pick, first, second, undo, canvas, scene, toolbar, size, writes } = await openSelection(page);
    await pick(first);
    await pick(second, true);
    await size.fill('24');
    await size.press('Enter');
    await expect.poll(async () => (await scene()).objects.map(note => note.fontSize)).toEqual([24, 24]);
    await expect(undo).toBeEnabled();
    writes.length = 0;
    receipts.hold();
    const larger = button(toolbar, 'Augmenter la taille du texte');
    await larger.click();
    await expect.poll(() => writes.length).toBe(1);
    await larger.click();
    await expect(toolbar).toHaveAttribute('aria-busy', 'true');
    await expect(droppedCommand(page)).toHaveCount(0);
    await canvas.press('Escape');
    await expect(toolbar).toHaveCount(0);
    await expect(droppedCommand(page)).toBeVisible();
    await expect.poll(async () => { receipts.confirm(); return undo.isEnabled(); }).toBe(true);

    // La commande abandonnée ne revient pas avec la même sélection : le palier suivant part de 36.
    await pick(first);
    await pick(second, true);
    await expect(size).toHaveValue('36');
    await larger.click();
    await expect.poll(async () => { receipts.confirm(); return (await scene()).objects.map(note => note.fontSize); }).toEqual([48, 48]);
    expect(writes).toHaveLength(2);
  });

  test('pendant l’attente, revenir à la valeur encore affichée l’emporte sur le choix précédent', async ({ page }) => {
    const receipts = await slowReceipts(page);
    const { pick, first, second, undo, scene, toolbar, size, writes } = await openSelection(page);
    const choose = async name => {
      await button(toolbar, 'Couleur des post-it').click();
      const palette = toolbar.getByRole('group', { name: 'Palette', exact: true });
      await button(palette, `Appliquer la couleur ${name}`).click();
      await expect(palette).toHaveCount(0);
    };
    const look = async () => (await scene()).objects.map(({ fontSize, fill }) => ({ fontSize, fill }));
    const both = value => [value, value];
    await pick(first);
    await pick(second, true);
    await size.fill('24');
    await size.press('Enter');
    await expect.poll(async () => (await look()).map(note => note.fontSize)).toEqual([24, 24]);
    await choose('Bleu');
    await expect.poll(look).toEqual(both({ fontSize: 24, fill: '#cbdcfa' }));
    // La barre montre la couleur quand la réponse est arrivée.
    await expect(button(toolbar, 'Couleur des post-it')).toHaveAccessibleDescription('Couleur actuelle bleu.');
    writes.length = 0;
    receipts.hold();

    // « + » part ; la barre montre encore 24 et Bleu.
    await button(toolbar, 'Augmenter la taille du texte').click();
    await expect.poll(() => writes.length).toBe(1);
    await expect(size).toHaveValue('24');
    await size.click();
    await toolbar.getByRole('menuitemradio', { name: '24', exact: true }).click();
    await choose('Menthe');
    await choose('Bleu');
    await expect(toolbar).toHaveAttribute('aria-busy', 'true');
    receipts.resume();
    await expect(toolbar).not.toHaveAttribute('aria-busy');
    await expect.poll(() => writes.length).toBe(4);
    await expect.poll(look).toEqual(both({ fontSize: 24, fill: '#cbdcfa' }));
    await expect(undo).toBeEnabled();
    await expect(droppedCommand(page)).toHaveCount(0);
  });

  test('Gras et Italique demandés deux fois pendant l’attente reviennent à leur état', async ({ page }) => {
    const receipts = await slowReceipts(page);
    const { pick, first, second, undo, scene, toolbar, writes } = await openSelection(page);
    await pick(first);
    await pick(second, true);
    receipts.hold();
    await button(toolbar, 'Augmenter la taille du texte').click();
    await expect.poll(() => writes.length).toBe(1);
    const bold = button(toolbar, 'Gras');
    await bold.click();
    await bold.click();
    await button(toolbar, 'Format du texte').click();
    const italic = button(toolbar.getByRole('group', { name: 'Format du texte', exact: true }), 'Italique');
    await italic.click();
    await italic.click();
    await expect(toolbar).toHaveAttribute('aria-busy', 'true');
    receipts.resume();
    await expect(toolbar).not.toHaveAttribute('aria-busy');
    // D’un état mixte, le premier appui l’applique à tous et le second le retire à tous.
    await expect.poll(() => writes.length).toBe(5);
    await expect.poll(async () => (await scene()).objects.map(({ fontWeight, fontStyle }) => ({ fontWeight, fontStyle })))
      .toEqual([{ fontWeight: 'normal', fontStyle: 'normal' }, { fontWeight: 'normal', fontStyle: 'normal' }]);
    await expect(undo).toBeEnabled();
  });

  test('ouvrir un panneau pendant la saisie n’attend pas la réponse du serveur', async ({ page }) => {
    const receipts = await slowReceipts(page);
    const { pick, first, undo, scene, toolbar, writes } = await openSelection(page);
    await pick(first);
    await page.keyboard.press('Enter');
    await page.getByTestId('canvas-text-editor').fill('Première idée précisée');
    receipts.hold();
    const tags = button(toolbar, 'Étiquettes du post-it');
    await tags.click();
    await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);
    await expect(tags).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(async () => (await scene()).objects[0].text).toBe('Première idée précisée');
    expect(writes).toHaveLength(1);
    await expect.poll(receipts.waiting).toBeGreaterThan(0);
    receipts.resume();
    await expect(undo).toBeEnabled();
    await expect(tags).toHaveAttribute('aria-expanded', 'true');
    await expect(droppedCommand(page)).toHaveCount(0);
  });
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
