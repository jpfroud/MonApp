import { expect, test } from '@playwright/test';
import { answer, boardActions, bubble, button, card, field, message, panel, pin, pins, screenPoint, unloadHeld, viewport, workshop } from './comment-support.mjs';
import { given, returned } from './writing-support.mjs';
import { chooseAccountCommand } from './home-support.mjs';
import { chooseContextCommand, commentOption, openVersionDetails } from './support.mjs';

test.use({ viewport, reducedMotion: 'reduce' });

const unsure = 'Envoi à confirmer. Réessayez pour vérifier le même commentaire.';

/** Retient, coupe ou refuse les écritures de commentaires, ou seulement leurs réponses : le serveur, lui, a alors déjà tout écrit. */
async function slowAnswers(page) {
  await page.addInitScript(() => {
    const { fetch } = window;
    const network = window.commentNetwork = { mode: 'open', sent: [], late: [] };
    window.fetch = async (input, init) => {
      if (!/\/comments(?:[/?]|$)/u.test(String(input)) || !init?.method || init.method === 'GET') return fetch(input, init);
      const wait = () => new Promise((deliver, lose) => network.late.push({ deliver, lose }));
      if (network.mode === 'stalled') await wait();
      if (network.mode === 'offline') throw new TypeError('Réseau coupé');
      if (network.mode === 'refused') return Response.json({}, { status: 403 });
      if (init.method === 'POST') network.sent.push(JSON.parse(init.body));
      const response = await fetch(input, init);
      if (network.mode === 'held') await wait();
      if (network.mode === 'cut') throw new TypeError('Réponse perdue');
      return response;
    };
  });
  const set = mode => page.evaluate(value => { window.commentNetwork.mode = value; }, mode);
  const end = (way, mode = 'open') => page.evaluate(([name, next]) => {
    window.commentNetwork.mode = next;
    for (const answer of window.commentNetwork.late.splice(0)) answer[name](new TypeError('Réponse perdue'));
  }, [way, mode]);
  return {
    hold: () => set('held'), stall: () => set('stalled'), cut: () => set('cut'), unplug: () => set('offline'), refuse: () => set('refused'), mend: () => set('open'),
    /** Attend autant d’écritures en suspens : avec `hold`, le serveur a déjà répondu ; avec `stall`, il n’a rien reçu. */
    held: count => expect.poll(() => page.evaluate(() => window.commentNetwork.late.length)).toBe(count),
    /** Laisse partir les écritures en suspens, avec le sort que ce mode leur réserve. */
    deliver: mode => end('deliver', mode), lose: () => end('lose'),
    sent: () => page.evaluate(() => window.commentNetwork.sent),
  };
}

/** Coupe la liaison en direct, puis la laisse revenir. Les requêtes, elles, passent toujours. */
async function liveLink(page) {
  const links = [];
  let online = true;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    if (!online) { void route.close({ code: 4001, reason: 'Coupure de recette' }); return; }
    links.push(route);
    route.connectToServer();
  });
  return {
    async cut() {
      online = false;
      await links.at(-1).close({ code: 4001, reason: 'Coupure de recette' });
      await expect(button(page, 'Commentaire (C)')).toBeDisabled();
    },
    async mend() {
      online = true;
      await expect(button(page, 'Commentaire (C)')).toBeEnabled({ timeout: 15_000 });
    },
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

  // Réponse perdue, carte rouverte : un message le dit, et le texte attend sans se mêler à ce qui s’écrit.
  await network.hold();
  await page.keyboard.press('Enter');
  await network.held(1);
  await reopen();
  await page.keyboard.type('Qui vient ?');
  await network.lose();
  await expect(page.getByText(`${unsure} Le texte est gardé en brouillon.`, { exact: true })).toBeVisible();
  await expect(answer(card(page))).toHaveValue('Qui vient ?');
  await expect(card(page).getByRole('alert')).toHaveCount(0);

  // Hors ligne, le champ garde son texte ; au retour du réseau, il part.
  await network.unplug();
  await page.keyboard.press('Enter');
  await expect(card(page).getByRole('alert')).toHaveText(unsure);
  await expect(answer(card(page))).toHaveValue('Qui vient ?');
  await network.mend();
  await button(card(page), 'Envoyer').click();
  await expect(message(card(page), 'Qui vient ?')).toHaveCount(1);

  // Le champ est libre : le texte à confirmer y revient, et le renvoyer ne l’écrit pas deux fois.
  await expect(answer(card(page))).toHaveValue('Dès demain.');
  await expect(card(page).getByRole('alert')).toHaveText(unsure);
  await answer(card(page)).press('Enter');
  await expect(answer(card(page))).toHaveValue('');
  await expect(card(page).getByRole('alert')).toHaveCount(0);
  expect((await comments()).map(({ text }) => text)).toEqual([thread.text, 'Je m’en occupe.', 'Dès demain.', 'Qui vient ?']);
});

test('un envoi perdu pendant que la bulle suivante s’écrit revient dans la prochaine, avec son message', async ({ page }) => {
  const network = await slowAnswers(page);
  const { comments, open } = await workshop(page);
  await open(page);
  await compose(page, { x: 60, y: 160 });
  await page.keyboard.type('Prévoir un café');
  await network.hold();
  await page.keyboard.press('Enter');
  await network.held(1);
  await page.keyboard.press('Escape');
  await expect(bubble(page)).toHaveCount(0);
  await compose(page, { x: -260, y: 120 });
  await page.keyboard.type('Et du thé');
  await network.lose();
  await expect(page.getByText(`${unsure} Le texte est gardé en brouillon.`, { exact: true })).toBeVisible();
  await expect(field(bubble(page))).toHaveValue('Et du thé');
  await page.keyboard.press('Enter');
  await expect(bubble(page)).toHaveCount(0);

  await compose(page, { x: 200, y: 200 });
  await expect(field(bubble(page))).toHaveValue('Prévoir un café');
  await expect(bubble(page).getByRole('alert')).toHaveText(unsure);
  await page.keyboard.press('Enter');
  await expect(bubble(page)).toHaveCount(0);
  await expect(pins(page)).toHaveCount(2);
  expect((await comments()).map(({ text, position }) => [text, position]))
    .toEqual([['Prévoir un café', { x: 60, y: 160 }], ['Et du thé', { x: -260, y: 120 }]]);
});

test('renvoyer pendant que la liaison est coupée n’écrit toujours qu’un commentaire', async ({ page }) => {
  const network = await slowAnswers(page);
  const link = await liveLink(page);
  const { comments, open } = await workshop(page);
  await open(page);
  await compose(page, { x: 60, y: 160 });
  await page.keyboard.type('Garder ce coin libre');
  await network.hold();
  await page.keyboard.press('Enter');
  await network.held(1);
  await link.cut();
  await network.lose();
  await expect(bubble(page).getByRole('alert')).toHaveText(unsure);
  await expect(field(bubble(page))).toHaveValue('Garder ce coin libre');
  await button(bubble(page), 'Envoyer').click();
  await expect(bubble(page)).toHaveCount(0);
  await link.mend();
  await expect(pins(page)).toHaveCount(1);
  expect((await comments()).map(({ text }) => text)).toEqual(['Garder ce coin libre']);
  const [first, again] = await network.sent();
  expect(again).toEqual(first);
});

test('un renvoi refusé garde son identifiant : le commentaire déjà écrit ne l’est pas deux fois', async ({ page }) => {
  const network = await slowAnswers(page);
  const { comments, open } = await workshop(page);
  await open(page);
  await compose(page, { x: 60, y: 160 });
  await page.keyboard.type('Garder ce coin libre');
  await network.cut();
  await page.keyboard.press('Enter');
  await expect(bubble(page).getByRole('alert')).toHaveText(unsure);
  await network.refuse();
  await page.keyboard.press('Enter');
  await expect(bubble(page).getByRole('alert')).toHaveText('Vous n’avez pas accès à cette action.');
  await network.mend();
  await page.keyboard.press('Enter');
  await expect(bubble(page)).toHaveCount(0);
  expect((await comments()).map(({ text }) => text)).toEqual(['Garder ce coin libre']);
});

test('fermer la carte pendant l’enregistrement d’une modification ne l’interrompt pas', async ({ page }) => {
  const network = await slowAnswers(page);
  const { comments, post, open } = await workshop(page);
  const thread = await post(page, { text: 'Réserver la salle', position: { x: -60, y: 170 } });
  await open(page);
  const revision = card(page).getByRole('textbox', { name: 'Modifier le commentaire', exact: true });
  const revise = async () => {
    await pin(page, thread).click();
    await (await commentOption(card(page), 'Modifier')).click();
  };
  const saveAndClose = async text => {
    await revision.fill(text);
    await network.stall();
    await page.keyboard.press('Enter');
    await network.held(1);
    await button(card(page), 'Fermer').click();
    await expect(card(page)).toHaveCount(0);
  };

  // Le serveur n’a rien reçu : un message le dit, et « Modifier » rend le texte.
  await revise();
  await saveAndClose('Réserver la grande salle');
  await expect(page.getByText(/gardée en brouillon/u)).toHaveCount(0);
  await network.lose();
  await expect(page.getByText('Le serveur n’a pas confirmé. Réessayez. Votre modification est gardée en brouillon.', { exact: true })).toBeVisible();
  expect(await unloadHeld(page)).toBe(true);
  await revise();
  await expect(revision).toHaveValue('Réserver la grande salle');

  await saveAndClose('Réserver les deux salles');
  await network.deliver();
  await pin(page, thread).click();
  await expect(message(card(page), 'Réserver les deux salles')).toBeVisible();
  await expect.poll(() => unloadHeld(page)).toBe(false);
  expect((await comments()).map(({ text }) => text)).toEqual(['Réserver les deux salles']);

  // Enregistré, mais la réponse se perd : le texte arrive en direct, il ne reste rien à confirmer.
  await (await commentOption(card(page), 'Modifier')).click();
  await saveAndClose('Réserver tout l’étage');
  await network.deliver('cut');
  await expect.poll(async () => (await comments())[0].text).toBe('Réserver tout l’étage');
  await expect.poll(() => unloadHeld(page)).toBe(false);

  // Supprimer le message rend la modification commencée ; la page prévient tant que ce texte reste à copier.
  await network.mend();
  await revise();
  await revision.fill('Réserver le jardin');
  expect(await unloadHeld(page)).toBe(true);
  await (await commentOption(card(page), 'Supprimer')).click();
  await button(card(page), 'Supprimer le commentaire').click();
  await expect(pins(page)).toHaveCount(0);
  await expect(given(page)).toHaveValue('Réserver le jardin');
  expect(await unloadHeld(page)).toBe(true);
  await returned(page).getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await expect(returned(page)).toHaveCount(0);
  expect(await unloadHeld(page)).toBe(false);
});

test('changer de tableau rend les textes au retour ; fermer la page ou se déconnecter prévient d’abord', async ({ page }) => {
  const network = await slowAnswers(page);
  const { id, path, comments, post, open } = await workshop(page);
  const thread = await post(page, { text: 'Qui s’en charge ?', position: { x: -60, y: 170 } });
  expect((await page.request.post(`${path}/versions`, { data: { name: 'Avant l’atelier' } })).status()).toBe(201);
  await open(page);
  await pin(page, thread).click();
  await answer(card(page)).fill('Je m’en occupe.');
  expect(await unloadHeld(page)).toBe(false);
  await network.stall();
  await page.keyboard.press('Enter');
  await network.held(1);

  // Refusée après le départ, la réponse attend dans son fil, avec son message.
  await button(page, 'Mes tableaux').click();
  await expect(page).toHaveURL(url => !url.searchParams.has('board'));
  await expect(page.getByTestId('board-canvas')).toHaveCount(0);
  expect(await unloadHeld(page)).toBe(true);
  await network.deliver('refused');
  await page.locator('.board-card').filter({ hasText: 'Atelier produit' }).click();
  await pin(page, thread).click();
  await expect(answer(card(page))).toHaveValue('Je m’en occupe.');
  await expect(card(page).getByRole('alert')).toHaveText(unsure);
  expect(await unloadHeld(page)).toBe(true);
  await network.mend();
  await button(card(page), 'Envoyer').click();
  await expect(message(card(page), 'Je m’en occupe.')).toBeVisible();
  expect(await unloadHeld(page)).toBe(false);
  expect((await comments()).map(({ text }) => text)).toEqual([thread.text, 'Je m’en occupe.']);

  // Une copie d’une version s’ouvre malgré la modification commencée, que le retour en arrière rend.
  await (await commentOption(card(page), 'Modifier')).click();
  const revision = card(page).getByRole('textbox', { name: 'Modifier le commentaire', exact: true });
  await revision.fill('Qui s’en occupe ?');
  expect(await unloadHeld(page)).toBe(true);
  await button(await openVersionDetails(page, 'Avant l’atelier'), 'Restaurer en copie privée').click();
  await button(page.getByRole('dialog', { name: 'Restaurer en copie privée', exact: true }), 'Créer la copie privée').click();
  await expect(page).toHaveURL(url => url.searchParams.has('board') && url.searchParams.get('board') !== id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.goBack();
  await pin(page, thread).click();
  await (await commentOption(card(page), 'Modifier')).click();
  await expect(revision).toHaveValue('Qui s’en occupe ?');

  // Une déconnexion prévient une fois, puis ne laisse rien.
  await chooseAccountCommand(page, 'Se déconnecter');
  await expect(page.getByText('Un commentaire n’est pas encore enregistré. Déconnectez-vous encore une fois pour l’abandonner.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(url => url.searchParams.get('board') === id);
  await chooseAccountCommand(page, 'Se déconnecter');
  await expect(button(page, 'Se connecter')).toBeVisible();
  expect(await unloadHeld(page)).toBe(false);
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

test('un serveur sans points libres ne reçoit aucune position', async ({ page }) => {
  const network = await slowAnswers(page);
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    server.onMessage(wire => socket.send(typeof wire === 'string' ? wire.replace('"commentPlaces":true', '"commentPlaces":false') : wire));
  });
  const { comments, open } = await workshop(page);
  await open(page);
  await button(page, 'Commentaires').click();
  await expect(panel(page).getByText('Au centre de la vue', { exact: true })).toHaveCount(0);
  await field(panel(page)).fill('Bonjour');
  await field(panel(page)).press('Enter');
  await expect(message(panel(page), 'Bonjour')).toBeVisible();
  expect(await network.sent()).toEqual([{ text: 'Bonjour', requestId: expect.any(String) }]);
  expect((await comments()).map(({ text, objectId, position }) => ({ text, objectId, position }))).toEqual([{ text: 'Bonjour', objectId: null, position: undefined }]);
});
