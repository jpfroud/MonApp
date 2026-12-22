import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, contextCommand, grantByApi, openBoardSearch, registerByApi, showObjectProperties } from './support.mjs';

const label = 'Créer une zone autour de la sélection';
const button = (where, name) => where.getByRole('button', { name, exact: true });
// Le menu de la sélection range la création d’une zone dans « Ajouter à ».
const item = page => contextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Nouvelle zone');
const dialog = page => page.getByRole('dialog', { name: label, exact: true });
const canvas = page => page.getByTestId('board-canvas');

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

test('entourer plusieurs objets et un cadre sans déplacer le contenu, annuler, rétablir et rouvrir', async ({ page, browser, baseURL }) => {
  const other = await browser.newContext({ baseURL });
  try {
    const peer = await other.newPage();
    const { id, frame, note, rect, title, scene } = await fixture(page, peer);
    const before = await scene();
    const form = await begin(page);
    expect(await scene()).toEqual(before);
    await button(form, 'Créer la zone').click();
    await expect(form).toHaveCount(0);
    const parent = async () => (await scene()).objects.find(object => object.text === 'Atelier complet');
    await expect.poll(parent).toMatchObject({ type: 'frame', x: -407, y: -102, w: 731, h: 284 });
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
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(parent).toBeUndefined();
    await check(null);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(parent).toMatchObject({ type: 'frame' });
    const restored = await parent();
    expect(restored.id).not.toBe(first.id);
    await check(restored.id);
    await load(page, id);
    await expect((await openBoardSearch(page)).locator('.outline-list')).toContainText('Atelier complet');
    await check(restored.id);
    await canvas(peer).press('Control+a');
    await canvas(peer).press('Shift+F10');
    await expect(await item(peer)).toHaveCount(0);
  } finally { await other.close(); }
});

test('la création depuis les propriétés peut être annulée sans toucher aux objets', async ({ page }) => {
  const { scene } = await fixture(page);
  const before = await scene();
  await canvas(page).press('Control+a');
  await canvas(page).press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
  const trigger = button(page.getByRole('complementary', { name: 'Propriétés', exact: true }), label);
  await trigger.click();
  await button(dialog(page), 'Annuler').click();
  await expect(trigger).toBeFocused();
  expect(await scene()).toEqual(before);
});

test('le regroupement mixte reste absent sur un serveur antérieur', async ({ page }) => {
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    server.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type !== 'snapshot') return socket.send(raw);
      delete message.parentAreas;
      socket.send(JSON.stringify(message));
    });
  });
  await fixture(page);
  await canvas(page).press('Control+a');
  await canvas(page).press('Shift+F10');
  await expect(page.getByRole('menu', { name: 'Actions de la sélection', exact: true })).toBeVisible();
  await expect(await item(page)).toHaveCount(0);
});

test('un enfant déplacé par un collègue pendant l’aperçu protège toute la sélection', async ({ page, browser, baseURL }) => {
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
    await expect(form).toContainText('Les objets ou leurs cadres ont changé');
    expect(await scene()).toEqual(edited);
  } finally { await other.close(); }
});

test('le clic droit offre aussi le cadre unique pour deux objets autonomes sans cadre préexistant', async ({ page }) => {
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
  const form = dialog(page);
  await expect(form).toContainText('2 objets');
  await expect(form).not.toContainText('pages indépendantes');
  await button(form, 'Prévisualiser la zone').click();
  await button(form, 'Créer la zone').click();
  await expect(form).toHaveCount(0);
  const { objects } = await scene();
  const created = objects.find(object => object.text === 'Nouvelle zone');
  expect(created.type).toBe('frame');
  expect(objects.filter(object => object.frameParentId === created.id).map(object => object.id).sort())
    .toEqual([rect.id, title.id].sort());
});

test('un retrait reçu avant l’aperçu ne peut pas exclure en silence un enfant de la sélection', async ({ page, browser, baseURL }) => {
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
    await expect(form).toContainText('Les objets ou leurs cadres ont changé');
    await expect(button(form, 'Créer la zone')).toHaveCount(0);
    expect(await scene()).toEqual(edited);
  } finally { await other.close(); }
});
