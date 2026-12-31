import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { temporaryDatabase } from '../product/support.mjs';
import { acknowledgePrivateMode, armTool, contextCommand, copyText, openBoardHistory, openBoardSearch, openFacilitation, pastedText, privateModeRead, registerByApi, showObjectProperties, slowReceipts, writeAs } from './support.mjs';
import { holdFor } from './touch-support.mjs';
import { makeVisitorApp } from './visitor-app.mjs';
import { visitorTool } from './visitor-board.mjs';

const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
/** Choisit un objet par son adresse, et attend que la page l’ait suivie : le navigateur prévient la page plus tard, surtout WebKit chargé. */
const selectByAddress = (page, id) => page.evaluate(id => new Promise(done => {
  addEventListener('hashchange', () => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))), { once: true });
  location.hash = `object=${id}`;
}), id);
const bar = page => page.getByRole('region', { name: 'Mode privé en cours', exact: true });
const mine = page => page.getByRole('group', { name: /^Mon post-it privé/u });
const outlines = page => page.getByTestId('private-outline');
const field = page => page.getByRole('textbox', { name: 'Texte du post-it privé', exact: true });
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

test.use({ trace: 'off', screenshot: 'off' });
test.skip(!certificates, 'Certificats TLS jetables requis.');

async function openWorkshop(browser, cleanup, memberSize = { viewport: { width: 1440, height: 900 } }, extraObjects = [], readIntro = false) {
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  let app;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  cleanup.push(async () => {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  });
  const listening = once(tls, 'listening');
  tls.listen(0, '127.0.0.1');
  await listening;
  const origin = `https://127.0.0.1:${tls.address().port}`;
  app = makeVisitorApp(origin, database.path);
  tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
  /** Tout ce que le navigateur reçoit : messages réseau et réponses du serveur, fichiers de l’application exceptés. */
  async function open(size) {
    const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', locale: 'fr-FR', serviceWorkers: 'block', ...size });
    if (!readIntro) await acknowledgePrivateMode(context);
    contexts.push(context);
    const page = await context.newPage();
    const received = [];
    const reading = [];
    page.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(payload.toString())));
    page.on('response', response => {
      if (new URL(response.url()).pathname.startsWith('/api/')) reading.push(response.text().then(text => received.push(text), () => undefined));
    });
    return { page, received: async () => { await Promise.all(reading); return received; } };
  }
  const desktop = { viewport: { width: 1440, height: 900 } };
  const [owner, member, reader, visitor] = await Promise.all([open(desktop), open(memberSize), open(desktop), open(phone)]);
  await registerByApi(owner.page, 'Camille Atelier');
  await registerByApi(member.page, 'Noa Contribution');
  await registerByApi(reader.page, 'Sacha Lecture');
  const { user } = await (await owner.page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id, Origin: origin };
  const imported = await owner.page.request.post('/api/boards/import', { headers, data: { name: 'Réflexion privée', objects: [
    { id: randomUUID(), type: 'frame', text: 'Idées', x: -400, y: -120, w: 800, h: 420 },
    { id: randomUUID(), type: 'sticky', text: 'Déjà là', x: -380, y: -100, w: 160, h: 160, color: '#cfeee0' }, ...extraObjects] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  await owner.page.request.put(`${path}/start-view`, { headers, data: { x: 0, y: 0, zoom: 1 } });
  for (const [view, role] of [[member, 'editor'], [reader, 'viewer']]) {
    const invited = await (await owner.page.request.post(`${path}/invite`, { headers, data: { role } })).json();
    expect((await view.page.request.post('/api/invites/redeem', { headers: { Origin: origin }, data: { token: invited.token } })).status()).toBe(200);
  }
  const { token } = await (await owner.page.request.post(`${path}/visitor-link`, { headers, data: { role: 'contribute', durationHours: 1 } })).json();
  await visitor.page.goto(`/visiteur#visiteur=${token}`);
  await button(visitor.page, 'Entrer en visiteur').click();
  await expect(visitor.page.getByTestId('board-canvas')).toBeVisible();
  for (const { page } of [owner, member, reader]) {
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
  }
  const read = async (view, suffix = '') => (await view.page.request.get(path + suffix, { maxRetries: 1 })).json();
  return { owner, member, reader, visitor, path, read };
}

async function startRound(page) {
  await openFacilitation(page, 'Mode privé');
  await expect(page.getByRole('switch', { name: 'Afficher les auteurs à la fin' })).not.toBeChecked();
  await expect(page.getByText('Restent visibles de tous : les étiquettes, les commentaires, le titre du tableau, les consignes de présentation et les jalons.')).toBeVisible();
  await button(page, 'Lancer le mode privé').click();
  await expect(bar(page)).toBeVisible();
}

/** Réseau lent, sens serveur vers page : les messages du direct attendent `flush`. À poser avant d’ouvrir la page. */
async function holdMessages(page) {
  const waiting = [];
  let slow = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    socket.connectToServer().onMessage(message => { if (slow) waiting.push({ text: message.toString(), send: () => socket.send(message) }); else socket.send(message); });
  });
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return {
    hold: () => { slow = true; },
    /** Attend qu’un message soit retenu. */
    waitFor: text => expect.poll(() => waiting.some(message => message.text.includes(text))).toBe(true),
    /** Livre les messages jusqu’à celui qui contient `text`, ou tous, puis laisse passer la suite. */
    flush(until) {
      const last = until ? waiting.findIndex(message => message.text.includes(until)) : waiting.length - 1;
      if (!until) slow = false;
      for (const { send } of waiting.splice(0, last + 1)) send();
    },
  };
}

async function revealAll(page) {
  await button(page, 'Terminer').click();
  await button(page.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
}

async function withWorkshop(browser, size, run, extraObjects, readIntro) {
  const cleanup = [];
  let stopped;
  try { await run(await openWorkshop(browser, cleanup, size, extraObjects, readIntro)); }
  catch (error) { stopped = { error }; }
  // Une fermeture qui échoue après la limite de temps ne cache pas l’étape où l’essai s’est arrêté.
  for (const close of cleanup.reverse()) await close().catch(error => { stopped ??= { error }; });
  if (stopped) throw stopped.error;
}

test('each person writes on the board while the others only receive an outline until the reveal', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, reader, visitor, path, read }) => {
    const secret = 'Réserver une piste à l’équipe d’accueil.';
    const before = await read(owner);
    await startRound(owner.page);
    for (const { page } of [member, reader, visitor]) await expect(bar(page)).toBeVisible();
    await expect(visitor.page.getByText('Votre contribution reprend à la fin')).toBeVisible();
    await expect(button(reader.page, 'Terminer')).toHaveCount(0);
    await expect(button(member.page, 'Terminer')).toHaveCount(0);
    // Seuls restent proposés les objets qui naissent privés.
    for (const name of ['Texte (T)', 'Images', 'Tableaux et zones']) await expect(button(member.page, name)).toBeVisible();
    for (const name of ['Modèles', 'Carte mentale', 'Bibliothèque de contenu', 'Importer']) await expect(button(member.page, name)).toHaveCount(0);
    await privateModeRead(member.page);

    await member.page.keyboard.press('n');
    await member.page.mouse.click(700, 560);
    await expect(field(member.page)).toBeFocused();
    await member.page.keyboard.type(secret);
    await member.page.keyboard.press('Escape');
    await expect(mine(member.page)).toHaveAttribute('aria-label', `Mon post-it privé : ${secret}`);
    await expect(mine(member.page)).toBeFocused();
    await button(member.page, 'Couleur du post-it').click();
    await member.page.getByRole('button', { name: /^Appliquer la couleur/u }).nth(33).click();
    await button(member.page, 'Changer de type').click();
    await member.page.getByRole('menuitemradio', { name: 'Post-it rond' }).click();

    const box = await mine(member.page).boundingBox();
    await member.page.mouse.move(box.x + 60, box.y + 60);
    await member.page.mouse.down();
    await member.page.mouse.move(box.x + 160, box.y + 90, { steps: 5 });
    await member.page.mouse.up();
    await expect.poll(async () => (await mine(member.page).boundingBox()).x).toBeCloseTo(box.x + 100, 0);
    await member.page.keyboard.press('Control+z');
    await expect.poll(async () => (await mine(member.page).boundingBox()).x).toBeCloseTo(box.x, 0);
    await member.page.keyboard.press('Control+Shift+z');
    await expect.poll(async () => (await mine(member.page).boundingBox()).x).toBeCloseTo(box.x + 100, 0);

    await expect.poll(async () => (await read(member, '/private-workshop')).notes[0]?.style?.round).toBe(true);
    await expect.poll(async () => (await read(member, '/private-workshop')).notes[0]?.x).toBe(80);
    const [saved] = (await read(member, '/private-workshop')).notes;
    expect(saved.text).toBe(secret);
    for (const view of [owner, reader]) {
      await expect(outlines(view.page)).toHaveCount(1);
      await expect.poll(async () => (await outlines(view.page).boundingBox()).width).toBeGreaterThan(100);
      await expect(mine(view.page)).toHaveCount(0);
      const state = await read(view, '/private-workshop');
      expect(state.notes).toEqual([]);
      expect(state.outlines).toEqual([{ x: saved.x, y: saved.y, w: saved.style.w, h: saved.style.h }]);
      expect(await read(view)).toMatchObject({ revision: before.revision, privateRoundActive: true });
      const search = await openBoardSearch(view.page);
      await search.getByRole('searchbox').fill('Réserver une piste');
      await expect(search.getByText(/Aucun/u)).toBeVisible();
      await expect(view.page.getByText(secret, { exact: true })).toHaveCount(0);
      await view.page.keyboard.press('Escape');
    }
    // L’accueil dessine ses aperçus et nomme la dernière personne active à partir des seuls objets communs.
    const home = await reader.page.context().newPage();
    const homeData = [];
    home.on('response', response => { if (new URL(response.url()).pathname.startsWith('/api/')) homeData.push(response.text().catch(() => '')); });
    await home.goto('/');
    await expect(home.getByText('Réflexion privée', { exact: true }).first()).toBeVisible();
    await expect(home.locator('img[src^="blob:"], img[src^="data:"], canvas').first()).toBeVisible();
    for (const text of await Promise.all(homeData)) expect(text).not.toContain('Réserver une piste');
    await home.close();

    for (const view of [owner, reader, visitor]) for (const text of await view.received()) {
      for (const leak of ['Réserver une piste', saved.id, saved.style.color, '\u{e0001}']) expect(text).not.toContain(leak);
    }
    // Le navigateur de l’auteur n’en garde pas non plus de copie sur l’appareil.
    expect(await member.page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('Réserver');

    const reveal = button(owner.page, 'Terminer');
    await reveal.click();
    const dialog = owner.page.getByRole('dialog', { name: 'Terminer le mode privé ?' });
    await expect(button(dialog, 'Annuler')).toBeFocused();
    await owner.page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(reveal).toBeFocused();
    expect((await read(owner)).revision).toBe(before.revision);
    await reveal.click();
    await button(dialog, 'Révéler').click();
    for (const { page } of [owner, member, reader, visitor]) await expect(bar(page)).toHaveCount(0);
    await expect(mine(member.page)).toHaveCount(0);

    const after = await read(reader);
    expect(after).toMatchObject({ revision: before.revision + 1, privateRoundActive: false });
    const note = after.objects.find(object => object.text === secret);
    expect(note).toMatchObject({ x: saved.x, y: saved.y, color: saved.style.color, shape: 'ellipse', frameParentId: after.objects.find(({ type }) => type === 'frame').id });
    expect(note.id).not.toBe(saved.id);
    expect((await read(owner, '/history')).history[0]).toMatchObject({ authorName: 'Participant anonyme', userId: 'private-workshop' });
    await expect.poll(async () => (await visitor.received()).some(text => text.includes(secret))).toBe(true);
    const found = await openBoardSearch(owner.page);
    await found.getByRole('searchbox').fill('Réserver une piste');
    await expect(found.getByText(secret)).toBeVisible();
    await owner.page.keyboard.press('Escape');
    await openBoardHistory(owner.page);
    await expect(owner.page.locator('.activity-list').getByText(/Participant anonyme/)).toBeVisible();
    expect(path).toContain('/api/boards/');
  });
});

test('a phone writes and corrects its notes from the list, and a lost reply never loses or doubles the text', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, phone, async ({ owner, member, path, read }) => {
    await startRound(owner.page);
    await expect(bar(member.page)).toBeVisible();
    await privateModeRead(member.page);
    const attempts = [];
    let committed;
    await member.page.route(`**${path}/private-workshop`, async route => {
      const request = route.request();
      const action = request.method() === 'POST' ? request.postDataJSON() : null;
      if (action?.action !== 'save-note' || !action.text) return route.continue();
      attempts.push(action);
      if (attempts.length > 1) return route.continue();
      // Le serveur enregistre avant que le navigateur ne perde sa réponse.
      committed = (await route.fetch()).status();
      await route.abort('failed');
    });
    await member.page.getByRole('button', { name: 'Mes objets en liste', exact: true }).tap();
    const list = member.page.getByRole('dialog', { name: 'Mes objets privés' });
    await button(list, 'Ajouter un post-it').tap();
    const text = list.getByRole('textbox', { name: 'Texte du post-it 1', exact: true });
    await text.fill('Une idée depuis le téléphone');
    await expect.poll(() => attempts.length).toBe(2);
    expect(committed).toBe(200);
    expect(attempts[1]).toEqual(attempts[0]);
    await expect(text).toHaveValue('Une idée depuis le téléphone');
    await expect.poll(async () => (await read(member, '/private-workshop')).notes.map(note => note.text)).toEqual(['Une idée depuis le téléphone']);
    await expect(outlines(owner.page)).toHaveCount(1);
    await button(list, 'Fermer').tap();
    await expect(mine(member.page)).toHaveAttribute('aria-label', 'Mon post-it privé : Une idée depuis le téléphone');
    const width = await member.page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBe(390);

    // L’appui long garde le menu du tableau, sans commande qui toucherait aux objets de tous.
    const { x, y, width: across, height } = await member.page.getByTestId('board-canvas').boundingBox();
    const menu = member.page.getByRole('menu');
    await holdFor(member.page, { x: x + across / 2 - 20, y: y + height / 2 - 170 }, menu);
    await expect(await contextCommand(menu.first(), 'Ajouter une zone')).toHaveCount(0);
    // Un titre naît privé, comme un post-it.
    await expect(await contextCommand(menu.first(), 'Ajouter un titre')).toBeVisible();
    await member.page.keyboard.press('Escape');
    await member.page.keyboard.press('Escape');

    // Un texte tout juste saisi part avant la révélation demandée par la même personne.
    await owner.page.keyboard.press('n');
    await owner.page.mouse.click(760, 600);
    await owner.page.keyboard.type('Dernière seconde');
    await button(owner.page, 'Terminer').click();
    await button(owner.page.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
    await expect(bar(member.page)).toHaveCount(0);
    expect((await read(member)).objects.map(object => object.text).sort()).toEqual(['Dernière seconde', 'Déjà là', 'Idées', 'Une idée depuis le téléphone'].sort());
  });
});

test('a note still unsent when the round ends stays with its author instead of being published', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, path, read }) => {
    await startRound(owner.page);
    await expect(bar(member.page)).toBeVisible();
    await privateModeRead(member.page);
    await member.page.route(`**${path}/private-workshop`, route => route.request().method() === 'POST' && route.request().postDataJSON().text ? route.abort('failed') : route.continue());
    await member.page.keyboard.press('n');
    await member.page.mouse.click(700, 560);
    await member.page.keyboard.type('Phrase bloquée');
    await member.page.keyboard.press('Escape');
    await expect(bar(member.page).getByText(/Connexion interrompue/)).toBeVisible();
    await button(owner.page, 'Terminer').click();
    await button(owner.page.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
    const ended = member.page.getByRole('region', { name: 'Mode privé terminé', exact: true });
    await expect(ended).toBeVisible();
    // Le Chromium sans fenêtre de la CI refuse la copie par script sans cette autorisation, que les autres moteurs ne connaissent pas.
    if (browser.browserType().name() === 'chromium') await member.page.context().grantPermissions(['clipboard-write']);
    await button(ended, 'Copier le texte').click();
    await expect(ended.getByRole('status')).toHaveText('Texte copié.');
    await expect.poll(() => pastedText(member.page)).toBe('Phrase bloquée');
    expect(JSON.stringify(await read(owner))).not.toContain('Phrase bloquée');
    await button(ended, 'Fermer').click();
    await expect(ended).toHaveCount(0);
  });
});

test('typing, copying, pasting and revealing its own notes never lose or double a text', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, path, read }) => {
    const { page } = member;
    const saved = async () => (await read(member, '/private-workshop')).notes.map(note => note.text).sort();
    // L’annonce de la manche arrive avant que cette page ait pu la lire.
    const url = `**${path}/private-workshop`;
    let announce;
    const announced = new Promise(resolve => { announce = resolve; });
    await page.route(url, async route => { if (route.request().method() === 'GET') await announced; await route.continue(); });
    await openFacilitation(owner.page, 'Mode privé');
    await owner.page.getByRole('switch', { name: 'Chacun peut révéler ses objets avant la fin' }).check();
    await button(owner.page, 'Lancer le mode privé').click();
    await expect(bar(page)).toBeVisible();

    // Une réflexion après une espace ou un saut de ligne : l’enregistrement ne touche pas à la saisie. Les premières lettres comptent dès l’annonce.
    await page.keyboard.press('n');
    await page.mouse.click(560, 600);
    await page.keyboard.type('Bonjour ');
    await expect(field(page)).toHaveValue('Bonjour ');
    announce();
    await expect.poll(saved).toEqual(['Bonjour ']);
    await expect(field(page)).toHaveValue('Bonjour ');
    await page.keyboard.type('monde');
    await page.keyboard.press('Enter');
    await expect.poll(saved).toEqual(['Bonjour monde\n']);
    await page.keyboard.type('entier');
    await page.keyboard.press('Escape');
    await expect.poll(saved).toEqual(['Bonjour monde\nentier']);

    // Une copie refusée par le navigateur se dit : la personne collerait sinon un ancien texte.
    await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new DOMException('Refus', 'NotAllowedError')); });
    await page.keyboard.press('ControlOrMeta+c');
    const refusedCopy = bar(page).getByText('Le navigateur a refusé la copie. Ouvrez le post-it, puis copiez son texte.', { exact: true });
    await expect(refusedCopy).toBeVisible();

    // La copie prend le clavier : la retirer laisse l’original.
    await page.keyboard.press('Control+d');
    await expect(refusedCopy).toHaveCount(0);
    await expect(mine(page)).toHaveCount(2);
    await expect(mine(page).nth(1)).toBeFocused();
    await page.keyboard.press('Delete');
    await expect(mine(page)).toHaveCount(1);
    await expect.poll(saved).toEqual(['Bonjour monde\nentier']);
    await expect(page.getByTestId('board-canvas')).toBeFocused();

    // Remplacer un texte au clavier s’annule d’un coup, première lettre comprise.
    await mine(page).focus();
    await page.keyboard.type('!?');
    await page.keyboard.press('Escape');
    await expect.poll(saved).toEqual(['Bonjour monde\nentier!?']);
    await page.keyboard.press('Control+z');
    await expect.poll(saved).toEqual(['Bonjour monde\nentier']);

    // Un texte collé devient un post-it privé, pas un bloc visible de tous.
    await page.keyboard.press('Escape');
    await copyText(page, 'Collé en privé');
    await page.keyboard.press('Control+v');
    await expect.poll(saved).toEqual(['Bonjour monde\nentier', 'Collé en privé']);
    expect((await read(owner)).objects).toHaveLength(2);

    await button(page, 'Révéler les miens').click();
    const dialog = page.getByRole('dialog', { name: 'Révéler vos objets ?' });
    await expect(dialog.getByText(/on pourra deviner/u)).toBeVisible();
    await button(dialog, 'Révéler').click();
    await expect(mine(page)).toHaveCount(0);
    await expect(bar(page)).toBeVisible();
    // Annuler ne recrée pas en privé une note que tous ont déjà lue.
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
    await page.keyboard.press('Control+z');
    await button(owner.page, 'Terminer').click();
    await button(owner.page.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
    await expect(bar(page)).toHaveCount(0);
    expect((await read(owner)).objects.map(object => object.text).sort()).toEqual(['Bonjour monde\nentier', 'Collé en privé', 'Déjà là', 'Idées']);
  });
});

test('a note written before the page learns about the round, or while the session is refused, stays with its author', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, reader, path, read }) => {
    const { page } = member;
    // Réseau lent : dans les deux sens, les messages de cette page attendent.
    const waiting = [];
    let slow = false;
    const pass = send => message => { if (slow) waiting.push(() => send(message)); else send(message); };
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      const server = socket.connectToServer();
      server.onMessage(pass(message => socket.send(message)));
      socket.onMessage(pass(message => server.send(message)));
    });
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    slow = true;
    await startRound(owner.page);
    await page.keyboard.press('n');
    await page.mouse.click(700, 560);
    await page.keyboard.type('Écrit trop tôt');
    await page.keyboard.press('Escape');
    await expect(bar(page)).toHaveCount(0);
    slow = false;
    for (const send of waiting.splice(0)) send();
    await expect(mine(page)).toHaveAttribute('aria-label', 'Mon post-it privé : Écrit trop tôt');
    await expect(outlines(owner.page)).toHaveCount(1);
    expect((await read(owner)).objects.map(object => object.text).sort()).toEqual(['Déjà là', 'Idées']);

    // Session à renouveler : le texte attend et repart seul.
    let refusals = 0;
    const url = `**${path}/private-workshop`;
    await page.route(url, route => route.request().method() !== 'POST' || refusals++ ? route.continue() : route.fulfill({ status: 401, json: { error: 'Session à renouveler' } }));
    await mine(page).focus();
    await page.keyboard.type(', puis repris');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await read(member, '/private-workshop')).notes[0].text).toBe('Écrit trop tôt, puis repris');
    expect(refusals).toBeGreaterThan(1);
    await page.unroute(url);

    // Droit d’écrire retiré : ce qui n’est pas parti reste à copier.
    await page.route(url, route => route.fulfill({ status: 403, json: { error: 'Lecture seule', code: 'forbidden' } }));
    await mine(page).focus();
    await page.keyboard.type(', et refusé');
    await page.keyboard.press('Escape');
    const ended = page.getByRole('region', { name: 'Mode privé terminé', exact: true });
    await expect(ended.getByText('Vous ne pouvez plus écrire')).toBeVisible();
    await expect(button(ended, 'Copier le texte')).toBeVisible();
    for (const view of [owner, reader]) for (const text of await view.received()) expect(text).not.toContain('trop tôt');
  });
});

test('a note refused by a round that ends before the page reads it is given back, and stays shown during the next round', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, read }) => {
    const { page } = member;
    const live = await holdMessages(page);
    live.hold();
    await startRound(owner.page);
    await page.keyboard.press('n');
    await page.mouse.click(700, 560);
    await page.keyboard.type('Refusé puis fini');
    await page.keyboard.press('Escape');
    await live.waitFor('sticky_private_workshop');
    await revealAll(owner.page);
    await expect(bar(owner.page)).toHaveCount(0);
    expect((await read(member, '/private-workshop')).round).toBeNull();
    live.flush();
    await expect(page.getByRole('region', { name: 'Mode privé terminé', exact: true })).toContainText('Texte non confirmé : 1 objet');
    expect((await read(owner)).objects.map(object => object.text).sort()).toEqual(['Déjà là', 'Idées']);

    // La manche suivante ne cache pas ce texte, et la page ne se quitte pas sans l’avoir repris.
    await startRound(owner.page);
    const given = page.getByRole('region', { name: 'Texte à reprendre', exact: true });
    await expect(given).toBeVisible();
    await page.locator('.home-mark').click();
    await expect(page.getByText('Un texte du mode privé reste à copier. Copiez-le ou fermez son message avant de quitter le tableau.', { exact: true })).toBeVisible();
    // Copie refusée par le navigateur : le texte s’affiche, déjà sélectionné, et se copie au clavier.
    await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new DOMException('Refus', 'NotAllowedError')); });
    await button(given, 'Copier le texte').click();
    await expect(given.getByText('Le navigateur a refusé la copie. Le texte est sélectionné : copiez-le depuis ce champ.', { exact: true })).toBeVisible();
    const kept = given.getByRole('textbox', { name: 'Texte à copier', exact: true });
    await expect(kept).toBeFocused();
    await expect(kept).toHaveValue('Refusé puis fini');
    await kept.press('ControlOrMeta+c');
    await expect.poll(() => pastedText(page)).toBe('Refusé puis fini');
    await button(given, 'Fermer').click();
    await expect(bar(page)).toBeVisible();
    await expect(mine(page)).toHaveCount(0);
  });
});

/** Tapé avant la manche dans un objet commun, un texte a pu se voir en direct : seules les autres trames ne doivent pas le contenir. */
const isTyping = frame => frame.startsWith('{"type":"typing"');

test('starting a round never takes the text someone is typing', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, reader, read }) => {
    const { page } = member;
    const editor = page.getByTestId('canvas-text-editor');
    const live = await holdMessages(page);
    const shared = async () => (await read(owner)).objects.filter(({ type }) => type === 'sticky').map(object => object.text).sort();

    // La même adresse deux fois de suite ne sélectionne rien : on la vide d’abord.
    const open = async id => {
      await page.evaluate(() => { location.hash = ''; });
      await selectByAddress(page, id);
      await page.getByTestId('board-canvas').press('Enter');
    };
    const own = async () => (await read(member, '/private-workshop')).notes.map(note => note.text);
    const unseen = async text => { for (const view of [owner, reader]) for (const frame of await view.received()) expect(frame).not.toContain(text); };
    const unsaved = async text => { for (const view of [owner, reader]) for (const frame of await view.received()) if (!isTyping(frame)) expect(frame).not.toContain(text); };

    // Post-it neuf, encore vide pour les autres : il quitte le tableau avec son texte, mis en forme ou non, et la frappe continue.
    await page.keyboard.press('n');
    await page.mouse.click(700, 560);
    await page.keyboard.type('Secret, ');
    await page.keyboard.press('Control+b');
    await page.keyboard.type('gras');
    await expect.poll(async () => (await shared()).length).toBe(2);
    await startRound(owner.page);
    await expect(bar(page)).toBeVisible();
    await expect(editor).toHaveCount(0);
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue('Secret, gras');
    await page.keyboard.type(' et la suite');
    await page.keyboard.press('Escape');
    await expect.poll(own).toEqual(['Secret, gras et la suite']);
    await expect.poll(shared).toEqual(['Déjà là']);
    await unsaved('Secret');
    await unseen('et la suite');
    await revealAll(owner.page);
    await expect(bar(page)).toHaveCount(0);
    await expect.poll(shared).toEqual(['Déjà là', 'Secret, gras et la suite']);

    // Post-it déjà lu : il garde son texte, la suite passe dans une note privée, posée ailleurs puisque les auteurs ne sont pas affichés.
    const known = (await read(owner)).objects.find(({ text }) => text === 'Déjà là');
    await open(known.id);
    await expect(editor).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' mais confidentiel');
    await startRound(owner.page);
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue('mais confidentiel');
    await expect(page.getByText('Le mode privé a commencé : votre texte est dans un post-it privé, posé ailleurs. Sa place aurait dit que vous l’avez écrit.', { exact: true })).toBeVisible();
    await page.keyboard.type(', toujours');
    await page.keyboard.press('Escape');
    await expect.poll(own).toEqual(['mais confidentiel, toujours']);
    expect((await read(owner)).objects.find(({ id }) => id === known.id).text).toBe('Déjà là');
    await unsaved('confidentiel');
    await unseen('toujours');
    // Un texte commun ne s’ouvre plus avant la fin.
    await open(known.id);
    await expect(page.getByText('Pendant le mode privé, ce texte est lu par tous. Pour écrire, ajoutez votre propre post-it.', { exact: true })).toBeVisible();
    await expect(editor).toHaveCount(0);
    await revealAll(owner.page);
    await expect(bar(page)).toHaveCount(0);

    // Texte fermé avant que la page apprenne la manche : le serveur le refuse, la page le rend à son auteur.
    await open(known.id);
    await expect(editor).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' en retard');
    live.hold();
    await startRound(owner.page);
    await page.keyboard.press('Escape');
    await live.waitFor('text_private_workshop');
    live.flush();
    await expect(mine(page)).toHaveCount(1);
    await expect.poll(own).toEqual(['en retard']);
    expect((await read(owner)).objects.find(({ id }) => id === known.id).text).toBe('Déjà là');
    await unsaved('en retard');
    await revealAll(owner.page);
    await expect(bar(page)).toHaveCount(0);
    const count = (await shared()).length;

    // Post-it refusé : la page apprend la manche, puis le refus. La frappe continue dans la note privée.
    live.hold();
    await startRound(owner.page);
    await armTool(page, 'n');
    await page.mouse.click(500, 640);
    await page.keyboard.type('Refusé');
    await live.waitFor('sticky_private_workshop');
    live.flush('private-workshop-changed');
    await expect(bar(page)).toBeVisible();
    await page.keyboard.type(' en route');
    await expect(editor).toHaveValue('Refusé en route');
    live.flush();
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue('Refusé en route');
    await page.keyboard.type(', gardé');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await read(member, '/private-workshop')).notes.map(note => note.text)).toEqual(['Refusé en route, gardé']);
    // Lu aussitôt : ce message s’efface seul au bout de quelques secondes.
    expect(await page.getByText('Une modification n’a pas pu être enregistrée.').count()).toBe(0);
    expect(await shared()).toHaveLength(count);
    await unseen('Refusé');
  });
});

test('without authors, writing carried into a round never keeps the place that names its author', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, read }) => {
    const { page } = member;
    const notes = async () => (await read(member, '/private-workshop')).notes;
    const seen = async () => (await read(owner, '/private-workshop')).outlines;
    const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) > 60;

    // Post-it neuf : sa création est partie à tous avec le nom de son auteur, et sa place.
    await page.keyboard.press('n');
    await page.mouse.click(700, 560);
    await page.keyboard.type('Neuf');
    await expect.poll(async () => (await read(owner)).objects.filter(({ type }) => type === 'sticky').length).toBe(2);
    const fresh = (await read(owner)).objects.find(({ type, text }) => type === 'sticky' && text !== 'Déjà là');
    await startRound(owner.page);
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toBeInViewport();
    await page.keyboard.type(' et la suite');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await notes()).map(({ text }) => text)).toEqual(['Neuf et la suite']);
    expect(far((await notes())[0], fresh)).toBe(true);
    for (const outline of await seen()) expect(far(outline, fresh)).toBe(true);
    await expect(page.getByText('posé ailleurs', { exact: false })).toBeVisible();
    await revealAll(owner.page);
    await expect(bar(page)).toHaveCount(0);
    expect(far((await read(owner)).objects.find(({ text }) => text === 'Neuf et la suite'), fresh)).toBe(true);

    // Objet déjà lu : la frappe y montrait son auteur, la suite ne se pose pas à son bord.
    const known = (await read(owner)).objects.find(({ text }) => text === 'Déjà là');
    await page.evaluate(() => { location.hash = ''; });
    await selectByAddress(page, known.id);
    await page.getByTestId('board-canvas').press('Enter');
    await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' mais secret');
    await startRound(owner.page);
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await notes()).map(({ text }) => text)).toEqual(['mais secret']);
    // Le tirage ignore cet objet : par hasard, une fois sur 350, il tombe à moins de 60 de son bord. Seule la place exacte le signerait.
    const [carried] = await notes();
    expect(Math.hypot(carried.x - (known.x + known.w + 16), carried.y - known.y)).toBeGreaterThan(4);
    // Ni le papier du post-it d’où il vient.
    // Sans style, c’est le post-it ordinaire.
    expect((await notes())[0].style?.color ?? '#fff1a5').toBe('#fff1a5');
  });
});

test('text added to a shape or to a formatted note when a round starts goes to its author only', async ({ browser }) => {
  test.setTimeout(90_000);
  const shape = { id: randomUUID(), type: 'rect', text: 'Étape', x: -460, y: -120, w: 200, h: 120, color: '#ffffff' };
  const card = { id: randomUUID(), type: 'card', text: 'Tâche', x: 260, y: -120, w: 240, h: 140, color: '#ffffff' };
  const rich = { id: randomUUID(), type: 'sticky', text: 'Déjà gras', x: 0, y: -120, w: 160, h: 160, color: '#fff2a8' };
  await withWorkshop(browser, undefined, async ({ owner, member, reader, read }) => {
    const { page } = member;
    const live = await holdMessages(page);
    const editor = page.getByTestId('canvas-text-editor');
    const own = async () => (await read(member, '/private-workshop')).notes.map(note => note.text);
    const text = async id => (await read(owner)).objects.find(object => object.id === id).text;
    const type = async (id, value) => {
      await page.evaluate(() => { location.hash = ''; });
      await selectByAddress(page, id);
      await page.getByTestId('board-canvas').press('Enter');
      await expect(editor).toBeFocused();
      await page.keyboard.press('End');
      await page.keyboard.type(value);
    };
    // Annuler pendant la manche ne change pas un texte commun, et n’en fait pas une note privée.
    await type(shape.id, ' un');
    await page.keyboard.press('Escape');
    await expect.poll(() => text(shape.id)).toBe('Étape un');
    await startRound(owner.page);
    await expect(bar(page)).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(page.getByText('Pendant le mode privé, un texte commun ne change pas. Reprenez quand il sera terminé.', { exact: true })).toBeVisible();
    expect(await own()).toEqual([]);
    await revealAll(owner.page);
    await expect(bar(page)).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => text(shape.id)).toBe('Étape');

    await type(rich.id, '!');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.press('Escape');
    await expect.poll(() => text(rich.id)).toBe('Déjà gras!');

    await type(shape.id, ' discrète');
    await startRound(owner.page);
    await expect(field(page)).toHaveValue('discrète');
    await page.keyboard.press('Escape');
    await expect.poll(own).toEqual(['discrète']);
    expect(await text(shape.id)).toBe('Étape');
    await revealAll(owner.page);
    await expect(bar(page)).toHaveCount(0);

    await type(rich.id, ' réservé');
    live.hold();
    await startRound(owner.page);
    await page.keyboard.press('Escape');
    await live.waitFor('text_private_workshop');
    live.flush();
    await expect.poll(own).toEqual(['réservé']);
    expect(await text(rich.id)).toBe('Déjà gras!');
    // Forme et carte attendent la confirmation du serveur : leur texte refusé revient aussi.
    for (const [object, before] of [[shape, 'Étape'], [card, 'Tâche']]) {
      await revealAll(owner.page);
      await expect(bar(page)).toHaveCount(0);
      await type(object.id, ' réservée');
      live.hold();
      await startRound(owner.page);
      await page.keyboard.press('Escape');
      await live.waitFor('text_private_workshop');
      live.flush();
      await expect.poll(own).toEqual(['réservée']);
      expect(await text(object.id)).toBe(before);
    }
    for (const view of [owner, reader]) for (const frame of await view.received()) if (!isTyping(frame)) expect(frame).not.toMatch(/ réservée?"/u);
  }, [shape, rich, card]);
});

test('a note started empty keeps what someone else wrote in it when a round starts', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, read }) => {
    const { page } = member;
    const stickies = async () => (await read(owner)).objects.filter(({ type }) => type === 'sticky');
    await page.keyboard.press('n');
    await page.mouse.click(700, 560);
    await page.keyboard.type('Pour moi');
    await expect.poll(async () => (await stickies()).length).toBe(2);
    const { id } = (await stickies()).find(({ text }) => !text);
    await selectByAddress(owner.page, id);
    await owner.page.getByTestId('board-canvas').press('Enter');
    await expect(owner.page.getByTestId('canvas-text-editor')).toBeFocused();
    await owner.page.keyboard.type('Écrit par un autre');
    await owner.page.keyboard.press('Escape');
    await expect.poll(async () => (await stickies()).find(note => note.id === id).text).toBe('Écrit par un autre');
    await startRound(owner.page);
    await expect(field(page)).toHaveValue('Pour moi');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await read(member, '/private-workshop')).notes.map(note => note.text)).toEqual(['Pour moi']);
    expect((await stickies()).find(note => note.id === id).text).toBe('Écrit par un autre');
  });
});

test('a table cell and a visitor’s note survive the start of a round while someone writes them', async ({ browser }) => {
  test.setTimeout(90_000);
  const table = { id: randomUUID(), type: 'table', text: `canevif/table\n${JSON.stringify([['Idée', 'Coût'], ['Accueil', '']])}`, x: 460, y: -100, w: 320, h: 160, color: '#ffffff' };
  await withWorkshop(browser, undefined, async ({ owner, member, visitor, read }) => {
    const texts = async type => (await read(owner)).objects.filter(object => object.type === type).map(object => object.text);
    const editor = visitor.page.getByTestId('canvas-text-editor');
    const write = async text => {
      await visitorTool(visitor.page, 'sticky').tap();
      await expect(editor).toBeFocused();
      await visitor.page.keyboard.type(text);
    };
    await write('Avant la pause');
    await member.page.evaluate(id => { location.hash = `object=${id}`; }, table.id);
    await showObjectProperties(member.page);
    const cell = member.page.getByRole('textbox', { name: 'Cellule B2', exact: true });
    await cell.fill('12 jours');
    await startRound(owner.page);

    // Les propriétés restent ouvertes sur la cellule : pendant la manche, elle ne part pas chez les autres et reste à son auteur.
    await expect(bar(member.page)).toBeVisible();
    await expect(cell).toBeFocused();
    await member.page.keyboard.type(' de travail');
    await button(member.page, 'Enregistrer les cellules').click();
    await expect(member.page.getByText('Le mode privé est en cours : ce texte n’a pas été montré aux autres. Enregistrez-le quand le mode privé sera terminé.').first()).toBeVisible();
    await expect(cell).toHaveValue('12 jours de travail');
    expect((await texts('table'))[0]).not.toContain('12 jours');
    for (const frame of await owner.received()) expect(frame).not.toContain('12 jours');

    // La contribution du visiteur attend la fin : fermer son champ lui laisse le texte à copier.
    await expect(editor).toHaveJSProperty('readOnly', true);
    await visitor.page.keyboard.press('Escape');
    // Le brouillon reste sous la barre du mode privé, qui ne le recouvre pas.
    await expect(visitor.page.getByLabel('Texte non enregistré')).toHaveValue('Avant la pause');
    await button(visitor.page, 'Fermer le brouillon').tap();
    await revealAll(owner.page);
    await expect(bar(visitor.page)).toHaveCount(0);
    await expect(bar(member.page)).toHaveCount(0);
    await button(member.page, 'Enregistrer les cellules').click();
    await expect.poll(async () => (await texts('table'))[0]).toContain('12 jours de travail');

    // Laissé ouvert, il reprend où il en était.
    await write('Pendant ');
    await startRound(owner.page);
    await expect(editor).toHaveJSProperty('readOnly', true);
    await revealAll(owner.page);
    await expect(editor).toBeEditable();
    await expect(editor).toHaveValue('Pendant ');
    await visitor.page.keyboard.type('puis après');
    await visitor.page.keyboard.press('Escape');
    await expect.poll(() => texts('sticky')).toContain('Pendant puis après');
  }, [table]);
});

test('notes refused after a series, a removal or an undo are kept once, or not at all', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, read }) => {
    const { page } = member;
    const live = await holdMessages(page);
    const saved = async () => (await read(member, '/private-workshop')).notes.map(note => note.text).sort();

    // Retiré avant la réponse du serveur : il ne revient pas.
    live.hold();
    await startRound(owner.page);
    await page.keyboard.press('n');
    await page.mouse.click(700, 560);
    await page.keyboard.type('Retiré aussitôt');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Delete');
    await live.waitFor('object_not_found');
    live.flush();
    await expect(bar(page)).toContainText('0 objet à vous');
    expect(await page.getByText('Une modification n’a pas pu être enregistrée.').count()).toBe(0);
    expect(await saved()).toEqual([]);
    await revealAll(owner.page);
    await expect(bar(page)).toHaveCount(0);

    // Une série demandée juste avant l’annonce : la fenêtre se ferme, les notes sont privées, une seule fois.
    await button(page, 'Plus d’outils').click();
    await page.getByRole('button', { name: /^Post-it en série/u }).click();
    const dialog = page.getByRole('dialog', { name: 'Ajouter des post-it en série', exact: true });
    await dialog.getByRole('textbox', { name: 'Une idée par ligne', exact: true }).fill('Première\nSeconde');
    live.hold();
    await startRound(owner.page);
    await button(dialog, 'Créer les post-it').click();
    await live.waitFor('sticky_private_workshop');
    live.flush();
    await expect(dialog).toHaveCount(0);
    await expect(mine(page)).toHaveCount(2);
    await expect.poll(saved).toEqual(['Première', 'Seconde']);
    await revealAll(owner.page);
    await expect(bar(page)).toHaveCount(0);

    // Annuler puis rétablir ne recrée pas, en double, ce que tous viennent de lire.
    const texts = async () => (await read(owner)).objects.map(object => object.text).sort();
    await expect.poll(texts).toEqual(['Déjà là', 'Idées', 'Première', 'Seconde']);
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
    await expect(button(page, 'Rétablir (Ctrl+Maj+Z)')).toBeDisabled();
  });
});

test('a change or a removal sent after its note was shown, the round still open, is given back or said', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, path, read }) => {
    const { page } = member;
    const url = `**${path}/private-workshop`;
    const saved = async () => (await read(member, '/private-workshop')).notes.map(note => note.text).sort();
    await openFacilitation(owner.page, 'Mode privé');
    await owner.page.getByRole('switch', { name: 'Chacun peut révéler ses objets avant la fin' }).check();
    await button(owner.page, 'Lancer le mode privé').click();
    await expect(bar(page)).toBeVisible();
    await privateModeRead(page);
    for (const [index, [x, text]] of [[460, 'Premier'], [760, 'Second']].entries()) {
      await page.keyboard.press('n');
      await page.mouse.click(x, 600);
      await expect(mine(page)).toHaveCount(index + 1);
      await page.keyboard.type(text);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
    await expect.poll(saved).toEqual(['Premier', 'Second']);

    // La page n’a pas encore appris que ses notes sont parues.
    const before = await read(member, '/private-workshop');
    await page.route(url, route => route.request().method() === 'GET' ? route.fulfill({ json: before }) : route.continue());
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const shown = await page.request.post(`${path}/private-workshop`, { headers: { 'X-Canevif-Account': user.id, Origin: new URL(page.url()).origin },
      data: { action: 'reveal-own', roundId: before.round.id } });
    expect(shown.status()).toBe(200);

    const given = page.getByRole('region', { name: 'Texte à reprendre', exact: true });
    await mine(page).filter({ hasText: 'Premier' }).dblclick();
    await page.keyboard.press('End');
    await page.keyboard.type(' corrigé');
    await page.keyboard.press('Escape');
    await expect(given).toContainText('Texte non confirmé : 1 objet.');
    await button(given, 'Fermer').click();
    await mine(page).filter({ hasText: 'Second' }).focus();
    await page.keyboard.press('Delete');
    await expect(given).toContainText('Retrait non confirmé : 1 objet. Supprimez-le s’il est sur le tableau.');
    await page.unroute(url);
    await button(given, 'Fermer').click();
    await expect(bar(page)).toBeVisible();
    await expect(mine(page)).toHaveCount(0);
    expect((await read(owner)).objects.map(object => object.text).sort()).toEqual(['Déjà là', 'Idées', 'Premier', 'Second']);
  });
});

test('a late refusal never blocks the next round, and a removal that came too late is said', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, path, read }) => {
    const url = `**${path}/private-workshop`;
    const saved = async view => (await read(view, '/private-workshop')).notes.map(note => note.text);
    const action = route => route.request().method() === 'POST' ? route.request().postDataJSON().action : 'read';

    // La fin répond avant l’envoi d’une note posée entre-temps : la page de l’animateur ignore encore la fin.
    const live = await holdMessages(owner.page);
    await startRound(owner.page);
    // Sa fenêtre d’explication prendrait le clic qui pose la note.
    await privateModeRead(owner.page);
    const late = {};
    const gate = name => new Promise(resolve => { late[name] = resolve; });
    const closing = gate('close');
    const refusing = gate('note');
    live.hold();
    const before = await read(owner, '/private-workshop');
    await owner.page.route(url, async route => {
      const sent = action(route);
      if (sent === 'read') return late.refused ? route.continue() : route.fulfill({ json: before });
      if (sent === 'save-note') { late.sent = true; await closing; }
      const response = await route.fetch();
      if (sent === 'close') late.closed = true; else late.refused = response.status();
      await (sent === 'close' ? closing : refusing);
      await route.fulfill({ response });
    });
    await revealAll(owner.page);
    await expect.poll(() => late.closed).toBe(true);
    await owner.page.keyboard.press('Escape');
    await owner.page.keyboard.press('n');
    await owner.page.mouse.click(700, 560);
    await expect(mine(owner.page)).toHaveCount(1);
    await expect.poll(() => late.sent).toBe(true);
    late.close();
    await expect.poll(() => late.refused).toBe(409);
    await expect(mine(owner.page)).toHaveCount(0);
    const delivered = owner.page.waitForResponse(response => response.status() === 409 && response.url().endsWith('/private-workshop'));
    late.note();
    await delivered;
    live.flush();
    await owner.page.unroute(url);
    await expect(bar(owner.page)).toHaveCount(0);
    await startRound(owner.page);
    await privateModeRead(owner.page);
    await owner.page.keyboard.press('n');
    await owner.page.mouse.click(700, 560);
    await owner.page.keyboard.type('Manche suivante');
    await owner.page.keyboard.press('Escape');
    await expect.poll(() => saved(owner)).toEqual(['Manche suivante']);

    // Retirée pendant un envoi que le serveur refuse : le retrait part quand même.
    const { page } = member;
    await expect(bar(page)).toBeVisible();
    await privateModeRead(page);
    let refuse;
    const refusal = new Promise(resolve => { refuse = resolve; });
    let held = 0;
    await page.route(url, async route => {
      if (action(route) !== 'save-note' || held++) return route.continue();
      await refusal;
      await route.fulfill({ status: 409, json: { error: 'La limite de contributions de ce tour est atteinte.', code: 'private_workshop_limit' } });
    });
    await page.keyboard.press('n');
    await page.mouse.click(700, 660);
    await page.keyboard.press('Escape');
    await expect.poll(() => held).toBe(1);
    await page.keyboard.press('Delete');
    refuse();
    await expect(mine(page)).toHaveCount(0);
    await page.unroute(url);
    await page.keyboard.press('n');
    await page.mouse.click(700, 660);
    await page.keyboard.type('Écrite puis retirée');
    await page.keyboard.press('Escape');
    await expect.poll(() => saved(member)).toEqual(['Écrite puis retirée']);

    // Un retrait resté en route quand tout paraît : son auteur l’apprend.
    await page.route(url, route => action(route) === 'delete-note' ? route.abort('failed') : route.continue());
    await mine(page).focus();
    await page.keyboard.press('Delete');
    await expect(bar(page).getByText(/Connexion interrompue/)).toBeVisible();
    await revealAll(owner.page);
    const ended = page.getByRole('region', { name: 'Mode privé terminé', exact: true });
    await expect(ended).toContainText('Retrait non confirmé : 1 objet. Supprimez-le s’il est sur le tableau.');
    await expect(button(ended, 'Copier le texte')).toHaveCount(0);
    await button(ended, 'Fermer').click();
    await expect(ended).toHaveCount(0);
    expect((await read(owner)).objects.map(object => object.text).sort()).toEqual(['Déjà là', 'Idées', 'Manche suivante', 'Écrite puis retirée']);
  });
});

test('during a round, typing on the outline of another person writes nothing and a note dragged from the toolbar stays private', async ({ browser }) => {
  test.setTimeout(60_000);
  await withWorkshop(browser, undefined, async ({ owner, member, read }) => {
    await startRound(owner.page);
    await expect(bar(member.page)).toBeVisible();
    await privateModeRead(member.page);
    const common = await read(owner);
    await owner.page.keyboard.press('n');
    await owner.page.mouse.click(700, 560);
    await owner.page.keyboard.type('Idée du propriétaire');
    await owner.page.keyboard.press('Escape');

    await expect(outlines(member.page)).toHaveCount(1);
    const outline = await outlines(member.page).boundingBox();
    await member.page.mouse.click(outline.x + outline.width / 2, outline.y + outline.height / 2);
    await expect(member.page.getByTestId('board-canvas')).toBeFocused();
    await member.page.keyboard.type('xy');
    await expect(member.page.getByTestId('canvas-text-editor')).toHaveCount(0);
    await expect(mine(member.page)).toHaveCount(0);

    const tool = await button(member.page, 'Post-it (N)').boundingBox();
    await member.page.mouse.move(tool.x + tool.width / 2, tool.y + tool.height / 2);
    await member.page.mouse.down();
    await member.page.mouse.move(1060, 640, { steps: 6 });
    await member.page.mouse.up();
    await expect(field(member.page)).toBeFocused();
    await member.page.keyboard.type('Glissée');
    await member.page.keyboard.press('Escape');
    await expect(mine(member.page)).toHaveAttribute('aria-label', 'Mon post-it privé : Glissée');
    await expect.poll(async () => (await read(member, '/private-workshop')).notes.map(note => note.text)).toEqual(['Glissée']);
    await expect(outlines(owner.page)).toHaveCount(1);
    expect(await read(owner)).toMatchObject({ revision: common.revision, objects: common.objects });
  });
});

// Vu à la main : Tab menait au minuteur, et l’idée suivante, prise pour des raccourcis, se perdait.
test('Tab chains private notes as on the board, and leaves an empty one without adding another', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, read }) => {
    const { page } = member;
    const saved = async () => (await read(member, '/private-workshop')).notes;
    await startRound(owner.page);
    await expect(bar(page)).toBeVisible();
    await page.getByTestId('board-canvas').dblclick({ position: { x: 1000, y: 500 } });
    await expect(field(page)).toBeFocused();
    for (const text of ['Première idée', 'Deuxième idée', 'Troisième idée']) {
      await page.keyboard.type(text);
      await expect(field(page)).toHaveValue(text);
      await page.keyboard.press('Tab');
      await expect(field(page)).toHaveValue('');
      await expect(field(page)).toBeFocused();
    }
    await expect(mine(page)).toHaveCount(4);
    // La série avance vers la droite, sur la même ligne, et la dernière note reste entière à l’écran.
    // La vue glisse à l’image suivante, après l’ouverture du champ.
    await expect.poll(() => mine(page).evaluateAll(notes => Math.max(...notes.map(note => note.getBoundingClientRect().right)))).toBeLessThanOrEqual(1440);
    const boxes = await mine(page).evaluateAll(notes => notes.map(note => { const { x, y, right } = note.getBoundingClientRect(); return { x, y, right }; }).sort((a, b) => a.x - b.x));
    for (const [index, box] of boxes.entries()) if (index) {
      expect(box.x).toBeGreaterThan(boxes[index - 1].right);
      expect(Math.abs(box.y - boxes[0].y)).toBeLessThanOrEqual(1);
    }
    expect(boxes.at(-1).right).toBeLessThanOrEqual(1440);
    // Vide, la dernière note rend la touche au navigateur : aucune note de plus.
    await page.keyboard.press('Tab');
    await expect(field(page)).toHaveCount(0);
    await expect(mine(page)).toHaveCount(4);
    await expect.poll(async () => (await saved()).map(note => note.text).filter(Boolean).sort()).toEqual(['Deuxième idée', 'Première idée', 'Troisième idée']);
    await expect(outlines(owner.page)).toHaveCount(4);
    // Annuler retire d’abord la note vide, sans toucher au texte d’avant.
    await mine(page).filter({ hasText: 'Troisième idée' }).dblclick();
    await expect(field(page)).toHaveValue('Troisième idée');
    await page.keyboard.press('Tab');
    await expect(field(page)).toHaveValue('');
    await expect(mine(page)).toHaveCount(5);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(mine(page)).toHaveCount(4);
    await mine(page).filter({ hasText: 'Troisième idée' }).dblclick();
    await page.keyboard.type(' bis');
    await page.keyboard.press('Tab');
    await expect(field(page)).toHaveValue('');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(mine(page)).toHaveCount(4);
    const edited = mine(page).filter({ hasText: 'Troisième idée bis' });
    await expect(edited).toHaveCount(1);
    // Souris restée sur sa note : le texte collé se range à côté, sans la couvrir.
    await edited.click();
    await page.evaluate(() => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', 'Texte collé');
      const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
      if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
      document.activeElement.dispatchEvent(event);
    });
    const pair = page.getByRole('group', { name: /(?:Troisième idée bis|Texte collé)$/u });
    await expect(pair).toHaveCount(2);
    const [first, second] = await pair.evaluateAll(notes => notes.map(note => note.getBoundingClientRect().toJSON()));
    expect(first.right <= second.left || second.right <= first.left || first.bottom <= second.top || second.bottom <= first.top).toBe(true);
    expect(Math.hypot(first.x - second.x, first.y - second.y)).toBeLessThan(400);
  });
});

// Vu en CI : la fenêtre d’explication s’ouvrait entre deux gestes et avalait le clic suivant.
test('the private-mode explanation waits for a quiet moment, never between two clicks or over an open menu', async ({ browser }) => {
  await withWorkshop(browser, undefined, async ({ owner, member }) => {
    const { page } = member;
    const intro = page.getByRole('dialog', { name: 'Mode privé', exact: true });
    const canvas = page.getByTestId('board-canvas');
    // Les clics partent de la page, à son heure : envoyés d’ici, une machine chargée les écartait de plus que le calme attendu (0,7 s).
    await canvas.evaluate(surface => {
      const state = window.quietClicks = { clicks: 0, seen: 0 };
      const { left, top } = surface.getBoundingClientRect();
      const press = () => {
        if (document.querySelector('dialog.voting-invitation')) state.seen++;
        if (state.seen || document.querySelector('[role="menu"]')) return;
        for (const type of ['pointerdown', 'pointerup']) surface.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true,
          pointerType: 'mouse', button: 0, buttons: type === 'pointerdown' ? 1 : 0, clientX: left + 1000, clientY: top + 500 }));
        state.clicks++;
        setTimeout(press, 250);
      };
      press();
    });
    const clicks = () => page.evaluate(() => window.quietClicks);
    await startRound(owner.page);
    await expect(bar(page)).toBeVisible();
    const { clicks: before } = await clicks();
    await expect.poll(async () => (await clicks()).clicks, { timeout: 15_000 }).toBeGreaterThan(before + 8);
    await canvas.click({ button: 'right', position: { x: 1000, y: 500 } });
    await expect(page.getByRole('menu')).toBeVisible();
    expect((await clicks()).seen).toBe(0);
    await page.waitForTimeout(1500);
    await expect(intro).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(intro).toBeVisible();
    await button(intro, 'J’ai compris').click();
    await expect(intro).toHaveCount(0);
  }, undefined, true);
});

test('a text refused by a round comes back to its author even if its note is deleted before the page learns it', async ({ browser }) => {
  await withWorkshop(browser, undefined, async ({ owner, member, path, read }) => {
    const { page } = member;
    const receipts = await slowReceipts(page);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    // La page n’apprend ni la manche, ni le refus de son texte.
    receipts.hold();
    await startRound(owner.page);
    const box = await page.getByTestId('board-canvas').boundingBox();
    await page.mouse.dblclick(box.x + box.width / 2 - 300, box.y + box.height / 2 - 20);
    await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(', écrit sans le savoir');
    await page.keyboard.press('Escape');
    await expect.poll(() => receipts.waiting('error')).toBe(1);
    await receipts.down();
    receipts.resume();
    await revealAll(owner.page);
    await expect(bar(owner.page)).toHaveCount(0);
    const note = (await read(owner)).objects.find(({ text }) => text === 'Déjà là');
    await writeAs(owner.page, path.split('/').at(-1), { kind: 'delete', objectId: note.id });
    receipts.up();
    await expect(page.getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Déjà là, écrit sans le savoir', { timeout: 20_000 });
    for (const text of await owner.received()) expect(text).not.toContain('sans le savoir');
  });
});

test('la manche se termine au milieu d’une phrase : toute la phrase revient à son auteur, et rien ne part sur le tableau', async ({ browser }) => {
  test.setTimeout(90_000);
  await withWorkshop(browser, undefined, async ({ owner, member, read }) => {
    await startRound(owner.page);
    await privateModeRead(member.page);
    await member.page.keyboard.press('n');
    await member.page.mouse.click(700, 560);
    await member.page.keyboard.type('Je pense');
    const before = (await read(owner)).objects.length;
    const phrase = ' que notre titre reste trop long';
    await button(owner.page, 'Terminer').click();
    const dialog = owner.page.getByRole('dialog', { name: 'Terminer le mode privé ?' });
    await expect(dialog).toBeVisible();
    await Promise.all([member.page.keyboard.type(phrase.repeat(3), { delay: 45 }), button(dialog, 'Révéler').click()]);
    const ended = member.page.getByRole('region', { name: 'Mode privé terminé', exact: true });
    await expect(ended).toBeVisible();
    // La pause qui clôt la phrase.
    await member.page.waitForTimeout(2000);
    const { objects } = await read(owner);
    // Rien de plus que la note révélée, telle qu’elle était enregistrée.
    expect(objects.length).toBeLessThanOrEqual(before + 1);
    if (browser.browserType().name() === 'chromium') await member.page.context().grantPermissions(['clipboard-write']);
    await button(ended, 'Copier le texte').click();
    await expect.poll(() => pastedText(member.page)).toBe('Je pense' + phrase.repeat(3));
  });
});
