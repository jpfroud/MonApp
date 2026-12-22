import { expect, test } from '@playwright/test';
import { answer, bubble, button, card, drag, expectTip, field, message, panel, pin, pins, screenPoint, viewport, workshop } from './comment-support.mjs';
import { commentOption, openAtStartView, redoReady, slowReceipts, undoReady } from './support.mjs';

const surface = view => view.getByTestId('board-canvas');
const selectionTools = view => view.locator('.monapp-canvas__selection-toolbar[data-positioned]');
const middle = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });

async function select(view, { x, y }) {
  await view.mouse.click(x, y);
  await expect(selectionTools(view)).toBeVisible();
}

/** Note chaque fois qu’une pastille s’efface ou quitte la page, même le temps d’une image. */
async function watchPins(view) {
  await view.locator('.canvas-comment-pins').evaluate(layer => {
    window.pinLosses = [];
    new MutationObserver(records => {
      for (const { type, target, removedNodes } of records) {
        if (type === 'childList' ? removedNodes.length : target.matches('.comment-pin') && target.hidden) window.pinLosses.push(type);
      }
    }).observe(layer, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
  });
  return () => view.evaluate(() => window.pinLosses);
}

/** Une mesure à l’écran, une fois la vue arrivée. */
async function settled(read) {
  let last;
  await expect.poll(async () => {
    const previous = last;
    last = JSON.stringify(await read());
    return last === previous;
  }).toBe(true);
  return JSON.parse(last);
}

/** La pastille n’a pas bougé, à l’arrondi près. */
async function expectSamePlace(view, comment, before) {
  await expect.poll(async () => {
    const box = await pin(view, comment).boundingBox();
    return box ? Math.max(Math.abs(box.x - before.x), Math.abs(box.y - before.y)) : Infinity;
  }).toBeLessThanOrEqual(1);
}

test('un objet supprimé pendant une réponse laisse son fil en place, et annuler l’y rattache sans rien interrompre', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const guest = await context.newPage();
    const { note, comments, post, open } = await workshop(page, [{ view: guest, name: 'Sacha Robin', role: 'commenter' }]);
    const thread = await post(page, { text: 'Qui accueille les participants ?', objectId: note.id });
    const places = async () => new Set((await comments()).map(({ objectId, position }) => objectId ?? `${position.x} ${position.y}`));
    const attached = { objectId: note.id };
    const placeOf = async () => { const { objectId, position } = (await comments()).find(({ id }) => id === thread.id); return position ? { position } : { objectId }; };
    await open(page, guest);

    await pin(guest, thread).click();
    await expect(card(guest)).toHaveAccessibleName('Fil de Camille Martin sur « Préparer l’accueil »');
    await answer(card(guest)).pressSequentially('Je peux les acc');
    const before = { pin: await pin(guest, thread).boundingBox(), card: await card(guest).boundingBox() };
    const losses = await watchPins(guest);

    // L’objet part pendant la réponse : le fil reste où il était, la saisie continue.
    await select(page, await screenPoint(page, middle(note)));
    await page.keyboard.press('Delete');
    await expect.poll(placeOf).not.toEqual(attached);
    await expect(card(guest)).toHaveAccessibleName('Fil de Camille Martin');
    await expectSamePlace(guest, thread, before.pin);
    expect(await card(guest).boundingBox()).toEqual(before.card);
    await expect(answer(card(guest))).toBeFocused();
    await guest.keyboard.type('ueillir.');
    await expect(answer(card(guest))).toHaveValue('Je peux les accueillir.');
    await guest.keyboard.press('Enter');
    await expect(message(card(guest), 'Je peux les accueillir.')).toBeVisible();
    await expect(pin(page, thread)).toHaveAccessibleName('Ouvrir le fil de Camille Martin : 2 messages');
    expect((await places()).size).toBe(1);

    // Annuler rend l’objet et ses fils, réponse comprise ; ni le brouillon suivant ni une modification ne s’interrompent.
    await guest.keyboard.type('Et les badges ?');
    await (await commentOption(message(card(guest), 'Je peux les accueillir.'), 'Modifier')).click();
    const revision = card(guest).getByRole('textbox', { name: 'Modifier le commentaire', exact: true });
    await revision.press('End');
    await revision.pressSequentially(' Pro');
    await undoReady(page);
    await surface(page).press('Control+z');
    await expect.poll(async () => [...await places()]).toEqual([note.id]);
    await expect(card(guest)).toHaveAccessibleName('Fil de Camille Martin sur « Préparer l’accueil »');
    await expectSamePlace(guest, thread, before.pin);
    await expect(revision).toBeFocused();
    await guest.keyboard.type('mis.');
    await guest.keyboard.press('Enter');
    await expect(message(card(guest), 'Je peux les accueillir. Promis.')).toBeVisible();
    await expect(answer(card(guest))).toHaveValue('Et les badges ?');

    // Déplacé entre-temps, le fil garde sa nouvelle place quand l’objet revient.
    await select(page, await screenPoint(page, middle(note)));
    await page.keyboard.press('Delete');
    await expect.poll(placeOf).not.toEqual(attached);
    const elsewhere = { x: -40, y: 210 };
    await drag(page, pin(page, thread), await screenPoint(page, elsewhere));
    const moved = await expect.poll(placeOf).not.toEqual(attached).then(placeOf);
    await expectTip(guest, thread, moved.position);
    await undoReady(page);
    await surface(page).press('Control+z');
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${thread.boardId}`)).json()).objects.some(({ id }) => id === note.id)).toBe(true);
    expect(await placeOf()).toEqual(moved);
    await expectTip(guest, thread, moved.position);
    await expect(card(guest)).toHaveAccessibleName('Fil de Camille Martin');
    await expect(answer(card(guest))).toHaveValue('Et les badges ?');
    expect(await losses()).toEqual([]);
  } finally { await context.close(); }
});

test('un commentaire en cours d’écriture se pose où il était quand son objet est supprimé', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const guest = await context.newPage();
    const { note, comments, open } = await workshop(page, [{ view: guest, name: 'Sacha Robin', role: 'commenter' }]);
    await open(page, guest);
    const { x, y } = await screenPoint(guest, middle(note));
    await button(guest, 'Commentaire (C)').click();
    await guest.mouse.click(x, y);
    await expect(bubble(guest)).toHaveAccessibleName('Nouveau commentaire sur « Préparer l’accueil »');
    await field(bubble(guest)).pressSequentially('Prévoir des ');
    const before = await pins(guest).boundingBox();

    await select(page, await screenPoint(page, middle(note)));
    await page.keyboard.press('Delete');
    await expect(bubble(guest)).toHaveAccessibleName('Nouveau commentaire');
    expect(await pins(guest).boundingBox()).toEqual(before);
    await expect(field(bubble(guest))).toBeFocused();
    await guest.keyboard.type('badges.');
    await guest.keyboard.press('Enter');
    await expect(bubble(guest)).toHaveCount(0);
    const [comment] = await comments();
    expect(comment).toMatchObject({ text: 'Prévoir des badges.', objectId: null, position: { x: note.x + note.w - 12, y: note.y + 48 } });
    await expectSamePlace(guest, comment, before);
    await expectTip(page, comment, comment.position);
  } finally { await context.close(); }
});

test('chez la personne qui supprime, la pastille ne clignote pas et le fil ouvert garde son texte', async ({ page }) => {
  const { id, note, comments, post } = await workshop(page);
  const first = await post(page, { text: 'À préciser', objectId: note.id });
  const second = await post(page, { text: 'Et pour demain ?', objectId: note.id });
  const network = await slowReceipts(page);
  // Vue réduite : la pastille garde sa taille, donc un autre écart avec le coin de l’objet.
  const zoom = 0.5;
  await openAtStartView(page, id, { x: 0, y: 0, zoom });
  await expect(pins(page)).toHaveCount(2);
  const boxes = () => Promise.all([first, second].map(comment => pin(page, comment).boundingBox()));

  await button(page, 'Commentaires').click();
  const thread = panel(page).getByRole('article').filter({ hasText: 'À préciser' });
  await button(thread, 'Répondre').click();
  await answer(thread).fill('Je complète ce soir.');
  // Le volet a centré la vue sur l’objet, dont la première pastille mord le bord droit.
  const before = await settled(boxes);
  const losses = await watchPins(page);
  await select(page, { x: before[0].x + 12 - note.w / 2 * zoom, y: before[0].y - 12 + note.h / 2 * zoom });
  network.hold();
  await page.keyboard.press('Delete');
  await expect(selectionTools(page)).toHaveCount(0);
  await expect.poll(() => network.waiting()).toBeGreaterThan(0);
  expect(await boxes()).toEqual(before);
  await expect(answer(thread)).toHaveValue('Je complète ce soir.');
  network.resume();
  await expect(pin(page, first)).not.toHaveAttribute('data-object-id');
  await expect(pin(page, first)).toHaveAccessibleName('Ouvrir le fil de Camille Martin : 1 message');
  for (const [index, comment] of [first, second].entries()) await expectSamePlace(page, comment, before[index]);
  await expect(answer(thread)).toHaveValue('Je complète ce soir.');

  // Annuler : même attente, même place.
  await undoReady(page);
  network.hold();
  await surface(page).press('Control+z');
  await expect.poll(() => network.waiting()).toBeGreaterThan(0);
  expect(await boxes()).toEqual(before);
  network.resume();
  await expect(pin(page, first)).toHaveAccessibleName('Ouvrir le fil de Camille Martin : 1 message, sur « Préparer l’accueil »');
  for (const [index, comment] of [first, second].entries()) await expectSamePlace(page, comment, before[index]);
  await expect.poll(async () => (await comments()).map(({ objectId }) => objectId)).toEqual([note.id, note.id]);
  await answer(thread).press('Enter');
  await expect(message(thread, 'Je complète ce soir.')).toBeVisible();

  // Rétablir la suppression depuis la carte du fil : elle reste ouverte, avec son texte.
  await button(panel(page), 'Fermer le volet').click();
  await pin(page, first).click();
  await answer(card(page)).fill('Et demain matin ?');
  await redoReady(page);
  network.hold();
  await button(card(page), 'Fil suivant').press('Control+Shift+z');
  await expect.poll(() => network.waiting()).toBeGreaterThan(0);
  expect(await boxes()).toEqual(before);
  await expect(answer(card(page))).toHaveValue('Et demain matin ?');
  network.resume();
  await expect(pin(page, first)).not.toHaveAttribute('data-object-id');
  await expect(card(page)).toHaveAccessibleName('Fil de Camille Martin');
  await expect(answer(card(page))).toHaveValue('Et demain matin ?');
  for (const [index, comment] of [first, second].entries()) await expectSamePlace(page, comment, before[index]);
  expect(await losses()).toEqual([]);
});
