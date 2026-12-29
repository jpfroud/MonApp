import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, marimba, openBoardMenu, openFacilitation, playedNotes, recordNotes, registerByApi, sharingView, showBoardOptionsGroup } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const check = (scope, name) => scope.getByRole('checkbox', { name, exact: true });
const card = (view, name) => view.getByRole('dialog', { name, exact: true });
const people = view => view.getByRole('complementary', { name: 'Personnes', exact: true });
const person = (view, name) => people(view).getByRole('button', { name: new RegExp(`^${name}`, 'u') });
const status = (view, text) => view.getByRole('status').filter({ hasText: text });
const presence = view => view.getByRole('group', { name: /^Présence : / });
const star = (view, name) => presence(view).getByRole('button', { name: new RegExp(`^${name}`, 'u') }).locator('.presence-role');
const retired = 'L’animateur a retiré cet outil pendant l’atelier.';

/** Trois personnes sur le même tableau, chacune dans son navigateur ; `prepare` règle les pages avant leur ouverture. */
async function workshop({ browser, baseURL, page }, viewport, run, prepare) {
  await page.setViewportSize(viewport);
  const contexts = await Promise.all([1, 2].map(() => browser.newContext({ baseURL, viewport, serviceWorkers: 'block' })));
  try {
    const [guide, guest] = await Promise.all(contexts.map(context => context.newPage()));
    const team = [[page, 'Camille Hôte'], [guide, 'Dominique Relais'], [guest, 'Alex Invité']];
    const emails = await Promise.all(team.map(([view, name]) => registerByApi(view, name)));
    const ids = await Promise.all(team.map(async ([view]) => (await (await view.request.get('/api/auth/me')).json()).user.id));
    const note = { id: randomUUID(), type: 'sticky', text: 'Idée posée', x: -100, y: -70, w: 200, h: 140 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Atelier partagé', objects: [note] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    expect((await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    for (const email of emails.slice(1)) {
      expect((await page.request.post(`${path}/share`, { data: { email, role: 'editor' } })).ok()).toBe(true);
    }
    // L’une après l’autre : trois premiers chargements à la fois dépassent le délai sous WebKit.
    for (const [view] of team) {
      view.setDefaultTimeout(7_500);
      await prepare?.(view);
      await view.goto(`/?board=${board.id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }
    const as = index => ({ 'X-Canevif-Account': ids[index] });
    await run({
      owner: page, guide, guest, note, path, ids, emails, as, board,
      objects: async () => (await (await page.request.get(path)).json()).objects,
      tools: async () => (await (await page.request.get(`${path}/workshop/tools?participantTools=1`, { headers: as(0) })).json()).workshopTools,
    });
  } finally { await Promise.all(contexts.map(context => context.close())); }
}

async function commands(view) {
  await button(view, 'Animer').click();
  const menu = view.getByRole('menu', { name: 'Animer', exact: true });
  const names = await menu.getByRole('menuitem').allInnerTexts();
  await view.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  return names.map(name => name.split('\n')[0]);
}

/** Commandes « Atelier » des réglages du tableau, pour qui n’anime pas. */
async function entries(view) {
  const section = await showBoardOptionsGroup(view, 'Atelier');
  const names = await view.locator('.board-settings__panel button').allInnerTexts();
  await view.keyboard.press('Escape');
  await expect(section).toHaveCount(0);
  return names.map(name => name.split('\n')[0]);
}

/** Qui anime a six outils dans « Animer » ; les activités et les groupes sont dans les réglages, comme pour tout le monde. */
async function leadsWorkshop(view) {
  expect(await commands(view)).toEqual(['Minuteur', 'Mode privé', 'Vote', 'Verrouillage', 'Pointeur laser', 'Outils des participants']);
  expect(await entries(view)).toEqual(expect.arrayContaining(['Activités', 'Groupes d’atelier']));
}

/** Tient la connexion d’une page au tableau : elle permet d’y envoyer la commande qu’un ancien onglet enverrait. */
async function holdLine(view) {
  const line = { replies: [] };
  await view.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    line.server = socket.connectToServer();
    line.server.onMessage(message => {
      const event = JSON.parse(String(message));
      if (event.type === 'snapshot') line.scope = event.draftScope;
      line.replies.push(event);
      socket.send(message);
    });
  });
  line.refusal = async op => {
    line.server.send(JSON.stringify({ type: 'op', draftScope: line.scope, op }));
    let reply;
    await expect.poll(() => reply = line.replies.find(event => event.opId === op.id || event.op?.id === op.id)).toBeTruthy();
    return reply.code;
  };
  return line;
}

test('the owner designates a facilitator who runs the workshop until the role is withdrawn', async ({ browser, baseURL, page }) => {
  const lines = new Map();
  await workshop({ browser, baseURL, page }, { width: 1440, height: 900 }, async ({ owner, guide, guest, path, ids, as, note, objects, tools }) => {
    await expect(star(owner, 'Dominique')).toHaveCount(0);
    // Sans le rôle, pas de menu « Animer » : les résultats et les activités restent dans les réglages du tableau.
    for (const view of [guide, guest]) {
      await expect(button(view, 'Partager')).toBeVisible();
      await expect(button(view, 'Animer')).toHaveCount(0);
    }
    expect(await entries(guide)).toEqual(expect.arrayContaining(['Résultats des votes', 'Question à choix', 'Activités']));
    expect(await entries(guide)).not.toContain('Groupes d’atelier');
    await leadsWorkshop(owner);

    // Seul le propriétaire voit la case, et seulement pour un éditeur.
    const options = (view, name) => button(presence(view), name).click({ button: 'right' });
    await options(guide, 'Alex Invité');
    await expect(guide.getByRole('menuitem', { name: 'Suivre Alex Invité', exact: true })).toBeVisible();
    await expect(guide.getByRole('menuitemcheckbox', { name: 'Peut animer', exact: true })).toHaveCount(0);
    await guide.keyboard.press('Escape');
    await options(owner, 'Dominique Relais');
    const allowed = owner.getByRole('menuitemcheckbox', { name: 'Peut animer', exact: true });
    await expect(allowed).toHaveAttribute('aria-checked', 'false');
    await allowed.click();
    for (const view of [owner, guide, guest]) await expect(star(view, 'Dominique')).toHaveCount(1);
    await expect(star(owner, 'Alex')).toHaveCount(0);

    // Le menu suit sans recharger la page ; le participant n’y gagne rien.
    await expect(button(guide, 'Animer')).toBeVisible();
    await leadsWorkshop(guide);
    await expect(button(guest, 'Animer')).toHaveCount(0);

    await openFacilitation(guide, 'Outils des participants');
    const limits = card(guide, 'Outils des participants');
    // Une case par outil, dans l’ordre de la barre.
    await expect(limits.getByRole('group', { name: 'Outils proposés', exact: true }).locator('label')).toHaveText(['Post-it', 'Texte', 'Formes et connecteurs',
      'Icônes', 'Images', 'Carte mentale', 'Tableaux et zones', 'Dessiner', 'Cartes, documents, code et graphiques', 'Bibliothèque de contenu et modèles', 'Importer']);
    await limits.getByRole('switch', { name: 'Limiter les outils', exact: true }).check();
    await check(limits, 'Post-it').uncheck();
    await expect.poll(tools).toMatchObject({ active: true, hidden: ['sticky'] });
    await expect(button(guest, 'Texte (T)')).toBeVisible();
    await expect(button(guest, 'Post-it (N)')).toHaveCount(0);
    for (const view of [owner, guide]) await expect(button(view, 'Post-it (N)')).toBeVisible();

    // La touche n’arme plus rien, le serveur refuse ce qu’un ancien onglet enverrait ; un post-it déjà posé se duplique encore.
    const before = await objects();
    const canvas = guest.getByTestId('board-canvas');
    await armTool(guest, 'n');
    await expect(button(guest, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
    const creation = () => ({ id: randomUUID(), kind: 'create', object: { ...note, id: randomUUID(), text: 'Envoi forcé' } });
    expect(await lines.get(guest).refusal(creation())).toBe('workshop_tool_restricted');
    expect(await objects()).toEqual(before);
    await canvas.click();
    await canvas.press('Control+d');
    await expect.poll(async () => (await objects()).filter(object => object.type === 'sticky').length).toBe(2);

    // Le propriétaire et l’animateur règlent la même liste : chacun voit le choix de l’autre.
    await openFacilitation(owner, 'Outils des participants');
    const mirror = card(owner, 'Outils des participants');
    await expect(check(mirror, 'Post-it')).not.toBeChecked();
    await check(mirror, 'Texte').uncheck();
    await expect(check(limits, 'Texte')).not.toBeChecked();
    await check(limits, 'Post-it').check();
    await expect(check(mirror, 'Post-it')).toBeChecked();
    await expect.poll(tools).toMatchObject({ active: true, hidden: ['text'] });
    await expect(button(guest, 'Post-it (N)')).toBeVisible();
    await expect(button(guest, 'Texte (T)')).toHaveCount(0);

    // Le retrait du rôle referme la carte ouverte et arrête la commande suivante au serveur.
    await owner.keyboard.press('Escape');
    await options(owner, 'Dominique Relais');
    await expect(allowed).toHaveAttribute('aria-checked', 'true');
    await allowed.click();
    await expect(limits).toHaveCount(0);
    for (const view of [owner, guide, guest]) await expect(star(view, 'Dominique')).toHaveCount(0);
    await expect(button(guide, 'Animer')).toHaveCount(0);
    await expect(button(guide, 'Post-it (N)')).toBeVisible();
    await expect(button(guide, 'Texte (T)')).toHaveCount(0);
    const { draftScope } = await (await guide.request.get(path)).json();
    const denied = await guide.request.patch(`${path}/workshop/tools?participantTools=1`, { headers: as(1),
      data: { draftScope, expectedVersion: (await tools()).version, active: false, hidden: [] } });
    expect(denied.status()).toBe(403);
    const forged = await guide.request.put(`${path}/facilitators/${ids[1]}`, { headers: as(1), data: { facilitator: true } });
    expect(forged.status()).toBe(403);
    expect((await objects()).some(object => object.id === note.id)).toBe(true);
  }, async view => lines.set(view, await holdLine(view)));
});

test('the facilitator chooses one timer sound for everyone and each device can mute it', async ({ browser, baseURL, page }) => {
  await workshop({ browser, baseURL, page }, { width: 1440, height: 900 }, async ({ owner, guide, guest, path, as }) => {
    // Le rôle se donne aussi depuis le volet « Personnes » ; un éditeur l’y lit sans pouvoir le changer.
    for (const view of [owner, guest]) {
      await button(view, 'Personnes').click();
      await expect(person(view, 'Dominique Relais')).toContainText('Éditeur');
      await person(view, 'Dominique Relais').click();
    }
    await expect(check(people(guest), 'Peut animer')).toHaveCount(0);
    await check(people(owner), 'Peut animer').click();
    await expect(check(people(owner), 'Peut animer')).toBeChecked();
    for (const view of [owner, guest]) await expect(person(view, 'Dominique Relais')).toContainText('Animateur');
    await expect(people(guest)).toContainText('Peut voir, modifier et animer');
    await expect(star(guide, 'Dominique')).toHaveCount(1);
    for (const view of [owner, guest]) {
      await button(view, 'Personnes').click();
      await expect(people(view)).toHaveCount(0);
    }
    await openFacilitation(guide, 'Minuteur');
    const settings = card(guide, 'Minuteur');
    const sound = settings.getByRole('combobox', { name: 'Son de fin', exact: true });
    await sound.selectOption({ label: 'Marimba' });
    await expect.poll(() => playedNotes(guide)).toEqual(marimba);
    await expect(settings.getByText('Le même pour tout le monde.', { exact: true })).toBeVisible();
    // Le propriétaire retrouve ce choix.
    await openFacilitation(owner, 'Minuteur');
    await expect(card(owner, 'Minuteur').getByRole('combobox', { name: 'Son de fin', exact: true })).toHaveValue('marimba');
    await button(settings, 'Démarrer le minuteur').click();
    for (const view of [owner, guide, guest]) {
      await expect(view.getByRole('timer', { name: 'Temps restant de l’atelier', exact: true })).toBeVisible();
    }

    // Un participant ne commande rien : depuis l’horloge, il coupe le son de son seul appareil.
    await button(guest, 'Régler le minuteur').click();
    const personal = card(guest, 'Minuteur');
    const mute = check(personal, 'Couper le son sur cet appareil');
    await expect(mute).not.toBeChecked();
    await expect(personal.getByRole('combobox')).toHaveCount(0);
    await expect(button(personal, 'Arrêter le minuteur')).toHaveCount(0);
    await mute.check();
    await guest.reload();
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    await button(guest, 'Régler le minuteur').click();
    await expect(mute).toBeChecked();
    await expect(check(card(owner, 'Minuteur'), 'Couper le son sur cet appareil')).not.toBeChecked();

    const ring = async () => {
      const started = await guide.request.post(`${path}/workshop`, { headers: as(1), data: { action: 'timer-start', durationSeconds: 2 } });
      expect(started.status()).toBe(200);
      for (const view of [owner, guide, guest]) {
        await expect(view.getByRole('status').filter({ hasText: /^Minuteur de l’atelier terminé$/u })).toHaveCount(1);
      }
    };
    await ring();
    await expect.poll(() => playedNotes(owner)).toEqual(marimba);
    expect(await playedNotes(guest)).toEqual([]);
    // Le son revenu est celui de l’animation, que cette personne n’a jamais choisi.
    await mute.uncheck();
    await ring();
    await expect.poll(() => playedNotes(guest)).toEqual(marimba);
  }, recordNotes);
});

test('a designated person gathers the group, holds its view and hides its pointers until the role is withdrawn', async ({ browser, baseURL, page }) => {
  await workshop({ browser, baseURL, page }, { width: 1440, height: 900 }, async ({ owner, guide, guest, path, ids, as }) => {
    const designate = async facilitator => expect((await owner.request.put(`${path}/facilitators/${ids[1]}`, { headers: as(0), data: { facilitator } })).status()).toBe(200);
    const own = name => guide.getByRole('menu', { name: 'Vos options de présence', exact: true })
      .getByRole(name.startsWith('Masquer') ? 'menuitemcheckbox' : 'menuitem', { name, exact: true });
    const gather = 'Rassembler les participants ici';
    const hide = 'Masquer les curseurs des participants';
    const avatar = button(presence(guide), 'Dominique Relais (vous)');
    // Un éditeur propose seulement ; la désignation ajoute les commandes sans recharger la page.
    await avatar.click();
    await expect(own('Demander à être suivi')).toBeVisible();
    for (const name of [gather, hide]) await expect(own(name)).toHaveCount(0);
    await guide.keyboard.press('Escape');
    await designate(true);
    await expect(star(guide, 'Dominique')).toHaveCount(1);
    await avatar.click();
    await own(hide).click();
    await avatar.click();
    await expect(own(hide)).toBeChecked();
    await own(gather).click();
    for (const view of [owner, guest]) await expect(status(view, 'Vous suivez Dominique Relais')).toBeVisible();
    await button(guide, 'Garder les vues avec moi').click();
    for (const view of [owner, guest]) await expect(status(view, 'Dominique Relais guide votre vue')).toBeVisible();

    // Le rôle retiré rend aussitôt leur vue aux personnes suivies, et la personne redevient un éditeur comme les autres.
    await designate(false);
    for (const view of [owner, guest]) await expect(status(view, 'Dominique Relais guide votre vue')).toHaveCount(0);
    await expect(button(guide, 'Les libérer')).toHaveCount(0);
    await expect(button(guide, 'Garder les vues avec moi')).toHaveCount(0);
    await avatar.click();
    await expect(own('Demander à être suivi')).toBeVisible();
    for (const name of [gather, hide]) await expect(own(name)).toHaveCount(0);
  });
});

test('a post-it refused after its tool was withdrawn gives the text back to its author', async ({ browser, baseURL, page }) => {
  await workshop({ browser, baseURL, page }, { width: 1440, height: 900 }, async ({ guest, path, as, objects, tools }) => {
    // Réseau lent : la création attend en route pendant que l’outil disparaît.
    const held = [];
    let slow = false;
    await guest.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      const upstream = socket.connectToServer();
      socket.onMessage(message => {
        // Une liaison garde l’ordre : la modification qui suit la création attend derrière elle.
        if (slow && (held.length || String(message).includes('"kind":"create"'))) held.push(() => upstream.send(message));
        else upstream.send(message);
      });
    });
    await guest.reload();
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    const { draftScope } = await (await page.request.get(path)).json();
    const limit = async hidden => expect((await page.request.patch(`${path}/workshop/tools?participantTools=1`, { headers: as(0),
      data: { draftScope, expectedVersion: (await tools()).version, active: true, hidden } })).status()).toBe(200);
    const canvas = guest.getByTestId('board-canvas');
    const composer = guest.getByTestId('canvas-text-editor');
    const returned = card(guest, 'Texte non ajouté');
    for (const [text, saved] of [['Texte encore en saisie', false], ['Texte déjà validé', true]]) {
      await limit([]);
      await expect(button(guest, 'Post-it (N)')).toBeVisible();
      slow = true;
      await armTool(guest, 'n');
      await canvas.click({ position: { x: 1_050, y: 250 } });
      await composer.fill(text);
      await expect.poll(() => held.length).toBeGreaterThan(0);
      await limit(['sticky']);
      await expect(button(guest, 'Post-it (N)')).toHaveCount(0);
      if (saved) await composer.press('Control+Enter');
      slow = false;
      for (const send of held.splice(0)) send();
      await expect(returned).toContainText(retired);
      const field = returned.getByRole('textbox', { name: 'Votre texte', exact: true });
      await expect(field).toHaveValue(text);
      await expect(composer).toHaveCount(0);
      // La frappe qui continue ne touche ni au texte rendu ni aux outils du tableau.
      await expect(field).toBeFocused();
      await guest.keyboard.type('tl');
      await expect(field).toHaveValue(text);
      await expect(button(guest, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
      // Échap ne la ferme pas : son texte serait perdu.
      await guest.keyboard.press('Escape');
      await expect(field).toHaveValue(text);
      await returned.locator('.dialog-actions').getByRole('button', { name: 'Fermer', exact: true }).click();
      await expect(returned).toHaveCount(0);
      expect((await objects()).map(object => object.text)).toEqual(['Idée posée']);
    }
  });
});

test('a member leaves a board from its menu and from the home page', async ({ browser, baseURL, page }) => {
  await workshop({ browser, baseURL, page }, { width: 1440, height: 900 }, async ({ owner, guide, guest, path, objects }) => {
    // La personne propriétaire n’a pas cette commande : elle transfère ou supprime le tableau.
    await expect((await openBoardMenu(owner)).getByRole('button', { name: 'Quitter le tableau', exact: true })).toHaveCount(0);
    await owner.keyboard.press('Escape');

    await button(await openBoardMenu(guest), 'Quitter le tableau').click();
    const dialog = card(guest, 'Quitter le tableau');
    await expect(dialog).toContainText('Vos objets, commentaires, réactions et votes, toujours à votre nom.');
    await button(dialog, 'Annuler').click();
    await expect(dialog).toHaveCount(0);
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    // Un serveur revenu à la version précédente ne connaît pas cette route : aucun départ n’est annoncé.
    const membership = url => url.pathname === `${path}/membership`;
    await guest.route(membership, route => route.request().method() === 'DELETE'
      ? route.fulfill({ status: 404, json: { code: 'not_found', message: 'Ressource introuvable.' } }) : route.continue());
    await button(await openBoardMenu(guest), 'Quitter le tableau').click();
    await button(dialog, 'Quitter le tableau').click();
    await expect(dialog.getByRole('alert')).toHaveText('Ressource introuvable.');
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    expect((await guest.request.get(path)).status()).toBe(200);
    await guest.unroute(membership);
    await button(dialog, 'Quitter le tableau').click();
    await expect(guest.getByText('Vous avez quitté « Atelier partagé ».', { exact: true })).toBeVisible();
    await expect(button(guest, 'Actions de « Atelier partagé »')).toHaveCount(0);
    expect((await guest.request.get(path)).status()).toBe(404);
    await expect(button(presence(owner), 'Alex Invité')).toHaveCount(0);

    await guide.goto('/');
    await button(guide, 'Actions de « Atelier partagé »').click();
    await guide.getByRole('menuitem', { name: 'Quitter le tableau', exact: true }).click();
    // Le départ est enregistré, sa réponse se perd : un second essai aboutit au lieu d’échouer.
    let lost = 0;
    await guide.route(url => url.pathname === `${path}/membership`, async route => {
      if (route.request().method() !== 'DELETE' || lost) return route.continue();
      lost = (await route.fetch()).status();
      await route.abort();
    });
    const leaving = card(guide, 'Quitter le tableau');
    await button(leaving, 'Quitter le tableau').click();
    await expect(leaving.getByRole('alert')).toContainText('Connexion interrompue');
    expect(lost).toBe(200);
    await button(leaving, 'Quitter le tableau').click();
    await expect(guide.getByText('Vous avez quitté « Atelier partagé ».', { exact: true })).toBeVisible();
    await expect(button(guide, 'Actions de « Atelier partagé »')).toHaveCount(0);
    expect((await guide.request.get(path)).status()).toBe(404);
    expect(await objects()).toHaveLength(1);
  });
});

test('an access withdrawn while someone hesitates to leave is not told as their own departure', async ({ browser, baseURL, page }) => {
  await workshop({ browser, baseURL, page }, { width: 1440, height: 900 }, async ({ owner, guide, guest, path, emails }) => {
    for (const view of [guide, guest]) {
      await button(await openBoardMenu(view), 'Quitter le tableau').click();
      await expect(button(card(view, 'Quitter le tableau'), 'Quitter le tableau')).toBeEnabled();
    }
    expect((await owner.request.delete(`${path}/share?email=${encodeURIComponent(emails[2])}`)).status()).toBe(200);
    await expect(guest.getByRole('alert')).toHaveText('Vous n’avez plus accès à ce tableau.');
    await expect(guest.getByText('Vous avez quitté', { exact: false })).toHaveCount(0);
    // La personne voisine garde son accès et sa fenêtre.
    await expect(card(guide, 'Quitter le tableau')).toBeVisible();
    await expect(guide.locator('#connection-status')).toContainText('En direct');
  });
});

test('on a phone the owner designates from sharing and the facilitator limits the tools', async ({ browser, baseURL, page }) => {
  await workshop({ browser, baseURL, page }, { width: 390, height: 844 }, async ({ owner, guide, guest, tools }) => {
    await button(owner, 'Partager').click();
    await sharingView(owner.getByRole('dialog', { name: /^Partager « / }), 'people');
    const right = owner.getByRole('combobox', { name: 'Droit de Dominique Relais', exact: true });
    await right.selectOption({ label: 'Peut animer' });
    await expect(owner.getByText('Droit de Dominique Relais modifié.', { exact: true })).toBeVisible();
    await expect(right.locator('option:checked')).toHaveText('Peut animer');
    // Seule la personne désignée a « Animer » dans « Plus de commandes ».
    await button(guest, 'Plus de commandes').click();
    const commands = guest.getByRole('menu', { name: 'Plus de commandes', exact: true });
    await expect(commands.getByRole('menuitem', { name: 'Plan de présentation', exact: true })).toBeVisible();
    await expect(commands.getByRole('menuitem', { name: 'Animer', exact: true })).toHaveCount(0);
    await guest.keyboard.press('Escape');
    await expect(async () => {
      await button(guide, 'Plus de commandes').click();
      const offered = await guide.getByRole('menuitem', { name: 'Animer', exact: true }).isVisible();
      await guide.keyboard.press('Escape');
      expect(offered, 'Le téléphone apprend le droit d’animer').toBe(true);
    }).toPass();
    await openFacilitation(guide, 'Outils des participants');
    const limits = card(guide, 'Outils des participants');
    await limits.getByRole('switch', { name: 'Limiter les outils', exact: true }).check();
    await check(limits, 'Images').uncheck();
    await expect.poll(tools).toMatchObject({ active: true, hidden: ['images'] });
    await expect(button(guest, 'Images')).toHaveCount(0);
    // Les icônes ont leur propre case : elles restent proposées, au téléphone dans « Plus d’outils ».
    await button(guest, 'Plus d’outils').click();
    const more = guest.getByRole('group', { name: 'Plus d’outils', exact: true });
    await expect(button(more, 'Icônes')).toBeVisible();
    await expect(button(more, 'Images')).toHaveCount(0);
    await guest.keyboard.press('Escape');
    const box = await limits.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(844);

    await button(await openBoardMenu(guest), 'Quitter le tableau').click();
    await button(card(guest, 'Quitter le tableau'), 'Quitter le tableau').click();
    await expect(guest.getByText('Vous avez quitté « Atelier partagé ».', { exact: true })).toBeVisible();
  });
});
