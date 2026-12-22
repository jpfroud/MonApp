import { expect, test } from '@playwright/test';
import { answer, boardActions, bubble, button, card, field, message, panel, pin, pins, screenPoint, viewport, workshop } from './comment-support.mjs';
import { chooseContextCommand } from './support.mjs';

test.use({ viewport, reducedMotion: 'reduce' });

const unsure = 'Envoi à confirmer. Réessayez pour vérifier le même commentaire.';

/** Retient ou coupe les réponses aux écritures de commentaires : le serveur, lui, a déjà tout écrit. */
async function slowAnswers(page) {
  await page.addInitScript(() => {
    const { fetch } = window;
    const network = window.commentNetwork = { mode: 'open', sent: [], late: [] };
    window.fetch = async (input, init) => {
      if (!/\/comments(?:[/?]|$)/u.test(String(input)) || !init?.method || init.method === 'GET') return fetch(input, init);
      if (network.mode === 'offline') throw new TypeError('Réseau coupé');
      if (init.method === 'POST') network.sent.push(JSON.parse(init.body));
      const response = await fetch(input, init);
      if (network.mode === 'held') await new Promise((deliver, lose) => network.late.push({ deliver, lose }));
      if (network.mode === 'cut') throw new TypeError('Réponse perdue');
      return response;
    };
  });
  const set = mode => page.evaluate(value => { window.commentNetwork.mode = value; }, mode);
  const end = way => page.evaluate(name => {
    window.commentNetwork.mode = 'open';
    for (const answer of window.commentNetwork.late.splice(0)) answer[name](new TypeError('Réponse perdue'));
  }, way);
  return {
    hold: () => set('held'), cut: () => set('cut'), unplug: () => set('offline'), mend: () => set('open'),
    /** Attend que le serveur ait répondu à autant d’écritures, sans que la page le sache. */
    held: count => expect.poll(() => page.evaluate(() => window.commentNetwork.late.length)).toBe(count),
    deliver: () => end('deliver'), lose: () => end('lose'),
    sent: () => page.evaluate(() => window.commentNetwork.sent),
  };
}

async function compose(page, at) {
  const point = await screenPoint(page, at);
  await page.mouse.click(point.x, point.y, { button: 'right' });
  await chooseContextCommand(boardActions(page), 'Ajouter un commentaire');
  await expect(field(bubble(page))).toBeFocused();
}

test('un envoi lent ne ferme pas la bulle suivante, ne remplit pas son champ et ne part qu’une fois', async ({ page }) => {
  const network = await slowAnswers(page);
  const { comments, open } = await workshop(page);
  await open(page);
  await compose(page, { x: 60, y: 160 });
  await page.keyboard.type('Prévoir un café');
  await network.hold();
  await page.keyboard.press('Enter');
  await network.held(1);
  await expect(field(bubble(page))).toHaveValue('Prévoir un café');
  await expect(button(bubble(page), 'Envoyer')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(bubble(page)).toHaveCount(0);
  await expect(page.getByText('Brouillon gardé : il revient au prochain commentaire.', { exact: true })).toHaveCount(0);

  await compose(page, { x: -260, y: 120 });
  await expect(field(bubble(page))).toHaveValue('');
  await page.keyboard.type('Et du ');
  await network.deliver();
  await expect(pins(page).filter({ visible: true })).toHaveCount(2);
  await expect(field(bubble(page))).toBeFocused();
  await page.keyboard.type('thé');
  await expect(field(bubble(page))).toHaveValue('Et du thé');
  await page.keyboard.press('Enter');
  await expect(bubble(page)).toHaveCount(0);
  await expect.poll(async () => (await comments()).map(({ text, position }) => [text, position]))
    .toEqual([['Prévoir un café', { x: 60, y: 160 }], ['Et du thé', { x: -260, y: 120 }]]);
});

test('fermer et rouvrir un fil pendant l’envoi d’une réponse garde ce qu’on y écrit, et rend le texte d’un envoi perdu', async ({ page }) => {
  const network = await slowAnswers(page);
  const { comments, post, open } = await workshop(page);
  const thread = await post(page, { text: 'Qui s’en charge ?', position: { x: -60, y: 170 } });
  await open(page);
  const reopen = async () => {
    await button(card(page), 'Fermer').click();
    await expect(card(page)).toHaveCount(0);
    await pin(page, thread).click();
    await expect(answer(card(page))).toBeFocused();
  };
  await pin(page, thread).click();
  await answer(card(page)).fill('Je m’en occupe.');
  await network.hold();
  await page.keyboard.press('Enter');
  await network.held(1);
  await reopen();
  await expect(answer(card(page))).toHaveValue('');
  await page.keyboard.type('Dès ');
  await network.deliver();
  await expect(message(card(page), 'Je m’en occupe.')).toHaveCount(1);
  await page.keyboard.type('demain.');
  await expect(answer(card(page))).toHaveValue('Dès demain.');

  // Réponse perdue, carte rouverte : le texte revient au-dessus de ce qui s’écrit, et un message le dit.
  await network.hold();
  await page.keyboard.press('Enter');
  await network.held(1);
  await reopen();
  await page.keyboard.type('Qui vient ?');
  await network.lose();
  await expect(page.getByText(`${unsure} Le texte est gardé en brouillon.`, { exact: true })).toBeVisible();
  await expect(answer(card(page))).toHaveValue('Dès demain.\nQui vient ?');
  expect((await comments()).map(({ text }) => text)).toEqual([thread.text, 'Je m’en occupe.', 'Dès demain.']);

  // Hors ligne, le champ garde son texte ; au retour du réseau, il part.
  await answer(card(page)).fill('Qui vient ?');
  await network.unplug();
  await page.keyboard.press('Enter');
  await expect(card(page).getByRole('alert')).toHaveText(unsure);
  await expect(answer(card(page))).toHaveValue('Qui vient ?');
  await network.mend();
  await button(card(page), 'Envoyer').click();
  await expect(message(card(page), 'Qui vient ?')).toHaveCount(1);
  await expect(card(page).getByRole('alert')).toHaveCount(0);
  await expect(answer(card(page))).toHaveValue('');
});

test('la réponse à « Résoudre » n’agit que sur le fil qui l’a demandée, sur la carte et dans le volet', async ({ page }) => {
  const network = await slowAnswers(page);
  const { comments, post, open } = await workshop(page);
  const first = await post(page, { text: 'Réserver la salle', position: { x: -60, y: 170 } });
  const second = await post(page, { text: 'Prévoir les badges', position: { x: 60, y: 170 } });
  const third = await post(page, { text: 'Envoyer le plan', position: { x: 180, y: 170 } });
  await open(page);
  await pin(page, first).click();
  await network.hold();
  await button(card(page), 'Résoudre le fil').click();
  await network.held(1);
  await button(card(page), 'Fil suivant').click();
  await expect(message(card(page), second.text)).toBeVisible();
  await answer(card(page)).fill('Vingt suffisent');
  await network.deliver();
  await expect(pin(page, first)).toHaveCount(0);
  await expect(message(card(page), second.text)).toBeVisible();
  await expect(answer(card(page))).toBeFocused();
  await expect(answer(card(page))).toHaveValue('Vingt suffisent');
  await button(card(page), 'Fermer').click();

  // Dans le volet, le clavier parti ailleurs y reste.
  await button(page, 'Commentaires').click();
  const threadOf = ({ id }) => panel(page).locator(`[data-thread-id="${id}"]`);
  await network.hold();
  await button(threadOf(second), 'Résoudre le fil').click();
  await network.held(1);
  await button(threadOf(third), 'Répondre').click();
  await answer(threadOf(third)).pressSequentially('Vu, ');
  await network.deliver();
  await expect(threadOf(second)).toHaveCount(0);
  await expect(answer(threadOf(third))).toBeFocused();
  await page.keyboard.type('merci');
  await expect(answer(threadOf(third))).toHaveValue('Vu, merci');
  expect((await comments()).map(({ resolved }) => resolved)).toEqual([true, true, false]);
});

test('renvoyer après une réponse coupée n’écrit qu’un commentaire ; un texte changé en écrit un autre', async ({ page }) => {
  const network = await slowAnswers(page);
  const { comments, open } = await workshop(page);
  await open(page);
  await compose(page, { x: 60, y: 160 });
  await page.keyboard.type('Garder ce coin libre');
  await network.cut();
  await page.keyboard.press('Enter');
  await expect(bubble(page).getByRole('alert')).toHaveText(unsure);
  await expect(field(bubble(page))).toHaveValue('Garder ce coin libre');
  await expect(field(bubble(page))).toBeEditable();
  expect(await comments()).toHaveLength(1);

  await network.mend();
  await button(bubble(page), 'Envoyer').click();
  await expect(bubble(page)).toHaveCount(0);
  const [root] = await comments();
  expect(await comments()).toHaveLength(1);
  await expect(pin(page, root)).toBeFocused();

  await pin(page, root).press('Enter');
  await answer(card(page)).fill('Oui');
  await network.cut();
  await page.keyboard.press('Enter');
  await expect(card(page).getByRole('alert')).toHaveText(unsure);
  await network.mend();
  await answer(card(page)).fill('Oui, tout le mois');
  await page.keyboard.press('Enter');
  await expect(message(card(page), 'Oui, tout le mois')).toBeVisible();
  expect((await comments()).map(({ text }) => text)).toEqual([root.text, 'Oui', 'Oui, tout le mois']);
  const [one, again, yes, more] = (await network.sent()).map(({ requestId }) => requestId);
  expect(again).toBe(one);
  expect(new Set([one, yes, more]).size).toBe(3);
});

test('un serveur sans points libres ne reçoit pas d’identifiant d’envoi', async ({ page }) => {
  const network = await slowAnswers(page);
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    server.onMessage(wire => socket.send(typeof wire === 'string' ? wire.replace('"commentPlaces":true', '"commentPlaces":false') : wire));
  });
  const { note, comments, open } = await workshop(page);
  await open(page);
  await button(page, 'Commentaires').click();
  await expect(panel(page).getByText('Au centre de la vue', { exact: true })).toHaveCount(0);
  await field(panel(page)).fill('Bonjour');
  await field(panel(page)).press('Enter');
  await expect(message(panel(page), 'Bonjour')).toBeVisible();
  expect(await network.sent()).toEqual([{ text: 'Bonjour' }]);
  expect(await comments()).toMatchObject([{ text: 'Bonjour', objectId: null }]);
  expect(note.id).toBeTruthy();
});
