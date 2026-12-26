import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const toolbar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const anyBar = page => page.locator('.object-bar');
const choice = (where, name) => where.getByRole('menuitemradio', { name, exact: true });

async function fixture(page) {
  await registerByApi(page, 'Style des connexions');
  const first = { id: randomUUID(), type: 'rect', x: -260, y: -140, w: 100, h: 80, text: 'Départ' };
  const second = { ...first, id: randomUUID(), x: 180, y: 100, text: 'Arrivée' };
  const line = { id: randomUUID(), type: 'connector', x: -210, y: -100, w: 440, h: 240, text: 'Connexion principale',
    fromId: first.id, toId: second.id, lineAnchors: 'outline', lineRoute: 'straight', linePattern: 'solid',
    lineStartArrow: 'none', lineEndArrow: 'arrow', color: '#496085', stroke: '#176a56', strokeWidth: 2.5,
    textColor: '#29263d', fontSize: 15, fontWeight: 'normal', fontStyle: 'normal' };
  const locked = { ...line, id: randomUUID(), type: 'line', fromId: undefined, toId: undefined, lineAnchors: undefined,
    x: -180, y: 150, w: 300, h: 35, text: 'Trait verrouillé', locked: true };
  const response = await page.request.post('/api/boards/import', { data: { name: 'Connecteurs à modifier', objects: [first, second, line, locked] } });
  expect(response.status()).toBe(201);
  const boardId = (await response.json()).board.id;
  expect((await page.request.put(`/api/boards/${boardId}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  return { boardId, line, locked };
}

async function openSelection(page, boardId, object) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${boardId}#object=${object.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect((await showObjectProperties(page)).getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(object.text);
}

test('connector properties keep stroke and locking accessible and group advanced controls on demand', async ({ page, browser, baseURL }) => {
  const { boardId, line } = await fixture(page);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    await grantByApi(page, boardId, await registerByApi(reader, 'Lecture du trait'), 'viewer');
    await openSelection(page, boardId, line);
    await openSelection(reader, boardId, line);
    const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
    const readProperties = reader.getByRole('complementary', { name: 'Propriétés', exact: true });
    const stroke = button(properties, 'Couleur du trait');
    const readStroke = button(readProperties, 'Couleur du trait');
    await expect(stroke).toBeVisible();
    await expect(readStroke).toBeDisabled();
    await expect(stroke).toContainText('#176a56');
    const lock = properties.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true });
    await expect(lock).toBeVisible();
    for (const title of ['Apparence et format du texte', 'Disposition et position', 'Liens et actions']) {
      const section = properties.locator('summary').getByText(title, { exact: true });
      await expect(section).toBeVisible();
      expect(await section.evaluate(item => item.closest('details').open)).toBe(false);
    }
    await expect(properties.getByRole('combobox', { name: 'Trajet', exact: true })).toBeHidden();
    await expect(properties.getByRole('spinbutton', { name: 'Position horizontale', exact: true })).toBeHidden();
    const read = async () => (await (await reader.request.get(`/api/boards/${boardId}`)).json()).objects.find(object => object.id === line.id);
    const baseline = await read();
    await stroke.press('Enter');
    await button(properties, 'Appliquer la couleur Glacier').press('Enter');
    await expect.poll(read).toEqual({ ...baseline, color: '#b7e5f4', stroke: '#b7e5f4' });
    await expect(stroke).toContainText('Glacier');
    await expect(readStroke).toContainText('Glacier');
    await expect(button(toolbar(page), 'Couleur du trait')).toHaveAttribute('aria-description', 'Couleur actuelle glacier.');
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(read).toEqual(baseline);
    await showObjectProperties(page, 'Apparence et format du texte');
    await expect(properties.getByRole('combobox', { name: 'Trajet', exact: true })).toHaveValue('straight');
    await expect(properties.getByLabel('Couleur exacte du trait', { exact: true })).toHaveValue('#176a56');
    await showObjectProperties(page, 'Disposition et position');
    await expect(properties.getByRole('spinbutton', { name: 'Position horizontale', exact: true })).toHaveValue(String(line.x));
    await showObjectProperties(page, 'Liens et actions');
    await expect(properties.getByRole('region', { name: 'Lien associé' })).toBeVisible();
    await lock.click();
    await expect.poll(read).toEqual({ ...baseline, locked: true });
    await expect(lock).toBeChecked();
    await expect(stroke).toBeDisabled();
    await expect(button(anyBar(page), 'Couleur du trait')).toHaveCount(0);
    await lock.click();
    await expect.poll(async () => Boolean((await read()).locked)).toBe(false);
    await expect(lock).not.toBeChecked();
    await expect(stroke).toBeEnabled();
  } finally { await context.close(); }
});

test('a connector property palette does not commit an older color draft over a remote stroke', async ({ page, baseURL }) => {
  const { boardId, line } = await fixture(page);
  await openSelection(page, boardId, line);
  const path = `/api/boards/${boardId}`;
  const read = async () => (await (await page.request.get(path)).json());
  const property = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  const stroke = button(property, 'Couleur du trait');
  const palette = property.getByRole('group', { name: 'Couleur du trait', exact: true });
  const hex = palette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
  const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
  const live = connectBoard(baseURL, boardId, `${session.name}=${session.value}`);
  try {
    await live.open;
    const { draftScope, revision } = await live.next(frame => frame.type === 'snapshot');
    const openCustom = async () => {
      await stroke.press('Enter');
      await button(palette, 'Couleur personnalisée').press('Enter');
      await hex.fill('#345');
    };
    await openCustom();
    const op = { id: randomUUID(), kind: 'update', objectId: line.id, patch: { stroke: '#123456' } };
    live.send({ type: 'op', draftScope, op });
    expect((await live.next(frame => frame.op?.id === op.id || frame.opId === op.id)).revision).toBe(revision + 1);
    await expect(stroke).toContainText('#123456');
    await hex.fill('#345');
    await hex.press('Enter');
    await expect(page.getByText('Le réglage du connecteur a changé. Vérifiez sa valeur actuelle.', { exact: true })).toBeVisible();
    expect((await read()).revision).toBe(revision + 1);
    expect((await read()).objects.find(object => object.id === line.id)).toMatchObject({ stroke: '#123456', color: line.color });
    await expect(stroke).toBeFocused();
    await openCustom();
    await hex.press('Enter');
    await expect.poll(async () => (await read()).objects.find(object => object.id === line.id)).toMatchObject({ stroke: '#334455', color: '#334455' });
    // La palette se compare à la couleur affichée quand on l’ouvre.
    await expect(stroke).toContainText('#334455');
    await page.getByTestId('board-canvas').press('h');
    await expect(button(page, 'Déplacer la vue (H)')).toHaveAttribute('aria-pressed', 'true');
    await expect(stroke).toBeVisible();
    await stroke.press('Enter');
    await button(palette, 'Appliquer la couleur Menthe').press('Enter');
    await expect.poll(async () => (await read()).objects.find(object => object.id === line.id)).toMatchObject({ stroke: '#bde9e1', color: '#bde9e1' });
  } finally { await live.close(); }
});

function observe(page, boardId) {
  const commits = [], writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'op') writes.push(message.op);
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'op') commits.push(message.op.id);
      else if (message.type === 'ops') commits.push(...message.operations.map(({ op }) => op.id));
    });
  });
  return { commits, writes };
}

test('connector selection updates each appearance field without changing its attachments, and each patch is undoable', async ({ page, browser, baseURL }) => {
  const { boardId, line, locked } = await fixture(page);
  const wire = observe(page, boardId);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    await grantByApi(page, boardId, await registerByApi(reader, 'Lectrice des connexions'), 'viewer');
    await openSelection(page, boardId, line);
    await openSelection(reader, boardId, line);
    for (const name of ['Trajet', 'Épaisseur du trait', 'Style du trait', 'Couleur du trait']) {
      await expect(button(toolbar(page), name)).toBeVisible();
      await expect(button(anyBar(reader), name)).toHaveCount(0);
    }
    const read = async () => (await (await reader.request.get(`/api/boards/${boardId}`)).json()).objects;
    let expected = await read();
    const baseline = expected;
    const frames = [];
    async function apply(patch, action) {
      const count = wire.writes.length;
      await action();
      await expect.poll(() => wire.writes.length).toBe(count + 1);
      const op = wire.writes[count];
      expect(op).toMatchObject({ kind: 'update', objectId: line.id });
      // Firefox can report a WebSocket payload with non-ASCII text decoded as Latin-1.
      // The exact label is checked on the actual recipient's HTTP scene below.
      if (Object.hasOwn(patch, 'text')) expect(Object.keys(op.patch)).toEqual(['text']);
      else expect(op.patch).toEqual(patch);
      await expect.poll(() => wire.commits.includes(op.id)).toBe(true);
      frames.push(expected);
      expected = expected.map(object => object.id === line.id ? { ...object, ...patch } : object);
      await expect.poll(read).toEqual(expected);
    }
    const controls = toolbar(page);
    const stroke = button(controls, 'Couleur du trait');
    const ink = button(controls, 'Couleur du texte');
    const pick = async (menu, name) => {
      await button(controls, menu).press('Enter');
      await choice(controls.getByRole('menu', { name: menu, exact: true }), name).press('Enter');
    };
    await stroke.press('Enter');
    await expect(controls.getByRole('button', { name: /^Appliquer la couleur /u })).toHaveCount(48);
    await apply({ stroke: '#b7e5f4' }, () => button(controls, 'Appliquer la couleur Glacier').press('Enter'));
    await expect(stroke).toBeFocused();
    await stroke.press('Enter');
    await button(controls, 'Couleur personnalisée').press('Enter');
    await controls.getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#345');
    await apply({ stroke: '#334455' }, () => button(controls, 'Ajouter').click());
    await stroke.press('Enter');
    const personal = controls.getByRole('group', { name: 'Mes couleurs', exact: true });
    await expect(button(personal, 'Appliquer ma couleur #334455')).toHaveAttribute('aria-pressed', 'true');
    await apply({ stroke: '#b7e5f4' }, () => button(controls, 'Appliquer la couleur Glacier').click());
    await stroke.press('Enter');
    await apply({ stroke: '#334455' }, () => button(personal, 'Appliquer ma couleur #334455').click());

    await button(controls, 'Trajet').press('Enter');
    const straight = choice(controls, 'Direct');
    await expect(straight).toHaveAttribute('aria-checked', 'true');
    await expect(straight).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(button(controls, 'Trajet')).toBeFocused();
    const rapid = wire.writes.length;
    await pick('Trajet', 'À angle droit');
    await pick('Style du trait', 'Tirets');
    const independent = [{ lineRoute: 'elbow' }, { linePattern: 'dashed' }];
    await expect.poll(() => wire.writes.length).toBe(rapid + independent.length);
    expect(wire.writes.slice(rapid).map(op => op.patch)).toEqual(independent);
    await expect.poll(() => wire.writes.slice(rapid).every(op => wire.commits.includes(op.id))).toBe(true);
    for (const patch of independent) {
      frames.push(expected);
      expected = expected.map(object => object.id === line.id ? { ...object, ...patch } : object);
    }
    await expect.poll(read).toEqual(expected);
    await apply({ lineStartArrow: 'arrow' }, () => pick('Départ du trait', 'Flèche'));
    await apply({ lineEndArrow: 'none' }, () => pick('Arrivée du trait', 'Sans flèche'));
    const thickness = button(controls, 'Épaisseur du trait');
    await apply({ strokeWidth: 8 }, () => pick('Épaisseur du trait', '8 px'));
    await expect(thickness).toBeFocused();
    await thickness.press('Enter');
    await expect(choice(controls, '8 px')).toHaveAttribute('aria-checked', 'true');
    await choice(controls, '16 px').focus();
    await page.keyboard.press('Escape');
    await expect(thickness).toBeFocused();
    await expect(choice(controls, '16 px')).toHaveCount(0);
    expect(await read()).toEqual(expected);

    const size = controls.getByRole('spinbutton', { name: 'Taille du texte', exact: true });
    await apply({ fontSize: 24 }, async () => { await size.fill('24'); await size.press('Enter'); });
    await apply({ fontWeight: 'bold' }, () => button(controls, 'Gras').click());
    await button(controls, 'Format du texte').press('Enter');
    await apply({ fontStyle: 'italic' }, () => button(controls, 'Italique').click());
    await ink.press('Enter');
    await expect(button(controls, 'Italique')).toHaveCount(0);
    await button(controls, 'Couleur personnalisée').press('Enter');
    await controls.getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#551144');
    await apply({ textColor: '#551144' }, () => button(controls, 'Ajouter').click());
    await expect(ink).toBeFocused();

    await button(controls, 'Modifier le libellé').click();
    const editor = page.getByTestId('canvas-text-editor');
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue(line.text);
    await apply({ text: 'Lien rédigé' }, async () => { await editor.fill('Lien rédigé'); await editor.press('Control+Enter'); });
    await expect(editor).toHaveCount(0);

    for (const previous of frames.reverse()) {
      const count = wire.writes.length;
      await button(page, 'Annuler (Ctrl+Z)').click();
      await expect.poll(() => wire.writes.length).toBe(count + 1);
      await expect.poll(() => wire.commits.includes(wire.writes[count].id)).toBe(true);
      await expect.poll(read).toEqual(previous);
    }
    expect(await read()).toEqual(baseline);
    await openSelection(page, boardId, locked);
    await expect(button(page, 'Déverrouiller l’objet')).toBeVisible();
    for (const name of ['Trajet', 'Épaisseur du trait', 'Style du trait', 'Couleur du trait', 'Format du texte', 'Modifier le libellé']) {
      await expect(button(anyBar(page), name)).toHaveCount(0);
    }
  } finally { await context.close(); }
});

test('connector controls fit a narrow tactile canvas and edit an existing standalone line', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 640 } });
  try {
    const page = await context.newPage();
    await registerByApi(page, 'Trait tactile');
    const line = { id: randomUUID(), type: 'line', x: -60, y: -30, w: 120, h: 60, text: 'Trait tactile', stroke: '#176a56' };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Trait tactile', objects: [line] } });
    expect(response.status()).toBe(201);
    const boardId = (await response.json()).board.id;
    expect((await page.request.put(`/api/boards/${boardId}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
    await page.goto(`/?board=${boardId}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const canvas = page.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();
    await canvas.tap({ position: { x: box.width / 2, y: box.height / 2 } });
    const controls = toolbar(page);
    const trigger = button(controls, 'Trajet');
    await expect(trigger).toBeVisible();
    await trigger.tap();
    const panel = controls.getByRole('menu', { name: 'Trajet', exact: true });
    await expect(choice(panel, 'Courbe')).toBeVisible();
    for (const target of [controls, panel]) {
      const bounds = await target.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(640);
    }
    await choice(panel, 'Courbe').tap();
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects[0].lineRoute).toBe('curve');
    await trigger.tap();
    await expect(choice(panel, 'Courbe')).toHaveAttribute('aria-checked', 'true');
    await button(controls, 'Couleur du trait').tap();
    await expect(panel).toHaveCount(0);
    await button(controls, 'Appliquer la couleur Glacier').tap();
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects[0].stroke).toBe('#b7e5f4');
  } finally { await context.close(); }
});

test('workshop creation restrictions preserve existing connector styling while the reader role removes it', async ({ page, browser, baseURL }) => {
  const { boardId, line } = await fixture(page);
  const path = `/api/boards/${boardId}`;
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const email = await registerByApi(editor, 'Éditeur de connecteurs');
    await grantByApi(page, boardId, email, 'editor');
    await openSelection(page, boardId, line);
    await openSelection(editor, boardId, line);
    const before = await (await page.request.get(path)).json();
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const policy = await page.request.patch(path + '/workshop/tools?shapeTools=1', {
      headers: { 'X-Canevif-Account': user.id },
      data: { draftScope: before.draftScope, expectedVersion: 0, active: true, images: true, drawing: true, shapes: false },
    });
    expect(policy.ok()).toBe(true);
    await expect(button(editor, 'Formes et connecteurs')).toHaveCount(0);
    const styleTrigger = button(toolbar(editor), 'Style du trait');
    await expect(styleTrigger).toBeVisible();
    await styleTrigger.press('Enter');
    await choice(toolbar(editor).getByRole('menu', { name: 'Style du trait', exact: true }), 'Pointillé').press('Enter');
    await expect.poll(async () => (await (await page.request.get(path)).json()).objects.find(object => object.id === line.id))
      .toEqual({ ...before.objects.find(object => object.id === line.id), linePattern: 'dotted' });
    await grantByApi(page, boardId, email, 'viewer');
    await expect(button(anyBar(editor), 'Style du trait')).toHaveCount(0);
    await expect(button(anyBar(editor), 'Couleur du trait')).toHaveCount(0);
  } finally { await context.close(); }
});
