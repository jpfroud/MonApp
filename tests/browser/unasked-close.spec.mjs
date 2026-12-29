import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { answer, button, card, pin, screenPoint, viewport, workshop } from './comment-support.mjs';
import { acknowledgePrivateMode, openFacilitation, grantByApi, openWorkshopEntry, presentTogether, registerByApi, writeAs } from './support.mjs';
import { planBoard } from './planned-board.mjs';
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

test('un invité hésite un instant quand le post-it commenté disparaît : la suite rejoint son commentaire', async ({ browser }) => {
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
    await guest.keyboard.type('Une idée');
    await member.erase(note.id);
    await expect(thread).toHaveCount(0);
    // Plus que l’attente d’une touche isolée, moins qu’une vraie pause : « n » est aussi le raccourci d’un post-it.
    await guest.waitForTimeout(900);
    await guest.keyboard.type(' neuve, non ?', { delay: 30 });
    await expect(guest.getByLabel('Commentaire non publié')).toHaveValue('Une idée neuve, non ?');
    expect(writes).toEqual([]);
    expect((await board.scene()).objects).toEqual([]);
    // La pause finie, le clavier est de nouveau au tableau : « n » prend l’outil, et n’entre pas dans le commentaire.
    await guest.keyboard.press('Escape');
    await guest.keyboard.press('n');
    await expect(button(guest, 'Post-it (N)')).toHaveAttribute('aria-expanded', 'true');
    await expect(guest.getByLabel('Commentaire non publié')).toHaveValue('Une idée neuve, non ?');
  } finally { await board.close(); }
});

test('un invité garde un commentaire par fil, et la fin de sa phrase quand son lien est retiré', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const note = (text, x) => ({ id: randomUUID(), type: 'sticky', text, x, y: -100, w: 200, h: 200, color: '#fff1aa' });
  const [first, second] = [note('Premier', -300), note('Second', 100)];
  const board = await visitorBoard(browser, { objects: [first, second] });
  try {
    const { id, address } = await board.link({ noteComments: true });
    const guest = await board.open();
    await enterVisit(guest, address, { name: 'Invité' });
    const member = await board.member();
    const stage = await canvasStage(guest);
    const thread = guest.getByRole('dialog', { name: 'Commentaires du post-it' });
    const write = async (x, words) => {
      await button(guest, 'Commentaire (C)').click();
      await stage.click(x, 0);
      await thread.getByRole('textbox').first().click();
      await guest.keyboard.type(words);
    };
    await write(-200, 'Sur le premier');
    await member.erase(first.id);
    await expect(guest.getByLabel('Commentaire non publié')).toHaveValue('Sur le premier');
    await write(200, 'Sur le second');
    await board.revoke(id);
    await expect(thread).toHaveCount(0);
    await guest.keyboard.type(', et la fin');
    await expect(guest.getByLabel('Commentaire non publié 1 sur 2')).toHaveValue('Sur le premier');
    await expect(guest.getByLabel('Commentaire non publié 2 sur 2')).toHaveValue('Sur le second, et la fin');
    await guest.getByRole('button', { name: 'Fermer le brouillon de commentaire 1 sur 2', exact: true }).click();
    await expect(guest.getByLabel('Commentaire non publié')).toHaveValue('Sur le second, et la fin');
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
  await page.keyboard.down('c');
  for (let count = 0; count < 6; count++) { await page.waitForTimeout(count ? 60 : 300); await page.keyboard.down('c'); }
  const connectors = button(page, 'Formes et connecteurs');
  await expect(connectors).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.up('c');
  await expect(connectors).not.toHaveAttribute('aria-pressed', 'true');
  expect((await scene(page, board.path)).find(({ id }) => id === board.note.id).text).toBe(board.note.text);
});

/** Frappe sans fin pendant que `close` ferme le champ, puis une pause : rien de neuf sur le tableau. */
async function typeThrough(view, close, closed) {
  let ended = false;
  const typed = (async () => { let count = 0; while (!ended && count < 400) { await view.keyboard.type(phrase[count++ % phrase.length]); await view.waitForTimeout(45); } })();
  await view.waitForTimeout(400);
  await close();
  await closed();
  await view.waitForTimeout(1500);
  ended = true;
  await typed;
  await view.waitForTimeout(1800);
}

for (const [name, close] of [
  ['verrouillé', (page, board) => writeAs(page, board.id, { kind: 'update', objectId: board.note.id, patch: { locked: true } })],
  ['supprimé', (page, board) => writeAs(page, board.id, { kind: 'delete', objectId: board.note.id })],
]) test(`un post-it ${name} pendant que j’y écris : la suite n’agit pas sur le tableau`, async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const board = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'editor' }]);
    await board.open(page, other);
    const others = async () => (await scene(page, board.path)).filter(({ id }) => id !== board.note.id);
    const before = await others();
    const place = await screenPoint(other, { x: -250, y: -125 });
    await other.mouse.dblclick(place.x, place.y);
    const editor = other.locator('.canevif-canvas__editor');
    await expect(editor).toBeFocused();
    // La saisie reste ouverte, ou se ferme : dans les deux cas, rien d’autre ne bouge.
    await typeThrough(other, () => close(page, board), async () => {});
    expect(await others()).toEqual(before);
    await expect(other.getByRole('textbox', { name: 'Titre', exact: true })).toHaveCount(0);
  } finally { await context.close(); }
});

test('une étape masquée pendant que j’y réponds à un commentaire : la suite n’agit pas sur le tableau', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const board = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'editor' }]);
    const plan = await planBoard(page, board.id, [board.zone]);
    const thread = await board.post(page, { text: 'On garde ?', position: { x: 300, y: -80 } });
    await board.open(page, other);
    await pin(other, thread).click();
    await expect(answer(card(other))).toBeFocused();
    const before = await scene(page, board.path);
    await typeThrough(other, () => plan.cover('hide', board.zone), () => expect(card(other)).toHaveCount(0));
    expect(await scene(page, board.path)).toEqual(before);
  } finally { await context.close(); }
});

test('une activité close pendant que j’y réponds : la suite n’agit pas sur le tableau', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const board = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'editor' }]);
    await board.open(page, other);
    const region = view => view.getByRole('region', { name: 'Activités', exact: true });
    await openFacilitation(page, 'Activités');
    await button(region(page), 'Créer une activité').click();
    await region(page).getByRole('combobox', { name: 'Type d’activité', exact: true }).selectOption('words');
    await region(page).getByRole('textbox', { name: 'Question de l’activité', exact: true }).fill('Un mot ?');
    await button(region(page), 'Démarrer l’activité').click();
    await openWorkshopEntry(other, 'Activités');
    const place = await screenPoint(other, { x: -250, y: -125 });
    await other.mouse.click(place.x, place.y);
    const word = region(other).getByRole('textbox', { name: 'Mot 1', exact: true });
    await word.click();
    const before = await scene(page, board.path);
    await typeThrough(other, () => button(region(page), 'Clore l’activité').click(), () => expect(word).toHaveCount(0));
    expect(await scene(page, board.path)).toEqual(before);
  } finally { await context.close(); }
});

test('aller à un bouton juste après une lettre, sans fermer le champ : Entrée agit', async ({ page }) => {
  const board = await workshop(page);
  const first = await board.post(page, { text: 'Premier fil', position: { x: -60, y: 170 } });
  await board.post(page, { text: 'Second fil', position: { x: 60, y: 170 } });
  await board.open(page);
  await pin(page, first).click();
  await expect(answer(card(page))).toBeFocused();
  await page.keyboard.type('Brouillon');
  // Un lecteur d’écran déplace le clavier sans Tab ni clic.
  await button(card(page), 'Fil suivant').focus();
  await page.keyboard.press('Enter');
  await expect(card(page)).toContainText('Second fil');
  // Le champ du premier fil a disparu, mais la personne l’avait déjà quitté.
  await page.keyboard.press('Enter');
  await expect(card(page)).toContainText('Premier fil');
});
