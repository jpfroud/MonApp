import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openFacilitation, registerByApi, showObjectProperties } from './support.mjs';

const paletteName = 'Composants de maquette';
const button = (view, name) => view.getByRole('button', { name, exact: true });
const addButton = view => button(view.getByRole('toolbar', { name: 'Outils de tableau', exact: true }), 'Plus d’outils');
const paletteItem = view => view.getByRole('group', { name: 'Plus d’outils', exact: true }).getByRole('button', { name: paletteName, exact: true });
const palette = view => view.getByRole('dialog', { name: paletteName, exact: true });
const properties = view => view.getByRole('complementary', { name: 'Propriétés', exact: true });
const player = view => view.getByRole('dialog', { name: 'Prototype du tableau', exact: true })
  .getByRole('region', { name: 'Lecteur du prototype', exact: true });

async function snapshot(view, boardId) {
  const response = await view.request.get('/api/boards/' + boardId);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

function observeScene(view, boardId) {
  const written = [], committed = [];
  view.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== '/api/boards/' + boardId + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const { type, operations } = JSON.parse(payload.toString());
      if (type === 'op' || type.startsWith('op-batch')) written.push({ type, operations });
    });
    socket.on('framereceived', ({ payload }) => {
      const { type, operations } = JSON.parse(payload.toString());
      if (type === 'op' || type === 'ops') committed.push({ type, operations });
    });
  });
  return { written, committed };
}

function addedObjects(before, after) {
  const previous = new Set(before.objects.map(object => object.id));
  return after.objects.filter(object => !previous.has(object.id));
}

async function chooseComponent(view, name) {
  await addButton(view).click();
  await paletteItem(view).click();
  await button(palette(view), name).click();
  await expect(palette(view)).toHaveCount(0);
}

function expectAtomicCommit(outgoing, incoming, kind, objectIds, revision) {
  expect(outgoing.type).toBe('op-batch-' + kind);
  expect(incoming.type).toBe('ops');
  expect(outgoing.operations).toHaveLength(objectIds.length);
  expect(incoming.operations).toHaveLength(objectIds.length);
  expect(incoming.operations.map(commit => commit.revision)).toEqual(objectIds.map((_, index) => revision + index + 1));
  expect(incoming.operations.map(commit => commit.op.id)).toEqual(outgoing.operations.map(op => op.id));
  const target = op => kind === 'create' ? op.object.id : op.objectId;
  expect(outgoing.operations.every(op => op.kind === kind)).toBe(true);
  expect(new Set(outgoing.operations.map(target))).toEqual(new Set(objectIds));
  expect(new Set(incoming.operations.map(commit => target(commit.op)))).toEqual(new Set(objectIds));
}

test('wireframe components are native and a grouped insertion undoes together before readers use the prototype', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([
      registerByApi(page, 'Noa Maquette'), registerByApi(reader, 'Lou Lecture'),
    ]);
    const destination = { id: randomUUID(), type: 'frame', x: 930, y: -140, w: 430, h: 265, text: 'Confirmation du parcours' };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Composants du parcours', objects: [destination] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const startView = await page.request.put('/api/boards/' + board.id + '/start-view', {
      data: { x: 0, y: 0, zoom: 1 },
    });
    expect(startView.status()).toBe(200);
    const ownerWire = observeScene(page, board.id);
    const readerWire = observeScene(reader, board.id);
    const url = '/?board=' + board.id;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([page.goto(url), reader.goto(url)]);
    for (const view of [page, reader]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await expect(addButton(reader)).toHaveCount(0);

    const before = await snapshot(reader, board.id);
    await addButton(page).press('Enter');
    await paletteItem(page).press('Enter');
    const screens = palette(page).getByRole('group', { name: 'Écrans', exact: true });
    await expect(button(screens, 'Écran de téléphone')).toBeVisible();
    const components = palette(page).getByRole('group', { name: 'Composants', exact: true });
    await expect(button(components, 'Bouton')).toBeVisible();
    expect(ownerWire.written).toEqual([]);
    expect(await snapshot(reader, board.id)).toEqual(before);
    await button(screens, 'Écran de téléphone').press('Enter');
    await expect(palette(page)).toHaveCount(0);
    await expect(page.getByTestId('board-canvas')).toBeFocused();
    await expect.poll(async () => (await snapshot(reader, board.id)).revision).toBe(before.revision + 1);
    const withPhone = await snapshot(reader, board.id);
    const [phone] = addedObjects(before, withPhone);
    expect(phone).toMatchObject({ type: 'frame', text: 'Téléphone' });
    expect(phone.w).toBeGreaterThan(0);
    expect(phone.h).toBeGreaterThan(phone.w);

    await chooseComponent(page, 'Bouton');
    await expect.poll(async () => (await snapshot(reader, board.id)).revision).toBe(withPhone.revision + 1);
    const withButton = await snapshot(reader, board.id);
    const [control] = addedObjects(withPhone, withButton);
    expect(control).toMatchObject({ type: 'rect', shape: 'rounded-rectangle', text: 'Continuer' });
    expect(control.w).toBeGreaterThan(0);
    expect(control.h).toBeGreaterThan(0);

    await expect.poll(() => readerWire.committed.length).toBe(2);
    const writesBefore = ownerWire.written.length;
    const batchesBefore = readerWire.committed.length;
    await chooseComponent(page, 'Case à cocher');
    await expect.poll(() => readerWire.committed.length).toBe(batchesBefore + 1);
    const groupedScene = await snapshot(reader, board.id);
    const group = addedObjects(withButton, groupedScene);
    expect(group).toHaveLength(2);
    expect(group.map(object => object.type)).toEqual(['rect', 'text']);
    expect(new Set([...group.map(object => object.id), group[0].groupId]).size).toBe(3);
    expect(typeof group[0].groupId).toBe('string');
    expect(group[0].groupId).toBeTruthy();
    expect(group[1].groupId).toBe(group[0].groupId);
    expect(groupedScene.revision).toBe(withButton.revision + 2);
    expect(ownerWire.written).toHaveLength(writesBefore + 1);
    expectAtomicCommit(ownerWire.written.at(-1), readerWire.committed.at(-1), 'create', group.map(object => object.id), withButton.revision);

    const undo = button(page, 'Annuler (Ctrl+Z)');
    await expect(undo).toBeEnabled();
    await undo.press('Enter');
    await expect.poll(() => readerWire.committed.length).toBe(batchesBefore + 2);
    const restored = await snapshot(reader, board.id);
    expect(restored).toEqual({ revision: groupedScene.revision + 2, objects: withButton.objects });
    expect(ownerWire.written).toHaveLength(writesBefore + 2);
    expectAtomicCommit(ownerWire.written.at(-1), readerWire.committed.at(-1), 'delete', group.map(object => object.id), groupedScene.revision);

    const objectUrl = url + '#object=' + control.id;
    await page.goto(objectUrl);
    await showObjectProperties(page);
    const text = properties(page).getByRole('textbox', { name: 'Texte', exact: true });
    const caption = 'Confirmer la réservation';
    await expect(text).toHaveValue('Continuer');
    await text.fill(caption);
    await text.blur();
    const position = [
      ['Position horizontale', Math.round(phone.x + (phone.w - control.w) / 2)],
      ['Position verticale', Math.round(phone.y + (phone.h - control.h) / 2)],
    ];
    for (const [label, coordinate] of position) {
      const field = properties(page).getByRole('spinbutton', { name: label, exact: true });
      await field.fill(String(coordinate));
      await field.blur();
    }
    const readControl = async () => (await snapshot(reader, board.id)).objects.find(object => object.id === control.id);
    await expect.poll(readControl).toMatchObject({ text: caption, x: position[0][1], y: position[1][1] });
    if ((await readControl()).frameParentId !== phone.id) {
      await button(properties(page), 'Modifier la zone parente').click();
      await properties(page).getByRole('combobox', { name: 'Zone parente', exact: true }).selectOption(phone.id);
    }
    await properties(page).getByRole('combobox', { name: 'Écran cible du prototype', exact: true }).selectOption(destination.id);
    await expect.poll(readControl).toMatchObject({ frameParentId: phone.id, prototypeTargetId: destination.id });

    await reader.goto(objectUrl);
    await showObjectProperties(reader);
    const readText = properties(reader).getByRole('textbox', { name: 'Texte', exact: true });
    await expect(readText).toHaveValue(caption);
    await expect(readText).not.toBeEditable();
    const beforeNavigation = await snapshot(reader, board.id);
    await reader.goto(url + '#prototype=' + phone.id);
    const preview = player(reader);
    const screen = preview.getByRole('combobox', { name: 'Écran du prototype', exact: true });
    await expect(screen).toHaveValue(phone.id);
    await expect(preview.getByRole('img', { name: 'Aperçu de l’écran Téléphone', exact: true })).toBeVisible();
    await button(preview.locator('.prototype-player__screen'), caption).click();
    await expect(screen).toHaveValue(destination.id);
    await expect(preview.getByRole('heading', { name: destination.text, exact: true })).toBeVisible();
    expect(await snapshot(reader, board.id)).toEqual(beforeNavigation);
  } finally { await context.close(); }
});

test('a restricted workshop frame refuses an oversized wireframe and accepts the grouped checkbox inside it', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const editor = await context.newPage();
    const editorName = 'Lina Maquette';
    const [, email] = await Promise.all([registerByApi(page, 'Nora Atelier'), registerByApi(editor, editorName)]);
    const assigned = { id: randomUUID(), type: 'frame', x: 120, y: 180, w: 290, h: 200, text: 'Zone compact' };
    const other = { id: randomUUID(), type: 'frame', x: 1000, y: 120, w: 530, h: 380, text: 'Zone voisin' };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Maquettes en groupes', objects: [assigned, other] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'editor');
    const ownerWire = observeScene(page, board.id);
    const editorWire = observeScene(editor, board.id);
    const url = '/?board=' + board.id;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([page.goto(url), editor.goto(url)]);
    for (const view of [page, editor]) await expect(view.locator('#connection-status')).toContainText('En direct');

    await openFacilitation(page, 'Groupes d’atelier');
    const groups = page.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
    for (const frame of [assigned, other]) await groups.getByRole('checkbox', { name: frame.text, exact: true }).check();
    await groups.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true }).check();
    await groups.getByRole('combobox', { name: 'Groupe de ' + editorName, exact: true }).selectOption(assigned.id);
    await button(groups, 'Démarrer les groupes').click();
    await expect(editor.getByText('Navigation limitée à la zone du groupe.', { exact: true })).toBeVisible();

    const before = await snapshot(page, board.id);
    await addButton(editor).click();
    await paletteItem(editor).click();
    const chooser = palette(editor);
    await button(chooser, 'Écran d’ordinateur').press('Enter');
    await expect(editor.getByText('Choisissez un composant qui tient dans la zone d’atelier.', { exact: true })).toBeVisible();
    await expect(chooser).toBeVisible();
    expect(editorWire.written).toEqual([]);
    expect(ownerWire.committed).toEqual([]);
    expect(await snapshot(page, board.id)).toEqual(before);

    await button(chooser, 'Case à cocher').press('Enter');
    await expect(chooser).toHaveCount(0);
    await expect.poll(() => ownerWire.committed.length).toBe(1);
    const after = await snapshot(page, board.id);
    const group = addedObjects(before, after);
    expect(group).toHaveLength(2);
    expect(group.map(object => object.type)).toEqual(['rect', 'text']);
    expect(group[0].groupId).toBeTruthy();
    expect(group[0].groupId).toBe(group[1].groupId);
    for (const object of group) {
      expect(object.frameParentId).toBe(assigned.id);
      expect(object.x).toBeGreaterThanOrEqual(assigned.x);
      expect(object.y).toBeGreaterThanOrEqual(assigned.y);
      expect(object.x + object.w).toBeLessThanOrEqual(assigned.x + assigned.w);
      expect(object.y + object.h).toBeLessThanOrEqual(assigned.y + assigned.h);
    }
    expect(after.revision).toBe(before.revision + 2);
    expect(editorWire.written).toHaveLength(1);
    expectAtomicCommit(editorWire.written[0], ownerWire.committed[0], 'create', group.map(object => object.id), before.revision);
    await button(groups, 'Terminer les groupes').click();
  } finally { await context.close(); }
});
