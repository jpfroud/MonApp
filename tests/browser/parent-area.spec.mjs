import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, contextCommand, grantByApi, openBoardSearch, registerByApi, showObjectProperties } from './support.mjs';

const label = 'Créer une zone autour de la sélection';
const button = (where, name) => where.getByRole('button', { name, exact: true });
// Le menu de la sélection range la création d’une zone dans « Ajouter à ».
const item = page => contextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Zone');
const dialog = page => page.getByRole('dialog', { name: label, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const field = page => page.getByTestId('canvas-text-editor');
// Une marge de 32 autour des trois objets ; en haut, la place du titre neuf, puis celle du titre de « Séance », resté au-dessus de son bord.
const around = { x: -407, y: -176, w: 731, h: 358 };

async function load(page, id) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}
async function fixture(page, peer, role = 'viewer') {
  await registerByApi(page, 'Camille Atelier');
  const box = (type, text, x, y, w, h) => ({ id: randomUUID(), type, text, x, y, w, h });
  const frame = box('frame', 'Séance', -375, -70, 258, 220);
  const note = { ...box('sticky', 'Idée préservée', -330, -25, 137, 130), frameParentId: frame.id };
  const rect = box('rect', 'Action', 20, -40, 100, 110);
  const title = box('text', 'Bilan', 170, -45, 122, 70);
  const objects = [frame, note, rect, title];
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Les étapes', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = '/api/boards/' + id;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  if (peer) {
    await grantByApi(page, id, await registerByApi(peer, 'Équipe Atelier'), role);
    await load(peer, id);
  }
  await load(page, id);
  const scene = async () => (await (peer ?? page).request.get(path)).json();
  return { id, path, frame, note, rect, title, scene };
}

async function begin(page) {
  await canvas(page).press('Control+a');
  await canvas(page).press('Shift+F10');
  await (await item(page)).press('Enter');
  const form = dialog(page);
  await expect(form.getByRole('combobox')).toHaveCount(0);
  await expect(form).toContainText('3 objets');
  await expect(form).toContainText('pages indépendantes');
  await form.getByLabel('Titre de la zone').fill('Atelier complet');
  await button(form, 'Prévisualiser la zone').click();
  await expect(form.getByRole('region', { name: 'Aperçu de la zone' })).toContainText('Atelier complet');
  return form;
}

/** Le titre s’ouvre en haut de la zone, à l’intérieur, là où la vue de départ la montre : rien n’a bougé. */
async function titleInPlace(page, { x, y }) {
  const surface = await canvas(page).boundingBox();
  const title = await field(page).boundingBox();
  expect(Math.abs(title.x - (surface.x + surface.width / 2 + x + 20))).toBeLessThan(4);
  expect(Math.abs(title.y - (surface.y + surface.height / 2 + y + 16))).toBeLessThan(4);
}

test('entourer plusieurs objets et une zone sans fenêtre ni déplacement, annuler, rétablir et rouvrir', async ({ page, browser, baseURL }) => {
  const other = await browser.newContext({ baseURL });
  try {
    const peer = await other.newPage();
    const { id, frame, note, rect, title, scene } = await fixture(page, peer);
    await canvas(page).press('Control+a');
    await canvas(page).press('Shift+F10');
    await (await item(page)).press('Enter');
    await expect(field(page)).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await titleInPlace(page, around);
    await field(page).fill('Atelier complet');
    await field(page).press('Enter');
    await expect(field(page)).toHaveCount(0);
    const parent = async () => (await scene()).objects.find(object => object.text === 'Atelier complet');
    await expect.poll(parent).toMatchObject({ type: 'frame', ...around });
    const first = await parent();
    const check = async parentId => {
      const current = await scene();
      for (const root of [frame, rect, title]) {
        const updated = current.objects.find(object => object.id === root.id);
        expect(updated).toMatchObject(root);
        expect(updated.frameParentId ?? null).toBe(parentId);
      }
      expect(current.objects.find(object => object.id === note.id)).toMatchObject(note);
    };
    await check(first.id);
    await expect((await openBoardSearch(peer)).locator('.outline-list')).toContainText('Atelier complet');
    // Le titre d’abord, puis la zone.
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(parent).toBeUndefined();
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await scene()).objects.filter(object => object.type === 'frame').length).toBe(1);
    await check(null);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(async () => (await scene()).objects.filter(object => object.type === 'frame').length).toBe(2);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(parent).toMatchObject({ type: 'frame', ...around });
    const restored = await parent();
    await check(restored.id);
    await load(page, id);
    await expect((await openBoardSearch(page)).locator('.outline-list')).toContainText('Atelier complet');
    await check(restored.id);
    await canvas(peer).press('Control+a');
    await canvas(peer).press('Shift+F10');
    await expect(await item(peer)).toHaveCount(0);
  } finally { await other.close(); }
});

test('la création depuis les propriétés se fait sans fenêtre, et une annulation rend les objets tels quels', async ({ page }) => {
  const { scene } = await fixture(page);
  const { objects: before } = await scene();
  await canvas(page).press('Control+a');
  await canvas(page).press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
  await button(page.getByRole('complementary', { name: 'Propriétés', exact: true }), label).click();
  await expect(field(page)).toBeFocused();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await scene()).objects.length).toBe(before.length + 1);
  await field(page).press('Escape');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await scene()).objects.length).toBe(before.length);
  const free = objects => objects.map(object => ({ ...object, frameParentId: object.frameParentId ?? null }));
  expect(free((await scene()).objects)).toEqual(free(before));
});

/** Un serveur d’avant : il n’annonce pas ces possibilités. */
const olderServer = (page, ...flags) => page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
  const server = socket.connectToServer();
  server.onMessage(raw => {
    const message = JSON.parse(String(raw));
    if (message.type !== 'snapshot') return socket.send(raw);
    for (const flag of flags) delete message[flag];
    socket.send(JSON.stringify(message));
  });
});

test('le regroupement mixte reste absent sur un serveur antérieur', async ({ page }) => {
  await olderServer(page, 'parentAreas', 'areaBatches');
  await fixture(page);
  await canvas(page).press('Control+a');
  await canvas(page).press('Shift+F10');
  await expect(page.getByRole('menu', { name: 'Actions de la sélection', exact: true })).toBeVisible();
  await expect(await item(page)).toHaveCount(0);
});

test('un serveur sans lots de zone garde la fenêtre et crée la même zone', async ({ page }) => {
  await olderServer(page, 'areaBatches');
  const { scene } = await fixture(page);
  const before = await scene();
  const form = await begin(page);
  expect(await scene()).toEqual(before);
  await button(form, 'Créer la zone').click();
  await expect(form).toHaveCount(0);
  await expect.poll(async () => (await scene()).objects.find(object => object.text === 'Atelier complet')).toMatchObject(around);
});

test('un enfant déplacé par un collègue pendant l’aperçu protège toute la sélection', async ({ page, browser, baseURL }) => {
  await olderServer(page, 'areaBatches');
  const other = await browser.newContext({ baseURL });
  try {
    const peer = await other.newPage();
    const { frame, note, scene } = await fixture(page, peer, 'editor');
    const before = await scene();
    const form = await begin(page);
    const center = await canvas(peer).evaluate(node => {
      const area = node.getBoundingClientRect();
      return { x: area.left + node.clientWidth / 2, y: area.top + node.clientHeight / 2 };
    });
    const x = center.x + note.x + note.w / 2;
    const y = center.y + note.y + note.h / 2;
    await peer.mouse.move(x, y);
    await peer.mouse.down();
    await peer.mouse.move(x + 24, y, { steps: 6 });
    await peer.mouse.up();
    await expect.poll(async () => (await scene()).revision).toBe(before.revision + 1);
    const edited = await scene();
    expect(edited.objects.find(item => item.id === note.id)).toMatchObject({ frameParentId: frame.id, x: note.x + 24 });
    await button(form, 'Créer la zone').click();
    await expect(form).toContainText('Les objets ou leurs zones ont changé');
    expect(await scene()).toEqual(edited);
  } finally { await other.close(); }
});

test('le clic droit offre aussi la zone unique pour deux objets autonomes sans zone préexistant', async ({ page }) => {
  const { rect, title, scene } = await fixture(page);
  const surface = canvas(page);
  const point = async obj => surface.evaluate((node, object) => ({
    x: node.clientWidth / 2 + object.x + object.w / 2,
    y: node.clientHeight / 2 + object.y + object.h / 2,
  }), obj);
  await surface.click({ position: await point(rect) });
  await surface.click({ position: await point(title), modifiers: ['Control'] });
  await surface.click({ position: await point(title), button: 'right' });
  await (await item(page)).click();
  await expect(field(page)).toHaveValue('Zone');
  await expect.poll(async () => (await scene()).objects.some(object => object.text === 'Zone')).toBe(true);
  const { objects } = await scene();
  const created = objects.find(object => object.text === 'Zone');
  expect(created.type).toBe('frame');
  expect(objects.filter(object => object.frameParentId === created.id).map(object => object.id).sort())
    .toEqual([rect.id, title.id].sort());
});

test('un retrait reçu avant l’aperçu ne peut pas exclure en silence un enfant de la sélection', async ({ page, browser, baseURL }) => {
  await olderServer(page, 'areaBatches');
  const other = await browser.newContext({ baseURL });
  try {
    const peer = await other.newPage();
    const { note, scene } = await fixture(page, peer, 'editor');
    const before = await scene();
    await canvas(page).press('Control+a');
    await canvas(page).press('Shift+F10');
    await (await item(page)).press('Enter');
    const form = dialog(page);
    await expect(form.getByLabel('Titre de la zone')).toBeVisible();
    const pos = await canvas(peer).evaluate((node, note) => ({
      x: node.clientWidth / 2 + note.x + note.w / 2,
      y: node.clientHeight / 2 + note.y + note.h / 2,
    }), note);
    await canvas(peer).click({ position: pos });
    const properties = await showObjectProperties(peer, 'Disposition et position');
    await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(note.text);
    await button(properties, 'Modifier la zone parente').click();
    await peer.getByRole('combobox', { name: 'Zone parente' }).selectOption('');
    await expect.poll(async () => (await scene()).revision).toBe(before.revision + 1);
    const edited = await scene();
    expect(edited.objects.find(item => item.id === note.id).frameParentId).toBeNull();
    await button(form, 'Prévisualiser la zone').click();
    await expect(form).toContainText('Les objets ou leurs zones ont changé');
    await expect(button(form, 'Créer la zone')).toHaveCount(0);
    expect(await scene()).toEqual(edited);
  } finally { await other.close(); }
});
