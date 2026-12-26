import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, openAtStartView, registerByApi, undoReady } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const surface = page => page.getByTestId('board-canvas');
const editor = page => page.getByTestId('canvas-text-editor');
/** Champ invisible qui attend la première touche : une touche morte ou une saisie composée y commence sans se perdre. */
const waiting = page => page.getByTestId('canvas-typing-field');
const note = (id, fields) => ({ id, type: 'sticky', x: 0, y: 0, w: 120, h: 120, text: 'idée ', color: '#ffeb84', ...fields });

async function open(page, objects) {
  await registerByApi(page, 'Anne Frappe');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Frappe directe', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, board.id);
  const area = await surface(page).boundingBox();
  return {
    id: board.id,
    scene: async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects,
    text: async id => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(object => object.id === id)?.text,
    at: (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y],
    click: (x, y) => page.mouse.click(area.x + area.width / 2 + x, area.y + area.height / 2 + y),
  };
}

test('taper sur un objet sélectionné complète son texte dès le premier caractère', async ({ page }) => {
  // « n », « e » et « 1 » sont aussi des raccourcis ; « é » et « ê » arrivent sans touche imprimable, comme une dictée.
  const words = ['note', 'Nuance', 'été', 'être', '1er', 'eraser'];
  const objects = words.map((word, index) => note(`frappe-${index}`, { x: -390 + index * 130, y: -60 }));
  const { scene, text, click } = await open(page, objects);
  for (const [index, word] of words.entries()) {
    await click(-330 + index * 130, 40);
    await expect(waiting(page)).toBeFocused();
    await page.keyboard.type(word);
    await expect(editor(page)).toHaveValue(`idée ${word}`);
    await page.keyboard.press('Escape');
    await expect.poll(() => text(`frappe-${index}`)).toBe(`idée ${word}`);
  }
  expect(await scene()).toHaveLength(words.length);
  await expect(button(page, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
});

test('une saisie composée continue dans le champ où elle a commencé', async ({ page }) => {
  const { text, click } = await open(page, [note('compose')]);
  await click(60, 100);
  await expect(waiting(page)).toBeFocused();
  // Changer de champ en cours de composition la couperait : l’éditeur doit être ce même élément.
  await waiting(page).evaluate(field => {
    window.composing = field;
    field.dispatchEvent(new CompositionEvent('compositionstart', { data: '', bubbles: true }));
  });
  await expect(editor(page)).toBeFocused();
  expect(await editor(page).evaluate(field => field === window.composing)).toBe(true);
  await page.keyboard.insertText('漢');
  await editor(page).evaluate(field => field.dispatchEvent(new CompositionEvent('compositionend', { data: '漢', bubbles: true })));
  await expect(editor(page)).toHaveValue('idée 漢');
  await page.keyboard.press('Escape');
  await expect.poll(() => text('compose')).toBe('idée 漢');
});

test('après une touche morte, la lettre accentuée s’écrit dans l’objet, et un seul « Annuler » efface la saisie', async ({ page }) => {
  const { text, click } = await open(page, [note('composee')]);
  await click(60, 100);
  await expect(waiting(page)).toBeFocused();
  await waiting(page).evaluate(field => {
    for (const type of ['keydown', 'keyup']) field.dispatchEvent(new KeyboardEvent(type, { key: 'Dead', code: 'BracketLeft', bubbles: true, cancelable: true }));
  });
  await expect(waiting(page)).toBeFocused();
  await page.keyboard.insertText('ê');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('tre là');
  await expect(editor(page)).toHaveValue('idée être là');
  await page.keyboard.press('Escape');
  await expect.poll(() => text('composee')).toBe('idée être là');
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => text('composee')).toBe('idée ');
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
});

test('« + » et « - » règlent le zoom, même quand un objet est sélectionné', async ({ page }) => {
  const { text, click } = await open(page, [note('zoom')]);
  const zoom = page.locator('.zoom-percent');
  await click(60, 100);
  await expect(waiting(page)).toBeFocused();
  await page.keyboard.press('+');
  await expect(zoom).toHaveText('120%');
  await page.keyboard.press('-');
  await expect(zoom).toHaveText('100%');
  await expect(editor(page)).toHaveCount(0);
  expect(await text('zoom')).toBe('idée ');
});

test('une forme juste posée reçoit la frappe', async ({ page }) => {
  const { scene } = await open(page, []);
  await button(page, 'Formes et connecteurs').click();
  await button(page.getByRole('group', { name: 'Formes et connecteurs' }), 'Losange').click();
  await expect.poll(async () => (await scene()).length).toBe(1);
  await page.keyboard.type('Oui ou non');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await scene())[0].text).toBe('Oui ou non');
});

test('sans objet inscriptible seul sélectionné, les lettres restent des raccourcis', async ({ page }) => {
  const objects = [note('a', { x: -260 }), note('b', { x: -60 }), note('verrou', { x: 140, locked: true })];
  const { scene, click } = await open(page, objects);
  const before = await scene();
  const palette = page.getByRole('group', { name: 'Créer un post-it', exact: true });
  const shortcuts = async () => {
    await page.keyboard.press('n');
    await expect(palette).toBeVisible();
    await page.keyboard.press('v');
    await expect(palette).toHaveCount(0);
    await expect(editor(page)).toHaveCount(0);
  };
  await click(0, -200);
  await shortcuts();
  await click(-200, 60);
  await page.keyboard.down('Shift');
  await click(0, 60);
  await page.keyboard.up('Shift');
  await shortcuts();
  await click(0, -200);
  await click(200, 60);
  await shortcuts();
  expect(await scene()).toEqual(before);
});

test('une lettre maintenue garde son geste, et la même lettre tapée s’écrit', async ({ page }) => {
  const { text, click } = await open(page, [note('geste')]);
  const connectors = button(page, 'Formes et connecteurs');
  await click(60, 100);
  await expect(waiting(page)).toBeFocused();
  await page.keyboard.down('c');
  await expect(editor(page)).toHaveValue('idée c');
  await expect(editor(page)).toHaveCount(0);
  await expect(connectors).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.up('c');
  await expect(connectors).not.toHaveAttribute('aria-pressed', 'true');
  expect(await text('geste')).toBe('idée ');
  await expect(waiting(page)).toBeFocused();
  await page.keyboard.type('chez');
  await page.keyboard.press('Escape');
  await expect.poll(() => text('geste')).toBe('idée chez');
});

test('une lettre répétée par un clavier vif, puis relâchée, s’écrit une fois', async ({ page }) => {
  const { text, click } = await open(page, [note('vif')]);
  await click(60, 100);
  await expect(waiting(page)).toBeFocused();
  await page.keyboard.down('c');
  // Appuyer sans relâcher envoie une répétition, comme un clavier réglé au plus court.
  await page.keyboard.down('c');
  await page.keyboard.up('c');
  await expect(editor(page)).toHaveValue('idée c');
  await page.keyboard.type('hef');
  await page.keyboard.press('Escape');
  await expect.poll(() => text('vif')).toBe('idée chef');
});

test('parcourir les objets au clavier rend le curseur au tableau, et la frappe va à l’objet atteint', async ({ page }) => {
  const { text, click } = await open(page, [note('gauche', { x: -200 }), note('droite', { x: 60 })]);
  await click(-140, 100);
  await expect(waiting(page)).toBeFocused();
  await page.keyboard.press('Alt+ArrowRight');
  await expect(surface(page)).toBeFocused();
  await expect(waiting(page)).toHaveCount(0);
  await page.keyboard.type('suite');
  await expect(editor(page)).toHaveValue('idée suite');
  await page.keyboard.press('Escape');
  await expect.poll(() => text('droite')).toBe('idée suite');
  expect(await text('gauche')).toBe('idée ');
});

test('une carte choisie reçoit la frappe dans son titre', async ({ page }) => {
  const { text, click } = await open(page, [{ id: 'carte', type: 'card', x: 0, y: 0, w: 260, h: 160, text: 'Budget' }]);
  await click(130, 140);
  await expect(waiting(page)).toBeFocused();
  await page.keyboard.type('s du voyage');
  await expect(editor(page)).toHaveValue('Budgets du voyage');
  await page.keyboard.press('Escape');
  await expect.poll(() => text('carte')).toBe('Budgets du voyage');
});

test.describe('au doigt', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('choisir un objet n’ouvre pas le clavier', async ({ page }) => {
    const { at, text } = await open(page, [note('doigt', { x: -60, y: -60 })]);
    await page.touchscreen.tap(...at(0, 0));
    await expect(page.locator('.canevif-canvas__selection-toolbar')).toBeVisible();
    await expect(waiting(page)).toHaveCount(0);
    await expect(editor(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement.tagName)).not.toBe('TEXTAREA');
    expect(await text('doigt')).toBe('idée ');
  });
});

test('rien ne s’écrit en lecture seule, ni sur un objet verrouillé entre-temps par une autre personne', async ({ page, browser, baseURL }) => {
  const { id, scene, click } = await open(page, [note('partagee'), note('libre', { x: 200 })]);
  await click(60, 100);
  await expect(waiting(page)).toBeFocused();
  const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
  const peer = connectBoard(baseURL, id, `${session.name}=${session.value}`);
  try {
    const { draftScope } = await peer.next(message => message.type === 'snapshot');
    const op = { id: randomUUID(), kind: 'update', objectId: 'partagee', patch: { locked: true } };
    peer.send({ type: 'op', draftScope, op });
    await peer.next(message => message.op?.id === op.id);
  } finally { await peer.close(); }
  await expect(waiting(page)).toHaveCount(0);
  await expect(surface(page)).toBeFocused();
  await click(60, 100);
  await page.keyboard.press('b');
  await expect(editor(page)).toHaveCount(0);

  const context = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Sacha Lecture');
    await grantByApi(page, id, email, 'viewer');
    await reader.goto(`/?board=${id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const area = await surface(reader).boundingBox();
    const spot = [area.x + area.width / 2 + 260, area.y + area.height / 2 + 100];
    await reader.mouse.move(...spot);
    const unselected = await surface(reader).screenshot();
    await reader.mouse.click(...spot);
    // Le contour montre que la note est bien choisie : sinon, ne rien écrire ne prouverait rien.
    await expect.poll(async () => unselected.equals(await surface(reader).screenshot())).toBe(false);
    await reader.keyboard.type('note');
    await expect(waiting(reader)).toHaveCount(0);
    await expect(editor(reader)).toHaveCount(0);
  } finally { await context.close(); }
  expect((await scene()).map(object => object.text)).toEqual(['idée ', 'idée ']);
});
