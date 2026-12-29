import { expect, test } from '@playwright/test';
import { answer, boardActions, bubble, button, card, drag, expectTip, field, message, objectActions, panel, pin, pins, screenPoint, viewport, workshop } from './comment-support.mjs';
import { acknowledgePrivateMode, chooseContextCommand, commentOption, contextCommand, openFacilitation } from './support.mjs';

test.use({ viewport, reducedMotion: 'reduce' });

test('la tuile Commentaire et le clic droit dans le vide posent un repère à cet endroit, vu par tous', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const { note, comments, open } = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'viewer' }]);
    await open(page, other);
    const last = async count => {
      await expect.poll(async () => (await comments()).length).toBe(count);
      return (await comments()).at(-1);
    };
    const chooseTool = async () => {
      await button(page, 'Texte (T)').click();
      return button(page.getByRole('group', { name: 'Ajouter du texte', exact: true }), 'Commentaire');
    };

    // L’outil, glissé dans le vide. Rien ne part avant Entrée.
    const dropped = { x: 40, y: 190 };
    await drag(page, await chooseTool(), await screenPoint(page, dropped));
    await expect(field(bubble(page))).toBeFocused();
    expect(await comments()).toEqual([]);
    await page.keyboard.type('Prévoir un café ici');
    await page.keyboard.press('Enter');
    const first = await last(1);
    expect(first).toMatchObject({ text: 'Prévoir un café ici', objectId: null, position: dropped, parentId: null });
    await expect(bubble(page)).toHaveCount(0);
    await expect(pin(page, first)).toBeFocused();
    for (const view of [page, other]) await expectTip(view, first, dropped);

    // Le clic droit dans le vide.
    const clicked = { x: -260, y: 150 };
    const at = await screenPoint(page, clicked);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await chooseContextCommand(boardActions(page), 'Ajouter un commentaire');
    await expect(field(bubble(page))).toBeFocused();
    await page.keyboard.type('Garder ce coin libre');
    await button(bubble(page), 'Envoyer').click();
    const second = await last(2);
    expect(second).toMatchObject({ text: 'Garder ce coin libre', objectId: null, position: clicked });
    for (const view of [page, other]) await expectTip(view, second, clicked);

    // Dans le vide d’une zone aussi, le repère reste où l’on a cliqué.
    const inside = { x: 380, y: -20 };
    const zoned = await screenPoint(page, inside);
    await page.mouse.click(zoned.x, zoned.y, { button: 'right' });
    await chooseContextCommand(objectActions(page), 'Ajouter un commentaire');
    await expect(field(bubble(page))).toBeFocused();
    await page.keyboard.type('Une décision par ligne');
    await page.keyboard.press('Enter');
    const third = await last(3);
    expect(third).toMatchObject({ objectId: null, position: inside });

    // L’outil sans glisser : au centre de la vue. Glissé sur un objet : lié à lui.
    await (await chooseTool()).click();
    await expect(field(bubble(page))).toBeFocused();
    await page.keyboard.type('Au centre');
    await page.keyboard.press('Enter');
    expect(await last(4)).toMatchObject({ text: 'Au centre', position: { x: 0, y: 0 } });
    await drag(page, await chooseTool(), await screenPoint(page, { x: note.x + 60, y: note.y + 70 }));
    await expect(bubble(page)).toHaveAccessibleName(`Nouveau commentaire sur « ${note.text} »`);
    await page.keyboard.type('Qui s’en charge ?');
    await page.keyboard.press('Enter');
    const linked = await last(5);
    expect(linked).toMatchObject({ objectId: note.id, text: 'Qui s’en charge ?' });
    expect(linked).not.toHaveProperty('position');
    for (const view of [page, other]) await expect(pins(view).filter({ visible: true })).toHaveCount(5);
  } finally { await context.close(); }
});

test('un fil se répond sur sa carte, se déplace, se résout et se rouvre en direct entre deux comptes', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const { note, comments, post, open } = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'editor' }]);
    const start = { x: -60, y: 30 };
    const thread = await post(page, { text: 'On garde cette colonne ?', position: start });
    await open(page, other);
    for (const view of [page, other]) await expectTip(view, thread, start);

    // Répondre sur place.
    await pin(other, thread).click();
    await expect(card(other)).toHaveAccessibleName('Fil de Camille Martin');
    await expect(message(card(other), thread.text)).toBeVisible();
    await expect(answer(card(other))).toBeFocused();
    await answer(card(other)).pressSequentially('Oui, jusqu’à jeudi.');
    await other.keyboard.press('Enter');
    await expect(message(card(other), 'Oui, jusqu’à jeudi.')).toBeVisible();
    await expect(answer(card(other))).toHaveValue('');
    await expect(pin(page, thread)).toHaveAccessibleName('Ouvrir le fil de Camille Martin : 2 messages, non lu');
    await expect(pin(other, thread)).toHaveAccessibleName('Ouvrir le fil de Camille Martin : 2 messages');
    const beside = async () => {
      const [mark, opened] = await Promise.all([pin(other, thread).boundingBox(), card(other).boundingBox()]);
      return { x: Math.round(opened.x - mark.x), y: Math.round(opened.y - mark.y) };
    };
    const gap = await beside();
    expect(gap.x).toBeGreaterThanOrEqual(36);

    // Déplacer à la souris : le repère et la carte ouverte ailleurs suivent, les réponses aussi.
    const moved = { x: 60, y: -120 };
    await drag(page, pin(page, thread), await screenPoint(page, moved));
    for (const view of [page, other]) await expectTip(view, thread, moved);
    await expect.poll(beside).toEqual(gap);
    await expect(card(page)).toHaveCount(0);
    await expect.poll(async () => (await comments()).map(comment => comment.position)).toEqual([moved, moved]);

    // Sur un objet, le fil s’y attache et le suit.
    await drag(page, pin(page, thread), await screenPoint(page, { x: note.x + 60, y: note.y + 70 }));
    for (const view of [page, other]) {
      await expect(pin(view, thread)).toHaveAttribute('data-object-id', note.id);
      await expect(pin(view, thread)).toHaveAccessibleName(`Ouvrir le fil de Camille Martin : 2 messages${view === page ? ', non lu' : ''}, sur « ${note.text} »`);
    }
    await expect.poll(async () => (await comments()).map(comment => comment.objectId)).toEqual([note.id, note.id]);

    // Sans souris : le menu ⋮ déplace vers le centre, puis vers l’objet sélectionné.
    await (await commentOption(card(other), 'Déplacer au centre de la vue')).press('Enter');
    for (const view of [page, other]) await expectTip(view, thread, { x: 0, y: 0 });
    const selected = await screenPoint(page, { x: note.x + 60, y: note.y + 70 });
    await page.mouse.click(selected.x, selected.y);
    await pin(page, thread).press('Enter');
    await (await commentOption(card(page), 'Déplacer vers l’objet sélectionné')).press('Enter');
    for (const view of [page, other]) await expect(pin(view, thread)).toHaveAttribute('data-object-id', note.id);
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await expect(pin(page, thread)).toBeFocused();

    // Résoudre retire le repère chez tous ; le fil attend dans « Résolus », d’où il se rouvre.
    await button(card(other), 'Résoudre le fil').click();
    await expect(card(other)).toHaveCount(0);
    for (const view of [page, other]) await expect(pins(view)).toHaveCount(0);
    await button(page, 'Commentaires').click();
    await expect(panel(page).getByRole('tab', { name: 'Ouverts 0', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(message(panel(page), thread.text)).toHaveCount(0);
    await panel(page).getByRole('tab', { name: 'Résolus 1', exact: true }).click();
    await expect(message(panel(page), thread.text)).toBeVisible();
    await expect(message(panel(page), 'Oui, jusqu’à jeudi.')).toBeVisible();
    await button(panel(page), 'Rouvrir le fil').click();
    await expect(panel(page).getByRole('tab', { name: 'Ouverts 1', exact: true })).toBeVisible();
    for (const view of [page, other]) await expect(pin(view, thread)).toHaveAttribute('data-object-id', note.id);
    await pin(other, thread).click();
    await expect(message(card(other), thread.text)).toBeVisible();
  } finally { await context.close(); }
});

test('résolue ailleurs pendant qu’on la glisse, une pastille lâche le geste et laisse les autres se déplacer', async ({ page }) => {
  const { path, note, comments, post, open } = await workshop(page);
  const held = await post(page, { text: 'Déjà réglé', position: { x: -60, y: 170 } });
  const next = await post(page, { text: 'À placer', position: { x: 60, y: 170 } });
  await open(page);
  const target = page.locator('.comment-drop-target');
  const box = await pin(page, held).boundingBox();
  const over = await screenPoint(page, { x: note.x + 60, y: note.y + 70 });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(over.x, over.y, { steps: 6 });
  await expect(pin(page, held)).toHaveAttribute('data-dragging', '');
  await expect(target).toBeVisible();

  const resolved = await page.request.patch(`${path}/comments/${held.id}`, { data: { resolved: true } });
  expect(resolved.ok()).toBe(true);
  await expect(pin(page, held)).toHaveCount(0);
  await expect(target).toBeHidden();
  await page.mouse.up();
  await expect(card(page)).toHaveCount(0);

  const place = { x: 120, y: 60 };
  await drag(page, pin(page, next), await screenPoint(page, place));
  await expectTip(page, next, place);
  await expect.poll(async () => (await comments()).map(({ position }) => position)).toEqual([held.position, place]);
});

test('une personne sans accès au tableau ne reçoit aucun commentaire', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' })));
  try {
    const [stranger, leaver] = await Promise.all(contexts.map(context => context.newPage()));
    const received = new Map([[stranger, []], [leaver, []]]);
    for (const [view, frames] of received) view.on('websocket', socket => socket.on('framereceived', ({ payload }) => frames.push(String(payload))));
    const { id, path, note, comments, post, open } = await workshop(page, [{ view: stranger, name: 'Sacha Dehors' }, { view: leaver, name: 'Alex Bernard', role: 'editor' }]);
    const own = await stranger.request.post('/api/boards', { data: { name: 'Autre atelier' } });
    expect(own.status()).toBe(201);
    await stranger.goto(`/?board=${(await own.json()).board.id}`);
    await expect(stranger.locator('#connection-status')).toContainText('En direct');
    await open(page, leaver);

    const at = await screenPoint(page, { x: 60, y: 160 });
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await chooseContextCommand(boardActions(page), 'Ajouter un commentaire');
    await expect(field(bubble(page))).toBeFocused();
    await page.keyboard.type('Réservé à notre groupe');
    await page.keyboard.press('Enter');
    await expect(pins(page)).toHaveCount(1);
    await expect(pins(leaver)).toHaveCount(1);
    const [thread] = await comments();
    // Témoin : une personne du tableau reçoit bien ce fil en direct.
    await expect.poll(() => received.get(leaver).join('\n')).toContain(thread.id);

    // L’accès retiré coupe aussi ce qui suit : réponse, déplacement, nouveau fil.
    const { user } = await (await leaver.request.get('/api/auth/me')).json();
    const revoked = await page.request.delete(`${path}/share?email=${encodeURIComponent(user.email)}`);
    expect(revoked.ok()).toBe(true);
    await expect(leaver.getByTestId('board-canvas')).toHaveCount(0);
    const before = received.get(leaver).length;
    const later = [await post(page, { text: 'Réponse après son départ', parentId: thread.id }), await post(page, { text: 'Fil après son départ', objectId: note.id })];
    await drag(page, pin(page, thread), await screenPoint(page, { x: -40, y: 90 }));
    await expectTip(page, thread, { x: -40, y: 90 });
    await expect(pin(page, thread)).toHaveAccessibleName('Ouvrir le fil de Camille Martin : 2 messages');
    await expect(pins(page)).toHaveCount(2);
    const leaked = received.get(leaver).slice(before).join('\n');
    for (const comment of [thread, ...later]) expect(leaked).not.toContain(comment.id);
    expect(leaked).not.toContain('"type":"comment"');

    // Par l’adresse directe non plus : ni lecture, ni écriture, ni déplacement, ni notification.
    for (const view of [stranger, leaver]) {
      expect((await view.request.get(path)).status()).toBe(404);
      expect((await view.request.post(`${path}/comments`, { data: { text: 'Intrusion', position: { x: 0, y: 0 } } })).status()).toBe(404);
      expect((await view.request.patch(`${path}/comments/${thread.id}`, { data: { place: { position: { x: 0, y: 0 } }, expectedVersion: 1 } })).status()).toBe(404);
    }
    const inbox = await stranger.request.get('/api/notifications');
    expect((await inbox.json()).notifications).toEqual([]);
    await stranger.goto(`/?board=${id}#comment=${thread.id}`);
    await expect(stranger.getByTestId('board-canvas')).toHaveCount(0);
    expect(received.get(stranger).length).toBeGreaterThan(0);
    expect(received.get(stranger).join('\n')).not.toContain(thread.id);
    await expect(stranger.getByText('Réservé à notre groupe')).toHaveCount(0);
    expect(await comments()).toHaveLength(3);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('un commentateur déplace et résout ses fils, pas ceux des autres ; un lecteur ne pose rien', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' })));
  try {
    const [commenter, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const { note, comments, post, open } = await workshop(page, [
      { view: commenter, name: 'Alex Bernard', role: 'commenter' }, { view: reader, name: 'Noa Lecture', role: 'viewer' },
    ]);
    const theirs = await post(page, { text: 'Fil de l’animation', position: { x: -60, y: 170 } });
    const own = await post(commenter, { text: 'Fil du commentateur', objectId: note.id });
    await open(commenter, reader);
    const writes = [];
    commenter.on('request', request => { if (request.method() === 'PATCH') writes.push(request.url()); });

    await expectTip(commenter, theirs, { x: -60, y: 170 });
    await drag(commenter, pin(commenter, theirs), await screenPoint(commenter, { x: 60, y: -100 }));
    await expectTip(commenter, theirs, { x: -60, y: 170 });
    await pin(commenter, theirs).press('Enter');
    await expect(button(card(commenter), 'Résoudre le fil')).toHaveCount(0);
    await expect(await commentOption(card(commenter), 'Copier le lien')).toBeVisible();
    for (const name of ['Modifier', 'Supprimer', 'Déplacer au centre de la vue']) await expect(await commentOption(card(commenter), name)).toHaveCount(0);
    await commenter.keyboard.press('Escape');
    await commenter.keyboard.press('Escape');
    await expect(card(commenter)).toHaveCount(0);
    expect(writes).toEqual([]);

    await drag(commenter, pin(commenter, own), await screenPoint(commenter, { x: 60, y: -100 }));
    await expectTip(commenter, own, { x: 60, y: -100 });
    expect((await comments()).find(comment => comment.id === theirs.id)).toMatchObject({ position: { x: -60, y: 170 }, version: theirs.version });
    await pin(commenter, own).press('Enter');
    for (const name of ['Modifier', 'Supprimer', 'Déplacer au centre de la vue']) await expect(await commentOption(card(commenter), name)).toBeVisible();
    await commenter.keyboard.press('Escape');
    await button(card(commenter), 'Résoudre le fil').click();
    await expect(pin(reader, own)).toHaveCount(0);

    // Le lecteur voit les repères et lit le fil, sans outil, sans menu d’ajout et sans champ.
    await expectTip(reader, theirs, { x: -60, y: 170 });
    await expect(button(reader, 'Texte (T)')).toHaveCount(0);
    const empty = await screenPoint(reader, { x: 60, y: 120 });
    await reader.mouse.click(empty.x, empty.y, { button: 'right' });
    await expect(await contextCommand(boardActions(reader), 'Ajouter un commentaire')).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await pin(reader, theirs).press('Enter');
    await expect(message(card(reader), theirs.text)).toBeVisible();
    await expect(card(reader).getByRole('textbox')).toHaveCount(0);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('le mode privé retire les repères, ferme la carte ouverte et garde sa réponse en brouillon', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  await acknowledgePrivateMode(context);
  try {
    const other = await context.newPage();
    const { post, open } = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'editor' }]);
    const thread = await post(page, { text: 'Une idée par personne', position: { x: -60, y: 170 } });
    await open(page, other);
    await pin(other, thread).click();
    await expect(answer(card(other))).toBeFocused();
    await other.keyboard.type('Réponse commencée');

    await openFacilitation(page, 'Mode privé');
    await button(page, 'Lancer le mode privé').click();
    for (const view of [page, other]) {
      await expect(view.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
      await expect(pins(view)).toHaveCount(0);
    }
    await expect(card(other)).toHaveCount(0);
    await expect(other.getByText('Réponse gardée en brouillon dans ce fil.', { exact: true })).toBeVisible();
    await expect(other.getByTestId('board-canvas')).toBeFocused();
    const empty = await screenPoint(other, { x: 60, y: 120 });
    await other.mouse.click(empty.x, empty.y, { button: 'right' });
    await expect(await contextCommand(boardActions(other), 'Ajouter un commentaire')).toHaveCount(0);
    await other.keyboard.press('Escape');

    // Un fil ouvert pendant la manche n’a pas de repère non plus, chez personne.
    const during = await post(page, { text: 'Fil posé pendant la manche', position: { x: 60, y: 170 } });
    await button(other, 'Commentaires').click();
    await expect(message(panel(other), during.text)).toBeVisible();
    for (const view of [page, other]) await expect(pins(view)).toHaveCount(0);

    await button(page, 'Terminer').click();
    await button(page.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
    for (const view of [page, other]) {
      await expect(view.getByRole('region', { name: 'Mode privé en cours', exact: true })).toHaveCount(0);
      await expect(pins(view)).toHaveCount(2);
    }
    await pin(other, thread).click();
    await expect(answer(card(other))).toHaveValue('Réponse commencée');
  } finally { await context.close(); }
});

test('dans un volet déjà long, le commentaire envoyé vient à l’écran, même quand un autre fil y est ouvert', async ({ page }) => {
  const { comments, post, open } = await workshop(page);
  const threads = [];
  for (let index = 0; index < 9; index++) threads.push(await post(page, { text: `Sujet ${index + 1}`, position: { x: -300 + index * 60, y: 200 } }));
  await open(page);
  await button(page, 'Commentaires').click();
  const first = panel(page).locator(`[data-thread-id="${threads[0].id}"]`);
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(message(panel(page), 'Sujet 9')).not.toBeInViewport();
  await field(panel(page)).fill('Un sujet de plus');
  await field(panel(page)).press('Enter');
  await expect(message(panel(page), 'Un sujet de plus')).toBeInViewport({ ratio: 1 });
  await expect(field(panel(page))).toBeFocused();

  await button(panel(page), 'Fil suivant').click();
  await expect(answer(first)).toBeInViewport({ ratio: 1 });
  await field(panel(page)).fill('Et un dernier');
  await field(panel(page)).press('Enter');
  await expect(message(panel(page), 'Et un dernier')).toBeInViewport({ ratio: 1 });
  await expect(answer(first)).toBeVisible();
  expect(await comments()).toHaveLength(11);
});

test('pendant le mode privé, un commentaire du volet ne dit pas où la personne regarde', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const { note, comments, post, open } = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'editor' }]);
    await post(other, { text: 'Avant la manche', position: { x: -60, y: 170 } });
    await open(page, other);
    await button(other, 'Commentaires').click();
    const rule = panel(other).getByText('Les commentaires restent signés et visibles par les membres du tableau pendant le mode privé.', { exact: true });
    const place = text => panel(other).getByText(text, { exact: true });
    await expect(place('Au centre de la vue')).toBeVisible();
    await expect(rule).toHaveCount(0);

    await openFacilitation(page, 'Mode privé');
    await button(page, 'Lancer le mode privé').click();
    await expect(rule).toBeVisible();
    await expect(place('Sans repère pendant le mode privé')).toBeVisible();
    await expect(place('Au centre de la vue')).toHaveCount(0);
    await field(panel(other)).fill('Combien de temps reste-t-il ?');
    await field(panel(other)).press('Enter');
    await expect(message(panel(other), 'Combien de temps reste-t-il ?')).toBeVisible();
    const asked = (await comments()).at(-1);
    expect(asked).toMatchObject({ text: 'Combien de temps reste-t-il ?', objectId: null });
    expect(asked).not.toHaveProperty('position');
    await expect(await commentOption(panel(other), 'Modifier')).toBeVisible();
    await expect(await commentOption(panel(other), 'Déplacer au centre de la vue')).toHaveCount(0);
    await other.keyboard.press('Escape');

    // Choisir un objet reste un geste voulu : le commentaire s’y attache.
    const at = await screenPoint(other, { x: note.x + 60, y: note.y + 70 });
    await other.mouse.click(at.x, at.y);
    await expect(place('Lié à l’objet')).toBeVisible();
    await field(panel(other)).fill('Sur ce post-it');
    await field(panel(other)).press('Enter');
    await expect.poll(async () => (await comments()).at(-1)).toMatchObject({ text: 'Sur ce post-it', objectId: note.id });

    await button(page, 'Terminer').click();
    await button(page.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
    await expect(rule).toHaveCount(0);
    await other.getByTestId('board-canvas').press('Escape');
    await expect(place('Au centre de la vue')).toBeVisible();
    for (const view of [page, other]) await expect(pins(view)).toHaveCount(2);
  } finally { await context.close(); }
});

test('Entrée envoie, Maj+Entrée va à la ligne, une composition n’envoie rien et Échap garde le texte', async ({ page }) => {
  const { comments, open } = await workshop(page);
  await open(page);
  const compose = async at => {
    const point = await screenPoint(page, at);
    await page.mouse.click(point.x, point.y, { button: 'right' });
    await chooseContextCommand(boardActions(page), 'Ajouter un commentaire');
    await expect(field(bubble(page))).toBeFocused();
  };
  await compose({ x: 60, y: 160 });
  await page.keyboard.type('Première ligne');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Deuxième ligne');
  await expect(field(bubble(page))).toHaveValue('Première ligne\nDeuxième ligne');
  // Un mot japonais ou chinois se valide par Entrée : ce n’est pas un envoi.
  await field(bubble(page)).dispatchEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true, isComposing: true });
  await expect(button(bubble(page), 'Envoyer')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(bubble(page)).toHaveCount(0);
  await expect(page.getByText('Brouillon gardé : il revient au prochain commentaire.', { exact: true })).toBeVisible();
  await expect(page.getByTestId('board-canvas')).toBeFocused();
  await expect(pins(page)).toHaveCount(0);
  expect(await comments()).toEqual([]);

  const place = { x: -200, y: 120 };
  await compose(place);
  await expect(field(bubble(page))).toHaveValue('Première ligne\nDeuxième ligne');
  await page.keyboard.press('Enter');
  await expect(pins(page)).toHaveCount(1);
  await expect.poll(comments).toMatchObject([{ text: 'Première ligne\nDeuxième ligne', position: place }]);
  // La pastille du brouillon compte déjà pour une : tant que la bulle est là, elle couvre le point du clic suivant.
  await expect(bubble(page)).toHaveCount(0);
  await compose({ x: 60, y: 160 });
  await expect(field(bubble(page))).toHaveValue('');
  // Un clic ailleurs ferme une bulle vide, sans rien poser.
  const elsewhere = await screenPoint(page, { x: -40, y: 220 });
  await page.mouse.click(elsewhere.x, elsewhere.y);
  await expect(bubble(page)).toHaveCount(0);
  expect(await comments()).toHaveLength(1);
});

test('la carte suit la vue et reste dans l’écran ; le volet passe d’un fil au suivant et y amène la vue', async ({ page }) => {
  const { note, post, open } = await workshop(page);
  const near = await post(page, { text: 'Près du bord', position: { x: 500, y: 60 } });
  const far = await post(page, { text: 'Loin du reste', position: { x: 4200, y: -2600 } });
  const linked = await post(page, { text: 'Sur le post-it', objectId: note.id });
  await open(page);
  await expect(pin(page, far)).toBeHidden();
  await pin(page, near).click();
  await expect(message(card(page), near.text)).toBeVisible();
  const placed = async () => {
    const [mark, opened] = await Promise.all([pin(page, near).boundingBox(), card(page).boundingBox()]);
    return { left: opened.x + opened.width <= mark.x, inside: opened.x >= 0 && opened.x + opened.width <= viewport.width && opened.y + opened.height <= viewport.height };
  };
  // Pas de place à droite : la carte s’ouvre à gauche.
  await expect.poll(placed).toEqual({ left: true, inside: true });
  const before = await card(page).boundingBox();
  await page.getByTestId('board-canvas').hover({ position: { x: 300, y: 600 } });
  await page.mouse.wheel(120, 0);
  await expect.poll(async () => Math.round(before.x - (await card(page).boundingBox()).x)).toBe(120);

  await button(page, 'Commentaires').click();
  await expect(card(page)).toHaveCount(0);
  await expect(panel(page).getByRole('tab', { name: 'Ouverts 3', exact: true })).toBeVisible();
  const threads = panel(page).getByRole('article');
  await expect(threads).toHaveCount(3);
  const order = await threads.evaluateAll(list => list.map(element => element.dataset.threadId));
  const all = new Map([near, far, linked].map(thread => [thread.id, thread]));
  for (const threadId of [...order, order[0]]) {
    await button(panel(page), 'Fil suivant').click();
    const thread = all.get(threadId);
    await expect(threads.and(page.locator(`[data-thread-id="${threadId}"]`))).toHaveAttribute('data-active', 'true');
    await expect(pin(page, thread)).toBeVisible();
    // Le repère du fil est dans la partie libre, à gauche du volet.
    await expect.poll(async () => {
      const [mark, side] = await Promise.all([pin(page, thread).boundingBox(), panel(page).boundingBox()]);
      return mark.x + mark.width <= side.x;
    }).toBe(true);
  }
  await button(panel(page), 'Fil précédent').click();
  await expect(threads.and(page.locator(`[data-thread-id="${order.at(-1)}"]`))).toHaveAttribute('data-active', 'true');
  // Cliquer un fil ouvre sa réponse.
  await message(panel(page), far.text).getByText(far.text, { exact: true }).click();
  await expect(answer(panel(page))).toBeFocused();
  await expect(pin(page, far)).toBeVisible();
  await page.keyboard.type('Vu');
  await page.keyboard.press('Enter');
  await expect(pin(page, far)).toHaveAccessibleName('Ouvrir le fil de Camille Martin : 2 messages');
});

test('le champ d’une réponse garde son Annuler ; ailleurs sur la carte et dans le volet, Annuler agit sur le tableau', async ({ page }) => {
  const { path, note, post, open } = await workshop(page);
  const thread = await post(page, { text: 'À trancher', position: { x: -60, y: 170 } });
  const other = await post(page, { text: 'À relire', position: { x: 60, y: 170 } });
  await open(page);
  const kept = async () => (await (await page.request.get(path)).json()).objects.some(({ id }) => id === note.id);
  const select = async () => {
    const at = await screenPoint(page, { x: note.x + 60, y: note.y + 70 });
    await page.mouse.click(at.x, at.y);
    await expect(page.locator('.canevif-canvas__selection-toolbar[data-positioned]')).toBeVisible();
  };
  const remove = async () => {
    await select();
    await page.keyboard.press('Delete');
    await expect.poll(kept).toBe(false);
  };
  const type = async scope => {
    await expect(answer(scope)).toBeFocused();
    await page.keyboard.type('Merci');
    await expect(answer(scope)).toHaveValue('Merci');
    await page.keyboard.press('Control+z');
    await expect(answer(scope)).not.toHaveValue('Merci');
    expect(await kept()).toBe(false);
  };

  // Une touche seule frappée sur la carte ne touche ni à l’objet sélectionné, ni à l’outil.
  await select();
  await pin(page, thread).click();
  const next = button(card(page), 'Fil suivant');
  await next.press('Delete');
  await next.press('t');
  await expect(button(page, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
  await button(card(page), 'Fermer').click();
  // Un clic sur une note déjà choisie y écrirait : le vide la rend d’abord.
  const empty = await screenPoint(page, { x: -200, y: 120 });
  await page.mouse.click(empty.x, empty.y);
  await expect(page.locator('.canevif-canvas__selection-toolbar')).toBeHidden();

  await remove();
  await pin(page, thread).click();
  await type(card(page));
  await next.press('Control+z');
  await expect.poll(kept).toBe(true);
  await expect(card(page)).toBeVisible();
  await button(card(page), 'Fermer').click();

  await remove();
  await button(page, 'Commentaires').click();
  await button(panel(page).locator(`[data-thread-id="${other.id}"]`), 'Répondre').click();
  await type(panel(page));
  const tab = panel(page).getByRole('tab', { name: 'Ouverts 2', exact: true });
  await tab.press('t');
  await expect(button(page, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
  await tab.press('Control+z');
  await expect.poll(kept).toBe(true);
});

test('sur téléphone, la carte tient en bas, découvre son repère et le fil se déplace depuis ⋮', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    const { comments, post, open } = await workshop(page);
    const thread = await post(page, { text: 'Prévoir un second micro', position: { x: 40, y: 230 } });
    await open(page);
    await pin(page, thread).tap();
    await expect(message(card(page), thread.text)).toBeVisible();
    await expect.poll(async () => {
      const [sheet, mark] = await Promise.all([card(page).boundingBox(), pin(page, thread).boundingBox()]);
      return { covered: mark.y + mark.height > sheet.y, inside: sheet.x >= 0 && sheet.x + sheet.width <= 390 && sheet.y + sheet.height <= 844 };
    }).toEqual({ covered: false, inside: true });
    await answer(card(page)).tap();
    await answer(card(page)).pressSequentially('J’en ai un.');
    await button(card(page), 'Envoyer').tap();
    await expect(message(card(page), 'J’en ai un.')).toBeVisible();
    await (await commentOption(card(page), 'Déplacer au centre de la vue')).tap();
    await expect.poll(async () => {
      const [root, reply] = (await comments()).map(comment => comment.position);
      return { x: root.x, moved: root.y !== 230, together: root.x === reply.x && root.y === reply.y };
    }).toEqual({ x: 0, moved: true, together: true });
    await button(card(page), 'Fermer').tap();
    await expect(card(page)).toHaveCount(0);
    await expect(pin(page, thread)).toBeFocused();
  } finally { await context.close(); }
});
