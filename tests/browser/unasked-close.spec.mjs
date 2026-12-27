import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { answer, button, card, pin, screenPoint, viewport, workshop } from './comment-support.mjs';
import { acknowledgePrivateMode, openFacilitation, grantByApi, presentTogether, registerByApi } from './support.mjs';
import { canvasStage, enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

// « t » ouvrait le panneau Texte, l’espace posait un texte commun, et une lettre s’écrivait dans l’objet choisi.
const phrase = ' chacun note trois points puis range ensemble';
const scene = async (page, path) => (await (await page.request.get(path)).json()).objects.map(({ id, type, text }) => ({ id, type, text }));

for (const [name, close] of [
  ['une présentation commune', async page => { await presentTogether(page); }],
  ['le mode privé', async page => { await openFacilitation(page, 'Mode privé'); await button(page, 'Lancer le mode privé').click(); }],
  ['la suppression du fil', async (page, { path }, thread) => { expect((await page.request.delete(`${path}/comments/${thread.id}?expectedVersion=${thread.version}`)).ok()).toBe(true); }],
]) test(`${name} ferme un commentaire en pleine frappe : la suite n’agit pas sur le tableau`, async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  for (const each of [context, page.context()]) await acknowledgePrivateMode(each);
  try {
    const other = await context.newPage();
    const board = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'editor' }]);
    const thread = await board.post(page, { text: 'Une idée par personne', objectId: board.note.id });
    await board.open(page, other);
    // Le post-it reste choisi derrière la carte : c’est lui qui recevait les lettres.
    await pin(other, thread).click();
    await expect(answer(card(other))).toBeFocused();
    const before = await scene(page, board.path);
    let ended = false;
    const typed = (async () => { let count = 0; while (!ended && count < 400) { await other.keyboard.type(phrase[count++ % phrase.length]); await other.waitForTimeout(45); } })();
    await other.waitForTimeout(400);
    await close(page, board, thread);
    await expect(card(other)).toHaveCount(0);
    await other.waitForTimeout(1500);
    ended = true;
    await typed;
    await other.waitForTimeout(1800);
    expect(await scene(page, board.path)).toEqual(before);
    await expect(other.getByRole('textbox', { name: 'Titre', exact: true })).toHaveCount(0);
    await expect(other.locator('.canevif-canvas__editor')).toHaveCount(0);
  } finally { await context.close(); }
});

test('la suite d’un commentaire fermé par une présentation revient avec son brouillon', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const board = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'editor' }]);
    const thread = await board.post(page, { text: 'Une idée par personne', position: { x: -60, y: 170 } });
    await board.open(page, other);
    // Un post-it commun reste choisi : la suite ne doit pas s’y écrire, ni un « h » prendre le laser.
    const place = await screenPoint(other, { x: -250, y: -125 });
    await other.mouse.click(place.x, place.y);
    await expect(other.locator('.canevif-canvas__selection-toolbar[data-positioned]')).toBeVisible();
    const before = await scene(page, board.path);
    await pin(other, thread).click();
    await expect(answer(card(other))).toBeFocused();
    await other.keyboard.type('Début');
    const words = phrase.repeat(3);
    await Promise.all([other.keyboard.type(words, { delay: 40 }), presentTogether(page)]);
    await expect(card(other)).toHaveCount(0);
    await other.waitForTimeout(1800);
    await button(page, 'Terminer la présentation').click();
    await expect(pin(other, thread)).toBeVisible();
    await pin(other, thread).click();
    await expect(answer(card(other))).toHaveValue('Début' + words);
    expect(await scene(page, board.path)).toEqual(before);
    await expect(button(other, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
  } finally { await context.close(); }
});

test('un invité écrit un commentaire quand le post-it disparaît : la suite ne pose rien', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const note = { id: randomUUID(), type: 'sticky', text: 'À commenter', x: -100, y: -100, w: 200, h: 200, color: '#fff1aa' };
  const board = await visitorBoard(browser, { objects: [note] });
  try {
    const { address } = await board.link({ noteComments: true });
    const guest = await board.open();
    await enterVisit(guest, address, { name: 'Invité' });
    const writes = board.watchWrites(guest);
    const member = await board.member();
    await button(guest, 'Commentaire (C)').click();
    await (await canvasStage(guest)).click(0, 0);
    const thread = guest.getByRole('dialog', { name: 'Commentaires du post-it' });
    await thread.getByRole('textbox').first().click();
    let ended = false;
    const typed = (async () => { let count = 0; while (!ended && count < 400) { await guest.keyboard.type(phrase[count++ % phrase.length]); await guest.waitForTimeout(45); } })();
    await guest.waitForTimeout(400);
    await member.erase(note.id);
    await guest.waitForTimeout(2000);
    ended = true;
    await typed;
    await guest.waitForTimeout(800);
    expect(writes).toEqual([]);
    expect((await board.scene()).objects).toEqual([]);
  } finally { await board.close(); }
});

test('« Texte non ajouté » ne se ferme que par un bouton : ni Échap, ni un clic à côté', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport });
  try {
    const other = await context.newPage();
    const board = await workshop(page);
    const email = await registerByApi(other, 'Alex Bernard');
    await grantByApi(page, board.id, email, 'editor');
    await board.open(page, other);
    const box = await other.getByTestId('board-canvas').boundingBox();
    await other.mouse.dblclick(box.x + box.width / 2 - 250, box.y + box.height / 2 - 125);
    await expect(other.locator('.canevif-canvas__editor')).toBeVisible();
    await other.keyboard.type(' et mes mots');
    await grantByApi(page, board.id, email, 'viewer');
    const returned = other.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
    await expect(returned).toBeVisible();
    const text = await returned.getByRole('textbox').inputValue();
    expect(text).toContain('et mes mots');
    for (let count = 0; count < 4; count++) await other.keyboard.press('Escape');
    await other.mouse.click(8, 8);
    await other.waitForTimeout(300);
    await expect(returned.getByRole('textbox')).toHaveValue(text);
    await returned.locator('.dialog-actions').getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(returned).toHaveCount(0);
  } finally { await context.close(); }
});

test('une lettre tenue sur un objet choisi reste un geste', async ({ page }) => {
  const board = await workshop(page);
  await board.open(page);
  const place = await screenPoint(page, { x: -250, y: -125 });
  await page.mouse.click(place.x, place.y);
  await expect(page.locator('.canevif-canvas__selection-toolbar[data-positioned]')).toBeVisible();
  // Le clavier répète la lettre avant que le geste soit reconnu.
  await page.keyboard.down('x');
  for (let count = 0; count < 6; count++) { await page.waitForTimeout(count ? 60 : 300); await page.keyboard.down('x'); }
  await expect(page.getByTestId('canvas-object-preview')).toBeVisible();
  await page.keyboard.up('x');
  expect((await scene(page, board.path)).find(({ id }) => id === board.note.id).text).toBe(board.note.text);
});
