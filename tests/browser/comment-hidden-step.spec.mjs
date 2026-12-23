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

    // L’aperçu ouvert au clavier part avec sa pastille, et ne revient pas seul avec elle.
    await cover('reveal', area);
    await pin(other, inVoid).focus();
    // Seul un focus venu du clavier ouvre l’aperçu.
    await other.keyboard.press('Shift+Tab');
    await other.keyboard.press('Tab');
    await expect(pin(other, inVoid)).toBeFocused();
    await expect(other.getByRole('tooltip')).toContainText('Il manque le budget');
    await cover('hide', area);
    await expect(pin(other, inVoid)).toHaveCount(0);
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
