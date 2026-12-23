import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { answer, boardActions, bubble, button, card, drag, field, message, panel, pin, pins, screenPoint, viewport } from './comment-support.mjs';
import { plannedBoard } from './planned-board.mjs';
import { chooseContextCommand, grantByApi, openAtStartView, openFacilitation, registerByApi } from './support.mjs';

const curtains = view => view.getByRole('img', { name: 'Étape masquée', exact: true });
const refused = 'Rien ne peut être ajouté ici tant que cette étape est masquée.';
const kept = 'Réponse gardée en brouillon dans ce fil.';

/** Une zone du plan au centre de la vue, commentée sur son post-it et dans son vide, et un post-it commenté à côté. */
async function planned(page, view, role) {
  await registerByApi(page, 'Camille Martin');
  const email = await registerByApi(view, 'Alex Bernard');
  const area = { id: randomUUID(), type: 'frame', text: 'Décision', x: -160, y: -120, w: 320, h: 240 };
  const inside = { id: randomUUID(), type: 'sticky', text: 'On garde le pilote', x: -140, y: -90, w: 120, h: 120, frameParentId: area.id };
  const beside = { id: randomUUID(), type: 'sticky', text: 'Question libre', x: 280, y: -60, w: 140, h: 140 };
  const board = await plannedBoard(page, [area, inside, beside], [area]);
  await grantByApi(page, board.id, email, role);
  const comments = async () => (await (await page.request.get(board.path)).json()).comments;
  const post = async (text, place) => {
    const response = await page.request.post(`${board.path}/comments`, { data: { text, ...place } });
    expect(response.status()).toBe(201);
    return (await response.json()).comment;
  };
  return { ...board, area, beside, comments,
    onNote: await post('Le pilote suffit-il ?', { objectId: inside.id }),
    inVoid: await post('Il manque le budget', { position: { x: 100, y: 60 } }),
    outside: await post('Qui répond ?', { objectId: beside.id }) };
}

test('une étape masquée cache ses commentaires à tout le monde et n’en reçoit aucun', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const { id, area, beside, cover, comments, inVoid, outside } = await planned(page, other, 'editor');
    await openAtStartView(page, id);
    await openAtStartView(other, id, undefined, page);
    for (const view of [page, other]) await expect(pins(view)).toHaveCount(3);
    await pin(other, inVoid).click();
    await answer(card(other)).fill('Je demande le montant');

    // La carte ouverte se ferme, le clavier revient au tableau et la réponse attend.
    await cover('hide', area);
    await expect(other.getByText(kept, { exact: true })).toBeVisible();
    await expect(card(other)).toHaveCount(0);
    await expect(other.getByTestId('board-canvas')).toBeFocused();
    for (const view of [page, other]) {
      await expect(curtains(view)).toHaveCount(1);
      await expect(pins(view)).toHaveCount(1);
      await expect(pin(view, outside)).toBeVisible();
    }

    // L’outil, le clic droit et un repère glissé sont refusés sur le rideau.
    const target = await screenPoint(other, { x: 0, y: 0 });
    await button(other, 'Commentaire (C)').click();
    await expect(button(other, 'Commentaire (C)')).toHaveAttribute('aria-pressed', 'true');
    await other.mouse.click(target.x, target.y);
    await expect(other.getByText(refused, { exact: true })).toBeVisible();
    await expect(bubble(other)).toHaveCount(0);
    await button(other, 'Sélection (V)').click();
    await expect(button(other, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
    // Le premier message s’efface de lui-même ; le second refus le ramène.
    await expect(other.getByText(refused, { exact: true })).toHaveCount(0, { timeout: 12_000 });
    await other.mouse.click(target.x, target.y, { button: 'right' });
    await chooseContextCommand(boardActions(other), 'Ajouter un commentaire');
    await expect(other.getByText(refused, { exact: true })).toBeVisible();
    await expect(bubble(other)).toHaveCount(0);
    await drag(other, pin(other, outside), target);
    await expect(pin(other, outside)).toBeVisible();

    // Le volet ne montre que le fil visible, et garde le texte qu’il ne peut pas poser au centre de la vue.
    await button(other, 'Commentaires').click();
    await expect(panel(other).getByRole('tab', { name: 'Ouverts 1', exact: true })).toBeVisible();
    await expect(message(panel(other), 'Qui répond ?')).toBeVisible();
    for (const text of ['Le pilote suffit-il ?', 'Il manque le budget']) await expect(other.getByText(text)).toHaveCount(0);
    await field(panel(other)).fill('Et le calendrier ?');
    await other.keyboard.press('Enter');
    await expect(panel(other).getByRole('alert')).toHaveText(refused);
    await expect(field(panel(other))).toHaveValue('Et le calendrier ?');
    expect((await comments()).map(({ text, objectId }) => [text, objectId])).toContainEqual(['Qui répond ?', beside.id]);
    expect(await comments()).toHaveLength(3);

    // Un lien vers un fil caché le dit, sans le montrer.
    await other.goto(`/?board=${id}#comment=${inVoid.id}`);
    await expect(other.getByText('Ce commentaire est sous une étape masquée du plan.', { exact: true })).toBeVisible();
    await expect(other.getByText('Il manque le budget')).toHaveCount(0);

    // Révélée, l’étape rend tout, la réponse commencée comprise.
    await cover('reveal', area);
    for (const view of [page, other]) await expect(pins(view)).toHaveCount(3);
    await expect(message(panel(other), 'Il manque le budget')).toBeVisible();
    await pin(other, inVoid).click();
    await expect(answer(card(other))).toHaveValue('Je demande le montant');
  } finally { await context.close(); }
});

test('pendant une présentation commune, les commentaires d’une étape masquée se taisent', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const viewer = await context.newPage();
    const { id, area, cover } = await planned(page, viewer, 'viewer');
    await openAtStartView(page, id);
    await openAtStartView(viewer, id, undefined, page);
    await openFacilitation(page, 'Lancer une présentation commune');
    await button(viewer, 'Rejoindre la présentation').click();
    await button(page, 'Commentaires des participants').click();
    await button(viewer, 'Commentaires de la zone').click();
    const zone = viewer.getByRole('region', { name: 'Commentaires de la zone', exact: true });
    for (const text of ['Le pilote suffit-il ?', 'Il manque le budget']) await expect(zone.getByText(text, { exact: true })).toBeVisible();
    await cover('hide', area);
    await expect(curtains(viewer)).toHaveCount(1);
    await expect(zone.getByText('Les commentaires sont masqués avec l’étape.', { exact: true })).toBeVisible();
    for (const text of ['Le pilote suffit-il ?', 'Il manque le budget']) await expect(viewer.getByText(text)).toHaveCount(0);
    await cover('reveal', area);
    await expect(zone.getByText('Il manque le budget', { exact: true })).toBeVisible();
  } finally { await context.close(); }
});

test('pendant une présentation commune, rien ne se publie sous le rideau, et le texte commencé attend', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const guest = await context.newPage();
    const { id, area, cover, comments } = await planned(page, guest, 'commenter');
    await openAtStartView(page, id);
    await openAtStartView(guest, id, undefined, page);
    await openFacilitation(page, 'Lancer une présentation commune');
    await button(guest, 'Rejoindre la présentation').click();
    await button(page, 'Commentaires des participants').click();
    await button(guest, 'Commentaires de la zone').click();
    const zone = guest.getByRole('region', { name: 'Commentaires de la zone', exact: true });
    const text = zone.getByRole('textbox', { name: 'Nouveau commentaire ancré à la zone' });
    await text.fill('Je valide');
    await expect(button(zone, 'Publier')).toBeEnabled();
    await cover('hide', area);
    await expect(zone.getByText(refused, { exact: true })).toBeVisible();
    await expect(button(zone, 'Publier')).toBeDisabled();
    await cover('reveal', area);
    await expect(zone.getByText(refused, { exact: true })).toHaveCount(0);
    await expect(text).toHaveValue('Je valide');
    expect((await comments()).map(comment => comment.text)).not.toContain('Je valide');
    await button(zone, 'Publier').click();
    await expect(zone.getByText('Commentaire publié.', { exact: true })).toBeVisible();
  } finally { await context.close(); }
});

test('une étape masquée rend le clavier au volet, pas à l’objet choisi, et ne le reprend pas en revenant', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const { id, area, beside, path, cover, inVoid, outside } = await planned(page, other, 'editor');
    await openAtStartView(other, id, undefined, page);
    const besideText = async () => (await (await page.request.get(path)).json()).objects.find(object => object.id === beside.id).text;
    const thread = comment => panel(other).locator(`[data-thread-id="${comment.id}"]`);

    // Alex répond dans le volet, un post-it visible étant choisi.
    const note = await screenPoint(other, { x: beside.x + 20, y: beside.y + 20 });
    await other.mouse.click(note.x, note.y);
    await expect(other.getByTestId('canvas-typing-field')).toBeFocused();
    await button(other, 'Commentaires').click();
    await panel(other).getByRole('checkbox', { name: 'Objet sélectionné uniquement' }).uncheck();
    await button(thread(inVoid), 'Répondre').click();
    await answer(thread(inVoid)).fill('Je demande');

    // L’étape se masque : la suite de la frappe n’écrit dans aucun objet.
    await cover('hide', area);
    await expect(other.getByText(kept, { exact: true })).toBeVisible();
    await expect(thread(inVoid)).toHaveCount(0);
    await expect(thread(outside)).toBeFocused();
    await other.keyboard.type(' le montant');
    await other.keyboard.press('Backspace');
    await expect(thread(outside)).toBeFocused();
    expect(await besideText()).toBe('Question libre');

    // Elle revient pendant qu’Alex écrit ailleurs : la réponse attend sans prendre le clavier.
    await field(panel(other)).fill('Autre sujet');
    await cover('reveal', area);
    await expect(thread(inVoid)).toBeVisible();
    await expect(field(panel(other))).toBeFocused();
    await button(thread(inVoid), 'Répondre').click();
    await expect(answer(thread(inVoid))).toHaveValue('Je demande');
    expect(await besideText()).toBe('Question libre');
  } finally { await context.close(); }
});

test('la bulle, l’aperçu et le lien d’un fil caché ne reviennent pas d’eux-mêmes avec l’étape', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const { id, area, cover, inVoid } = await planned(page, other, 'editor');
    await openAtStartView(other, id, undefined, page);
    const target = await screenPoint(other, { x: 20, y: 90 });
    await button(other, 'Commentaire (C)').click();
    await expect(button(other, 'Commentaire (C)')).toHaveAttribute('aria-pressed', 'true');
    await other.mouse.click(target.x, target.y);
    await expect(field(bubble(other))).toBeFocused();
    await other.keyboard.type('Une idée');
    await cover('hide', area);
    await expect(other.getByText('Brouillon gardé : il revient au prochain commentaire.', { exact: true })).toBeVisible();
    await expect(bubble(other)).toHaveCount(0);

    // L’aperçu ouvert au survol part avec sa pastille, et ne revient pas seul avec elle.
    await cover('reveal', area);
    await pin(other, inVoid).hover();
    await expect(other.getByRole('tooltip')).toContainText('Il manque le budget');
    await cover('hide', area);
    await expect(pin(other, inVoid)).toHaveCount(0);
    await other.mouse.move(viewport.width / 2 + 200, 90);
    await cover('reveal', area);
    await expect(pin(other, inVoid)).toBeVisible();
    await expect(other.getByRole('tooltip')).toHaveCount(0);
    await cover('hide', area);
    await expect(pin(other, inVoid)).toHaveCount(0);

    // La page s’ouvre directement sur le lien d’un fil caché.
    await other.goto('about:blank');
    await other.goto(`/?board=${id}#comment=${inVoid.id}`);
    await expect(other.getByText('Ce commentaire est sous une étape masquée du plan.', { exact: true })).toBeVisible();
    await field(panel(other)).fill('En attendant');
    await cover('reveal', area);
    await expect(message(panel(other), 'Il manque le budget')).toBeVisible();
    await expect(field(panel(other))).toBeFocused();
  } finally { await context.close(); }
});

/** Une étape masquée rangée dans une zone : un post-it, avec un fil posé près de son bord gauche. */
async function nested(page, view) {
  await registerByApi(page, 'Camille Martin');
  const email = await registerByApi(view, 'Alex Bernard');
  const outer = { id: randomUUID(), type: 'frame', text: 'Atelier', x: -300, y: -200, w: 600, h: 400 };
  const step = { id: randomUUID(), type: 'sticky', text: 'La réponse', x: -100, y: -80, w: 160, h: 160, frameParentId: outer.id };
  const board = await plannedBoard(page, [outer, step], [step]);
  await grantByApi(page, board.id, email, 'editor');
  const post = async (text, position) => {
    const response = await page.request.post(`${board.path}/comments`, { data: { text, position } });
    expect(response.status()).toBe(201);
    return (await response.json()).comment;
  };
  return { ...board, step, post, thread: await post('Trop cher', { x: -90, y: 0 }) };
}

/** Retient les messages du serveur que l’on désigne, puis les rend dans l’ordre. */
async function heldMessages(page) {
  let held;
  const waiting = [];
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    socket.connectToServer().onMessage(wire => {
      if (held?.(JSON.parse(String(wire)))) waiting.push(() => socket.send(wire));
      else socket.send(wire);
    });
  });
  return { hold: test => { held = test; }, count: () => waiting.length, release() { held = undefined; for (const send of waiting.splice(0)) send(); } };
}

test('une étape masquée que l’on déplace ne montre ses commentaires à aucun moment', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const { id, path, step, post, cover, thread } = await nested(page, other);
    await cover('hide', step);
    const [mover, watcher] = [await heldMessages(page), await heldMessages(other)];
    await openAtStartView(page, id);
    await openAtStartView(other, id, undefined, page);
    const places = {};
    for (const view of [page, other]) {
      await button(view, 'Commentaires').click();
      await expect(panel(view).getByRole('tab', { name: 'Ouverts 0', exact: true })).toBeVisible();
      await expect(curtains(view)).toHaveCount(1);
      places[view === page ? 'page' : 'other'] = (await curtains(view).boundingBox()).x;
    }
    const secret = view => view.getByText('Trop cher');
    const title = await screenPoint(page, { x: -200, y: 150 });

    // Camille déplace la zone ; sa page montre le rideau à sa nouvelle place avant la réponse du serveur.
    mover.hold(() => true);
    watcher.hold(({ type }) => type !== 'comment');
    await page.mouse.click(title.x, title.y);
    await page.mouse.down();
    await page.mouse.move(title.x + 200, title.y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await curtains(page).boundingBox()).x).toBeGreaterThan(places.page + 100);
    await expect(secret(page)).toHaveCount(0);
    await expect(pins(page)).toHaveCount(0);

    // Chez Alex, la nouvelle place du fil arrive avant celle du rideau. Le repère suivant prouve qu’elle est lue.
    await expect.poll(async () => (await (await page.request.get(path)).json()).comments[0].position.x).toBeGreaterThan(thread.position.x + 100);
    await post('Repère', { x: 0, y: 260 });
    await expect(pins(other)).toHaveCount(1);
    await expect(secret(other)).toHaveCount(0);
    expect((await curtains(other).boundingBox()).x).toBeCloseTo(places.other, 0);

    // Les messages retenus arrivent : le rideau et son fil se retrouvent, puis l’étape révélée le rend à sa nouvelle place.
    mover.release();
    watcher.release();
    await expect.poll(async () => (await curtains(other).boundingBox()).x).toBeGreaterThan(places.other + 100);
    for (const view of [page, other]) {
      await expect(pins(view)).toHaveCount(1);
      await expect(secret(view)).toHaveCount(0);
    }
    await cover('reveal', step);
    for (const view of [page, other]) await expect(message(panel(view), 'Trop cher')).toBeVisible();
  } finally { await context.close(); }
});

test('supprimer une zone qui contient une étape masquée prévient que ses commentaires reparaîtront', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const { id, step, cover, thread } = await nested(page, other);
    await openAtStartView(page, id);
    await openAtStartView(other, id, undefined, page);
    await expect(pin(page, thread)).toBeVisible();
    const dialog = page.getByRole('dialog', { name: 'Supprimer la zone « Atelier » ?' });
    const warning = dialog.getByText('Son contenu comprend une étape masquée : la supprimer rendra visibles par tout le monde les commentaires qu’elle cache.', { exact: true });
    const inside = await screenPoint(page, { x: -200, y: 150 });
    const ask = async () => {
      await page.mouse.click(inside.x, inside.y);
      await page.keyboard.press('Delete');
      await expect(dialog).toBeVisible();
    };

    // Rien n’est caché : la question reste celle d’avant.
    await ask();
    await expect(warning).toHaveCount(0);
    await button(dialog, 'Annuler').click();
    await cover('hide', step);
    for (const view of [page, other]) await expect(pins(view)).toHaveCount(0);
    await ask();
    await expect(warning).toBeVisible();
    await button(dialog, 'Zone et son contenu').click();
    for (const view of [page, other]) {
      await expect(curtains(view)).toHaveCount(0);
      await expect(pin(view, thread)).toBeVisible();
    }
  } finally { await context.close(); }
});
