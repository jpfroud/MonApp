import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { temporaryDatabase } from '../product/support.mjs';
import { openFacilitation, presentInWindow, registerByApi } from './support.mjs';
import { makeVisitorApp } from './visitor-app.mjs';

const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const bar = page => page.getByRole('region', { name: 'Vote en cours', exact: true });
const invitation = page => page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Commencer à voter', exact: true }) });
const mark = (page, object) => page.locator(`[data-testid="canvas-vote-mark"][data-object-id="${object.id}"]`);
/** Referme la page des résultats, ouverte d’elle-même à la fin du vote. */
const closePage = page => button(page.getByRole('dialog', { name: 'Résultats des votes', exact: true }), 'Fermer').click();
const warning = 'À un ou deux votants, le résultat peut révéler le choix de chacun.';

// Sous WebKit, `route` ne voit pas les demandes d’une page suivie par le service worker.
test.use({ trace: 'off', screenshot: 'off', serviceWorkers: 'block' });

const sizes = {
  '1440': { viewport: { width: 1440, height: 900 } },
  '390': { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
};

async function openVote(browser, size, cleanup, extra = [], memberRole = 'viewer') {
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
  async function page() {
    const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', locale: 'fr-FR', acceptDownloads: true, ...sizes[size] });
    contexts.push(context);
    // Un essai peut couper le direct et retenir son retour : `holdSockets` referme chaque nouvelle connexion.
    await context.addInitScript(() => {
      const Native = window.WebSocket;
      window.liveSockets = [];
      window.WebSocket = class extends Native {
        constructor(...input) {
          super(...input);
          window.liveSockets.push(this);
          if (window.holdSockets) this.close();
        }
      };
    });
    return context.newPage();
  }

  const [owner, member, visitor] = await Promise.all([page(), page(), page()]);
  const sent = [];
  for (const view of [member, visitor]) view.on('websocket', socket => socket.on('framesent', ({ payload }) => sent.push(JSON.parse(payload.toString()))));
  await registerByApi(owner, 'Nour Animation');
  await registerByApi(member, 'Mina Lectrice');
  const { user } = await (await owner.request.get('/api/auth/me')).json();
  const account = { 'X-Canevif-Account': user.id, Origin: origin };
  const note = (text, x, y, color) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 130, h: 130, color });
  const objects = [note('Simplifier l’accueil', -145, -145, '#fff1a8'), note('Mode hors ligne', 15, -145, '#cfeee0'),
    note('Export en PDF', -145, 15, '#ffd9cf'), note('Raccourcis clavier', 15, 15, '#d8e6ff'), ...extra];
  const imported = await owner.request.post('/api/boards/import', { headers: account, data: { name: 'Priorités du trimestre', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  await owner.request.put(`${path}/start-view`, { headers: account, data: { x: 0, y: 0, zoom: 1 } });
  const invited = await (await owner.request.post(`${path}/invite`, { headers: account, data: { role: memberRole } })).json();
  const joined = await member.request.post('/api/invites/redeem', { headers: { Origin: origin }, data: { token: invited.token } });
  expect(joined.status()).toBe(200);
  const issued = await owner.request.post(`${path}/visitor-link`, { headers: account, data: { role: 'contribute', durationHours: 1 } });
  const { token } = await issued.json();
  await visitor.goto(`/visiteur#visiteur=${token}`);
  await button(visitor, 'Entrer en visiteur').click();
  await expect(visitor.getByTestId('board-canvas')).toBeVisible();
  for (const view of [owner, member]) {
    await view.goto(`/?board=${board.id}`);
    await expect(view.locator('#connection-status')).toContainText('En direct');
  }

  /** Centre d’un objet à l’écran, déduit de la position que le tableau donne à sa bulle ou du cadrage initial. */
  async function at(view, object) {
    const box = await view.getByTestId('board-canvas').boundingBox();
    return { x: box.x + box.width / 2 + object.x + object.w / 2, y: box.y + box.height / 2 + object.y + object.h / 2 };
  }
  async function press(view, object, { remove = false } = {}) {
    const { x, y } = await at(view, object);
    if (size === '1440') {
      if (remove) await view.keyboard.down('Shift');
      await view.mouse.click(x, y);
      if (remove) await view.keyboard.up('Shift');
    } else if (!remove) await view.touchscreen.tap(x, y);
    else if (view.context().browser().browserType().name() !== 'chromium') {
      // Un appui long natif n’existe que sous Chromium. Ailleurs, un pointeur synthétique suit les mêmes commandes, sans capture native.
      const finger = (type, held) => view.getByTestId('board-canvas').evaluate((surface, { type, held, x, y }) => {
        if (held) Object.assign(surface, { setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {} });
        surface.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 71, isPrimary: true,
          button: 0, buttons: held ? 1 : 0, clientX: x, clientY: y }));
        if (!held) for (const name of ['setPointerCapture', 'hasPointerCapture', 'releasePointerCapture']) delete surface[name];
      }, { type, held, x, y });
      await finger('pointerdown', true);
      return () => finger('pointerup', false);
    } else {
      const session = await view.context().newCDPSession(view);
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      return () => session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    return () => {};
  }
  /** Lance le vote réglé, puis y entre comme tout le monde. */
  async function launch(setup, votes = 3) {
    for (let count = 1; count < votes; count++) await button(setup, 'Un vote de plus').click();
    await button(setup, 'Lancer le vote').click();
    await button(invitation(owner), 'Commencer à voter').click();
  }
  async function openSetup() {
    if (size === '1440') await button(owner, 'Animer').click();
    else {
      await owner.getByRole('button', { name: /^Plus de commandes/u }).click();
      await owner.getByRole('menuitem', { name: 'Animer', exact: true }).press('ArrowRight');
    }
    await owner.getByRole('menuitem', { name: 'Vote', exact: true }).press('ArrowRight');
    await owner.getByRole('menuitem', { name: 'Lancer un vote', exact: true }).click();
    return owner.getByRole('dialog', { name: 'Lancer un vote', exact: true });
  }
  return { owner, member, visitor, sent, objects, page, press, openSetup, launch, path, account, origin, token, databasePath: database.path };
}

for (const size of Object.keys(sizes)) {
  test(`a member and a visitor vote on the objects at ${size} px and everyone reads anonymous totals`, async ({ browser }) => {
    test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
    test.setTimeout(90_000);
    const cleanup = [];
    try {
      const { owner, member, visitor, sent, objects, press, openSetup, launch } = await openVote(browser, size, cleanup);
      const [home, offline, pdf] = objects;
      const setup = await openSetup();
      await setup.getByLabel('Nom du vote').fill('Que livrer d’abord ?');
      await expect(setup).toContainText(warning);
      // Le réglage entier se lit sans défiler, ordinateur ou téléphone.
      expect(await setup.evaluate(({ scrollHeight, clientHeight }) => scrollHeight - clientHeight)).toBeLessThanOrEqual(0);
      await launch(setup, 2);
      await expect(bar(owner)).toContainText('2 votes restants');
      // Pendant son vote, une personne n’a plus la barre d’outils.
      await expect(owner.locator('.board-tools')).toBeHidden();
      // Un premier bulletin peut arriver pendant que cette fenêtre est ouverte : l’avertissement y est déjà.
      const closing = owner.getByRole('dialog', { name: 'Terminer le vote ?', exact: true });
      await button(bar(owner), 'Terminer').click();
      await expect(closing).toContainText('2 autres personnes ont encore des votes à placer.');
      await expect(closing).toContainText(warning);
      await button(closing, 'Annuler').click();

      // Chacun est prévenu avant de voter, visiteur compris.
      for (const view of [member, visitor]) {
        await expect(invitation(view)).toContainText('Vous avez 2 votes');
        await expect(invitation(view)).toHaveAccessibleDescription(new RegExp(warning.replaceAll('.', '\\.'), 'u'));
      }
      // Une frappe en cours n’accepte rien à la place de la personne ; « Plus tard » garde la barre.
      await member.keyboard.press('Enter');
      await expect(invitation(member)).toBeVisible();
      await button(invitation(member), 'Plus tard').click();
      await expect(invitation(member)).toHaveCount(0);
      await expect(bar(member)).toContainText('2 votes par personne');
      await expect(button(bar(member), 'Participer')).toHaveAccessibleDescription(`Vote anonyme. ${warning}`);
      await expect(button(bar(member), 'Terminer')).toHaveCount(0);
      await button(bar(member), 'Participer').click();
      await button(invitation(visitor), 'Commencer à voter').click();
      await expect(bar(owner)).toContainText('3 personnes votent encore');

      await expect(bar(member)).toContainText('2 votes restants');
      const joinedAt = sent.length;
      await press(member, home);
      await expect(mark(member, home)).toHaveText('1');
      await press(member, home);
      await expect(mark(member, home)).toHaveText('2');
      await expect(bar(member)).toContainText('Tous vos votes sont placés');
      await press(member, offline);
      await expect(bar(member).getByRole('alert')).toContainText('utilisé tous vos votes');
      const release = await press(member, home, { remove: true });
      await expect(mark(member, home)).toHaveText('1');
      await release();
      await expect(bar(member)).toContainText('1 vote restant');
      await expect(mark(member, home)).toHaveText('1');
      await press(member, offline);
      await expect(mark(member, offline)).toHaveText('1');

      await press(visitor, home);
      await expect(mark(visitor, home)).toHaveText('1');
      await expect(bar(owner)).toContainText('2 votants');
      for (const object of objects) await expect(mark(owner, object)).toHaveCount(0);

      // Un curseur, un laser ou une vue suivie désignerait l’objet choisi à toute la salle.
      const leaks = sent.slice(joinedAt).filter(({ type, active }) => type === 'view' || type.startsWith('laser') || type === 'presence' && active);
      expect(leaks).toEqual([]);

      // La liste vote sans viser le tableau.
      await button(bar(visitor), 'Voter depuis une liste').click();
      const list = visitor.getByRole('dialog', { name: 'Mes votes', exact: true });
      await button(list, `Voter pour « ${pdf.text} »`).press('Enter');
      await expect(mark(visitor, pdf)).toHaveText('1');
      await visitor.keyboard.press('Escape');
      await expect(bar(visitor)).toContainText('Tous vos votes sont placés · 2 votants');

      for (const view of [owner, member, visitor]) await expect(bar(view)).not.toContainText(warning);
      await press(owner, home);
      for (const view of [owner, member, visitor]) {
        await expect(bar(view)).toContainText('3 votants');
        // Une seule rangée : les commandes sont en face du texte.
        if (size === '1440') expect((await bar(view).boundingBox()).height).toBeLessThan(64);
      }
      // Trois votants, et les autres ont placé tous leurs votes : un clic termine, et la page des résultats s’ouvre chez chacun.
      await expect(bar(owner)).toContainText('1 personne vote encore');
      await button(bar(owner), 'Terminer').click();
      for (const view of [member, visitor]) await button(view.getByRole('dialog', { name: 'Résultats des votes', exact: true }), 'Fermer').click();
      const results = owner.getByRole('dialog', { name: 'Résultats des votes', exact: true });
      const rows = results.getByRole('row');
      await expect(rows).toHaveCount(4);
      // Chaque objet se reconnaît à son image, dessinée comme sur le tableau.
      // Une image à la fois : lues ensemble, elles font planter le Firefox de Playwright.
      const pictures = results.locator('tbody img');
      await expect(pictures).toHaveCount(3);
      for (let index = 0; index < 3; index++) await expect.poll(() => pictures.nth(index).evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
      await expect(rows.nth(1)).toContainText(home.text);
      if (size === '1440') {
        // Tablette droite : le nom de l’objet garde de quoi se lire.
        for (const width of [768, 820]) {
          await owner.setViewportSize({ width, height: 1024 });
          expect((await rows.nth(1).locator('.voting-results__words').boundingBox()).width, `${width} px`).toBeGreaterThan(120);
        }
        await owner.setViewportSize({ width: 1440, height: 900 });
      }
      await expect(rows.nth(1).getByRole('cell').nth(2)).toHaveText('3');
      await expect(rows.nth(1).getByRole('cell').nth(3)).toHaveText('3');
      for (const secret of ['Mina', 'Nour', warning]) await expect(results).not.toContainText(secret);
      const downloading = owner.waitForEvent('download');
      await button(results, 'Exporter en CSV').click();
      const csv = await readFile(await (await downloading).path(), 'utf8');
      expect(csv.split('\r\n').slice(0, 2)).toEqual(['\uFEFF"Rang","Votes","Votants","Texte","Type"', `"1","3","3","${home.text}","Post-it"`]);
      expect(csv).not.toMatch(/Mina|Nour|visiteur|@/u);
      // Page fermée, les voix restent sur les objets, pour les trois rôles ; les masquer ne vaut que pour soi.
      await button(results, 'Fermer').click();
      for (const view of [owner, member, visitor]) await expect(mark(view, home)).toHaveText('3');
      await expect(owner.locator('.board-tools')).toBeVisible();
      await button(owner, 'Masquer les votes').click();
      await expect(mark(owner, home)).toHaveCount(0);
      for (const view of [member, visitor]) await expect(mark(view, home)).toHaveText('3');
      const outcome = visitor.getByRole('region', { name: 'Résultat du vote', exact: true });
      await expect(outcome).toContainText('Vote terminé · 3 votants');

      // Le mode privé prend la place de la barre du vote terminé, puis la rend.
      await openFacilitation(owner, 'Mode privé');
      await button(owner, 'Lancer le mode privé').click();
      for (const view of [member, visitor]) await expect(view.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
      await expect(member.getByRole('region', { name: 'Résultat du vote', exact: true })).toHaveCount(0);
      await expect(outcome).toHaveCount(0);
      await button(owner, 'Terminer').click();
      await button(owner.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
      await expect(outcome).toBeVisible();
      await button(member, 'Résultats').click();
      const reading = member.getByRole('dialog', { name: 'Résultats des votes', exact: true });
      await expect(reading.getByRole('row')).toHaveCount(4);
      await expect(button(reading, 'Supprimer ce vote')).toHaveCount(0);
    } finally { for (const step of cleanup.reverse()) await step(); }
  });
}

test('a vote limited to a selection is replayed, shows the totals of a single voter after a warning and disappears once deleted', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(90_000);
  const cleanup = [];
  try {
    const { owner, member, visitor, objects, press, openSetup, launch, path, account, databasePath } = await openVote(browser, '1440', cleanup);
    const [home, offline, pdf] = objects;
    await press(owner, home);
    await owner.keyboard.down('Shift');
    await owner.mouse.click(...Object.values(await owner.getByTestId('board-canvas').boundingBox().then(box => ({
      x: box.x + box.width / 2 + offline.x + offline.w / 2, y: box.y + box.height / 2 + offline.y + offline.h / 2 }))));
    await owner.keyboard.up('Shift');
    const setup = await openSetup();
    await expect(setup.getByLabel('La sélection (2)')).toBeChecked();
    await launch(setup);
    await expect(bar(owner)).toContainText('3 votes restants');
    await button(invitation(member), 'Commencer à voter').click();
    // Un objet hors du vote le dit une fois.
    await press(member, pdf);
    await expect(bar(member).getByRole('alert')).toContainText('ne fait pas partie du vote');
    await press(member, offline);
    await expect(mark(member, offline)).toHaveText('1');
    await expect(mark(member, pdf)).toHaveCount(0);
    await expect(bar(member).getByRole('alert')).toHaveCount(0);

    // Revenir au tableau garde le bulletin ; recharger aussi.
    await button(bar(member), 'Revenir au tableau').click();
    await member.reload();
    await button(bar(member), 'Reprendre').click();
    await expect(mark(member, offline)).toHaveText('1');

    // Le serveur compte les personnes présentes : celle qui vient de recharger est de retour.
    await expect(bar(owner)).toContainText('1 votant · 3 personnes votent encore');
    await button(bar(owner), 'Terminer').click();
    const closing = owner.getByRole('dialog', { name: 'Terminer le vote ?', exact: true });
    await expect(closing).toContainText('2 autres personnes ont encore des votes à placer.');
    await expect(closing).toContainText(warning);
    await button(closing, 'Terminer').click();
    const results = owner.getByRole('dialog', { name: 'Résultats des votes', exact: true });
    await expect(results).toContainText('1 vote · 1 votant · 3 par personne');
    await expect(results).toContainText(warning);
    await expect(results.getByRole('row')).toHaveCount(2);
    await expect(results.getByRole('row').nth(1)).toContainText(offline.text);
    await expect(results).not.toContainText('Mina');
    const downloading = owner.waitForEvent('download');
    await button(results, 'Exporter en CSV').click();
    expect(await readFile(await (await downloading).path(), 'utf8'))
      .toBe(`\uFEFF"Rang","Votes","Votants","Texte","Type"\r\n"1","1","1","${offline.text}","Post-it"\r\n`);
    await button(results, 'Afficher sur le tableau').click();
    await expect(mark(owner, offline)).toHaveText('1');
    const shown = owner.getByRole('region', { name: 'Résultat du vote', exact: true });
    await expect(shown).toContainText('Vote terminé · 1 votant');
    await expect(mark(visitor, offline)).toHaveText('1');

    // Un vote clos quand les petits totaux n’étaient pas gardés le dit toujours.
    const { sessions: [{ id }] } = await (await owner.request.get(`${path}/voting/history`, { headers: account })).json();
    const database = new DatabaseSync(databasePath);
    try {
      database.prepare('UPDATE board_activities SET results = ? WHERE id = ?').run(JSON.stringify({ responseCount: 1, withheld: true, entries: [] }), id);
    } finally { database.close(); }
    await button(shown, 'Résultats').click();
    await expect(results).toContainText('Moins de 3 personnes ont voté. Le classement révélerait leur choix : il n’a pas été conservé.');
    await expect(results.getByRole('row')).toHaveCount(0);
    await expect(button(results, 'Exporter en CSV')).toHaveCount(0);
    await button(results, 'Supprimer ce vote').click();
    await expect(results.getByText('Supprimer ce vote ? Ses résultats seront perdus pour tout le monde.')).toBeVisible();
    await button(results, 'Supprimer définitivement').click();
    await expect(results).toContainText('Aucun vote terminé');
    expect((await (await owner.request.get(`${path}/voting/history`, { headers: account })).json()).sessions).toEqual([]);
  } finally { for (const step of cleanup.reverse()) await step(); }
});

test('the launcher votes as soon as invited, even when a reading answers before the launch', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(90_000);
  const cleanup = [];
  try {
    const { owner, member, objects, press, openSetup, path, account } = await openVote(browser, '1440', cleanup);
    const [home, offline, pdf] = objects;
    const setup = await openSetup();

    // Une lecture part avant le lancement et répond après lui ; la réponse du lancement n’arrive qu’une fois les votes partis.
    const [reading, launched, voted, resumed] = Array.from({ length: 4 }, () => Promise.withResolvers());
    cleanup.push(() => { for (const { resolve } of [launched, voted, resumed]) resolve(); });
    let phase = 'before';
    const reorder = async route => {
      const request = route.request();
      if (request.method() === 'GET') {
        if (phase === 'before') {
          phase = 'reading';
          reading.resolve();
          await launched.promise;
        } else if (phase === 'answered') await resumed.promise;
        return route.continue();
      }
      if (request.postDataJSON().action !== 'start') return route.continue();
      const response = await route.fetch();
      launched.resolve();
      await voted.promise;
      phase = 'answered';
      return route.fulfill({ response });
    };
    await owner.route('**/voting', reorder);
    await reading.promise;
    for (let count = 1; count < 3; count++) await button(setup, 'Un vote de plus').click();
    await button(setup, 'Lancer le vote').click();
    // Le vote ouvert ferme son réglage sans attendre cette réponse.
    await expect(bar(owner)).toContainText('3 votes par personne');
    await expect(setup).toHaveCount(0);
    await button(bar(owner), 'Participer').click();
    for (const object of [home, offline, pdf]) await press(owner, object);
    for (const object of [home, offline, pdf]) await expect(mark(owner, object)).toHaveText('1');
    await expect(bar(owner)).toContainText('Tous vos votes sont placés · 1 votant');

    // La réponse tardive n’efface pas ces votes, et le bulletin reste modifiable.
    voted.resolve();
    await expect.poll(() => phase).toBe('answered');
    for (const object of [home, offline, pdf]) await expect(mark(owner, object)).toHaveText('1');

    await owner.keyboard.down('Shift');
    await press(owner, pdf);
    await owner.keyboard.up('Shift');
    await expect(mark(owner, pdf)).toHaveCount(0);
    resumed.resolve();
    await expect(bar(owner)).toContainText('1 vote restant');
    await expect(bar(owner).getByRole('alert')).toHaveCount(0);
    const read = async () => (await (await owner.request.get(`${path}/voting`, { headers: account })).json()).active;
    await expect.poll(async () => (await read()).mine.votes).toEqual([home.id, offline.id].sort());
    await owner.unroute('**/voting', reorder);

    // Un lancement resté sans réponse n’engage pas la personne : le vote trouvé ensuite lui est proposé.
    expect((await owner.request.post(`${path}/voting`, { headers: account, data: { action: 'close', id: (await read()).id } })).status()).toBe(200);
    await button(owner.getByRole('dialog', { name: 'Résultats des votes', exact: true }), 'Fermer').click();
    const again = await openSetup();
    const loseAnswer = async route => {
      if (route.request().method() !== 'POST') return route.continue();
      await route.fetch();
      return route.abort();
    };
    await owner.route('**/voting', loseAnswer);
    await button(again, 'Lancer le vote').click();
    for (const view of [member, owner]) await expect(button(invitation(view), 'Commencer à voter')).toBeVisible();
    await owner.unroute('**/voting', loseAnswer);
  } finally { for (const step of cleanup.reverse()) await step(); }
});

test('a locked area under a text receives votes, an interrupted vote leaves later and a repeated key never closes the session', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(90_000);
  const cleanup = [];
  try {
    const area = { id: randomUUID(), type: 'frame', text: 'Parcours', x: 200, y: -145, w: 240, h: 290, locked: true };
    const label = { id: randomUUID(), type: 'text', text: 'À lire avant', x: 250, y: -20, w: 140, h: 40 };
    const { owner, member, press, openSetup, launch, path, account } = await openVote(browser, '1440', cleanup, [area, label]);
    const setup = await openSetup();
    for (const kind of ['Post-it', 'Texte']) await setup.getByRole('checkbox', { name: new RegExp(`^${kind}`, 'u') }).uncheck();
    await setup.getByRole('checkbox', { name: /^Zone/u }).check();
    await launch(setup);

    // Entrée répétée : la barre change sous le doigt, sans atteindre « Terminer ».
    await button(bar(owner), 'Revenir au tableau').click();
    await button(bar(owner), 'Participer').focus();
    for (let index = 0; index < 4; index += 1) await owner.keyboard.press('Enter');
    await expect(bar(owner)).toContainText('3 votes restants');
    await expect(bar(owner)).toBeFocused();
    await expect(owner.getByRole('dialog')).toHaveCount(0);

    await button(invitation(member), 'Commencer à voter').click();
    await press(member, area);
    await expect(mark(member, area)).toHaveText('1');
    await expect(bar(owner)).toContainText('1 votant');

    // Une coupure garde le vote à l’écran et l’envoie au retour du réseau.
    await member.route('**/voting', route => route.abort());
    await press(member, area);
    await expect(bar(member).getByRole('alert')).toContainText('partiront dès son retour');
    await expect(mark(member, area)).toHaveText('2');
    await member.unroute('**/voting');
    await expect(bar(member).getByRole('alert')).toHaveCount(0, { timeout: 20_000 });
    await expect(bar(member)).toContainText('1 vote restant');
    const { active } = await (await owner.request.get(`${path}/voting`, { headers: account })).json();

    // Une réponse perdue après l’enregistrement ne compte pas deux fois et ne perd pas le vote.
    let lost = 0;
    let cut = 0;
    const loseAnswer = async route => {
      if (route.request().method() !== 'POST' || lost > 0) return route.continue();
      lost += 1;
      await route.fetch();
      await route.abort();
      cut += 1;
    };
    await member.route('**/voting', loseAnswer);
    await press(member, area);
    await expect(bar(member)).toContainText('Tous vos votes sont placés');
    // La coupure elle-même, pas seulement son début : sinon le rechargement la rencontre.
    await expect.poll(() => cut).toBe(1);
    await expect(bar(member).getByRole('alert')).toHaveCount(0, { timeout: 20_000 });
    await member.unroute('**/voting', loseAnswer);
    await member.reload();
    await button(bar(member), 'Reprendre').click();
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await expect(mark(member, area)).toHaveText('3');

    // Un serveur qui refuse les envois mais répond aux lectures ne reçoit pas de rafale.
    const sends = [];
    let reads = 0;
    const saturated = route => {
      if (route.request().method() === 'POST') {
        sends.push(Date.now());
        return route.fulfill({ status: 429, json: { code: 'rate_limited', message: 'Trop de demandes.' } });
      }
      if (sends.length) reads += 1;
      return route.continue();
    };
    await member.route('**/voting', saturated);
    await member.keyboard.down('Shift');
    await press(member, area);
    await member.keyboard.up('Shift');
    await expect.poll(() => reads, { timeout: 20_000 }).toBeGreaterThanOrEqual(4);
    expect(sends.length).toBeGreaterThan(1);
    expect(sends.length).toBeLessThanOrEqual(4);
    for (let index = 1; index < sends.length; index += 1) expect(sends[index] - sends[index - 1]).toBeGreaterThanOrEqual(900);

    // Une fenêtre ouverte sur un vote ne se rouvre pas sur le suivant.
    await button(bar(owner), 'Terminer').click();
    const closing = owner.getByRole('dialog', { name: 'Terminer le vote ?', exact: true });
    await expect(button(closing, 'Annuler')).toBeFocused();
    const act = data => owner.request.post(`${path}/voting`, { headers: account, data });
    expect((await act({ action: 'close', id: active.id })).status()).toBe(200);
    await expect(closing).toHaveCount(0);
    for (const view of [owner, member]) await button(view.getByRole('dialog', { name: 'Résultats des votes', exact: true }), 'Fermer').click();
    // Le bouton « Terminer » n’existe plus : le clavier reprend sur la bande.
    await expect(owner.getByRole('region', { name: 'Résultat du vote', exact: true })).toBeFocused();
    await expect(member.getByRole('region', { name: 'Résultat du vote', exact: true })).toContainText('n’ont pas pu être confirmés');
    expect((await act({ action: 'start', id: randomUUID(), name: 'Second tour', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null })).status()).toBe(200);
    await expect(bar(owner)).toContainText('Second tour');
    await expect(closing).toHaveCount(0);
  } finally { for (const step of cleanup.reverse()) await step(); }
});

test('a traced part limits the vote, a click on its own mark gives a vote back, and past sessions stay one click away', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(90_000);
  const cleanup = [];
  try {
    const { owner, member, visitor, objects, press, openSetup, launch, path, account } = await openVote(browser, '1440', cleanup);
    const [home, offline, pdf] = objects;
    await press(owner, home);
    const setup = await openSetup();
    await setup.getByLabel('Nom du vote').fill('Colonne de gauche');
    await setup.getByLabel('Une partie du tableau').click();
    const picker = owner.getByRole('region', { name: 'Partie du tableau où voter', exact: true });
    const box = await owner.getByTestId('board-canvas').boundingBox();
    const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
    await owner.mouse.move(...at(-170, -170));
    await owner.mouse.down();
    await owner.mouse.move(...at(0, 170), { steps: 4 });
    await owner.mouse.up();
    // Pendant le tracé, les touches du tableau attendent : rien ne s’efface.
    await owner.keyboard.press('Delete');
    await button(picker, 'Garder ce cadre').click();
    // Le réglage revient avec son nom et les objets de la partie tracée.
    await expect(setup.getByLabel('Nom du vote')).toHaveValue('Colonne de gauche');
    await expect(setup.getByLabel('Une partie du tableau (2)')).toBeChecked();
    await launch(setup);
    await expect(bar(owner)).toContainText('3 personnes votent encore');

    for (const view of [member, visitor]) await button(invitation(view), 'Commencer à voter').click();
    const opacity = (view, object) => view.getByTestId('board-canvas').evaluate((canvas, { x, y }) => {
      const ratio = canvas.width / canvas.clientWidth;
      return [...canvas.getContext('2d').getImageData((canvas.clientWidth / 2 + x) * ratio, (canvas.clientHeight / 2 + y) * ratio, 1, 1).data].at(-1);
    }, { x: object.x + 12, y: object.y + object.h - 24 });
    // Le reste du tableau s’estompe ; la partie soumise au vote reste nette.
    await expect.poll(() => opacity(member, offline)).toBeLessThan(120);
    expect(await opacity(member, pdf)).toBe(255);
    for (let count = 1; count <= 3; count += 1) {
      await press(member, home);
      await expect(mark(member, home)).toHaveText(String(count));
    }
    await expect(bar(owner)).toContainText('2 personnes votent encore');
    const place = await mark(member, home).boundingBox();
    await member.mouse.click(place.x + place.width / 2, place.y + place.height / 2);
    await expect(mark(member, home)).toHaveText('2');
    await expect(bar(owner)).toContainText('3 personnes votent encore');
    await button(bar(owner), 'Terminer').click();
    await button(owner.getByRole('dialog', { name: 'Terminer le vote ?', exact: true }), 'Terminer').click();
    // Le vote suivant part par l’API : le serveur doit d’abord avoir clos celui-ci.
    await expect(bar(owner)).toHaveCount(0);

    const change = async data => {
      const response = await owner.request.post(`${path}/voting`, { headers: account, data });
      expect(response.status(), await response.text()).toBe(200);
      return response.json();
    };
    const id = randomUUID();
    await change({ action: 'start', id, name: 'Deuxième tour', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null });
    await change({ action: 'vote', id, expectedVersion: 0, votes: [offline.id] });
    // Sa page sait qu’elle a voté : elle ouvrira ces résultats, avant que l’essai ne les ferme.
    await expect(button(bar(owner), 'Reprendre')).toBeVisible();
    await change({ action: 'close', id });
    await expect(mark(owner, offline)).toHaveText('1');

    const results = owner.getByRole('dialog', { name: 'Résultats des votes', exact: true });
    await button(results, 'Fermer').click();
    await button(owner, 'Animer').click();
    await owner.getByRole('menuitem', { name: 'Vote', exact: true }).press('ArrowRight');
    await owner.getByRole('menuitem', { name: 'Résultats des votes', exact: true }).click();
    await button(results, 'Afficher sur le tableau').click();
    const shown = owner.getByRole('region', { name: 'Résultat du vote', exact: true });
    await expect(shown).toContainText('Deuxième tour');
    await expect(mark(owner, offline)).toHaveText('1');
    await expect(button(shown, 'Deuxième tour')).toHaveAttribute('aria-pressed', 'true');
    await button(shown, 'Colonne de gauche').click();
    await expect(button(shown, 'Colonne de gauche')).toHaveAttribute('aria-pressed', 'true');
    await expect(mark(owner, home)).toHaveText('2');
    await expect(mark(owner, offline)).toHaveCount(0);

    await button(shown, 'Résultats').click();
    for (const name of ['Colonne de gauche', 'Deuxième tour']) await results.getByLabel(`Cocher « ${name} »`).check();
    await button(results, 'Supprimer 2 votes').click();
    await button(results.getByRole('group', { name: 'Supprimer 2 votes ?', exact: true }), 'Supprimer définitivement').click();
    await expect(results).toContainText('Aucun vote terminé');
  } finally { for (const step of cleanup.reverse()) await step(); }
});

test('a vote starts, ends and shows its results on the other pages without waiting for the next reading', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(60_000);
  const cleanup = [];
  try {
    const { owner, member, visitor, path, account } = await openVote(browser, '1440', cleanup);
    // L’heure où le vote paraît puis disparaît se prend dans la page : l’essai lui-même ne la retarde pas.
    for (const view of [member, visitor]) await view.evaluate(() => {
      window.voteSeen = [];
      // Sans la relecture périodique, toutes les deux ou trois secondes, seul le signal du serveur peut montrer le vote.
      const wait = window.setTimeout.bind(window);
      window.setTimeout = (run, delay, ...input) => delay === 2000 || delay === 3000 ? 0 : wait(run, delay, ...input);
      let shown = false;
      new MutationObserver(() => {
        const now = Boolean(document.querySelector('[aria-label="Vote en cours"]'));
        if (now !== shown) window.voteSeen.push(Date.now());
        shown = now;
      }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-label'] });
    });
    const sentAt = [];
    const change = async data => {
      sentAt.push(Date.now());
      expect((await owner.request.post(`${path}/voting`, { headers: account, data })).status()).toBe(200);
      for (const view of [member, visitor]) await expect.poll(() => view.evaluate(() => window.voteSeen.length)).toBe(sentAt.length);
    };
    let id;
    for (let round = 0; round < 3; round++) {
      id = randomUUID();
      await change({ action: 'start', id, name: `Tour ${round + 1}`, votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null });
      await change({ action: 'close', id });
    }
    for (const view of [member, visitor]) {
      const delays = (await view.evaluate(() => window.voteSeen)).map((seen, index) => seen - sentAt[index]);
      test.info().annotations.push({ type: 'délais', description: delays.join(' ') });
      console.log('délais du vote (ms) :', delays.join(' '));
      await expect(view.getByText('Vote terminé', { exact: false }).first()).toBeVisible();
    }
    // Un membre regarde les totaux, un visiteur aussi : effacé, le vote quitte les deux écrans.
    await expect(member.getByRole('dialog', { name: 'Résultats des votes', exact: true })).toBeVisible();
    expect((await owner.request.post(`${path}/voting`, { headers: account, data: { action: 'delete', id } })).status()).toBe(200);
    await expect(visitor.getByText('Vote terminé', { exact: false })).toHaveCount(0);
    await expect(member.getByRole('region', { name: 'Vote terminé', exact: true })).toHaveCount(0);
  } finally { for (const close of cleanup.reverse()) await close(); }
});

test('un vote cliqué au moment où la session se termine dit qu’il n’a pas compté', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(60_000);
  const cleanup = [];
  try {
    const { owner, member, visitor, press, path, account, objects } = await openVote(browser, '1440', cleanup);
    const id = randomUUID();
    const change = async data => expect((await owner.request.post(`${path}/voting`, { headers: account, data })).status()).toBe(200);
    await change({ action: 'start', id, name: 'Dernière seconde', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null });
    const target = objects.find(({ type }) => type === 'sticky');
    const views = [member, visitor], held = [];
    for (const view of views) {
      await button(invitation(view), 'Commencer à voter').click();
      // Le bulletin part, mais n’atteint le serveur qu’après la fin.
      const gate = Promise.withResolvers();
      held.push(gate);
      await view.route(url => url.pathname.endsWith('/voting'), async route => {
        if (route.request().method() === 'POST') { gate.sent = true; await gate.promise; }
        await route.continue().catch(() => {});
      });
      await press(view, target);
      await expect.poll(() => gate.sent).toBe(true);
    }
    await change({ action: 'close', id });
    for (const gate of held) gate.resolve();
    for (const view of views) await expect(view.getByText('Vos derniers votes n’ont pas pu être confirmés.', { exact: false }).first()).toBeAttached();
  } finally { for (const close of cleanup.reverse()) await close(); }
});

test('un vote effacé quitte les écrans malgré une lecture refusée, une coupure ou la fenêtre des résultats ouverte', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(90_000);
  const cleanup = [];
  try {
    const { owner, member, visitor, path, account, objects } = await openVote(browser, '1440', cleanup);
    const [home] = objects;
    const change = async data => {
      const response = await owner.request.post(`${path}/voting`, { headers: account, data });
      expect(response.status(), await response.text()).toBe(200);
    };
    const finished = async name => {
      const id = randomUUID();
      for (const view of [member, visitor]) await expect(bar(view).or(invitation(view))).toHaveCount(0);
      await change({ action: 'start', id, name, votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null });
      await change({ action: 'vote', id, expectedVersion: 0, votes: [home.id] });
      // Chacun doit avoir vu le vote ouvert pour en recevoir les totaux.
      for (const view of [member, visitor]) await expect(bar(view).or(invitation(view)).first()).toBeVisible();
      await change({ action: 'close', id });
      await expect(mark(visitor, home)).toHaveText('1');
      // La page des résultats s’ouvre chez chacun ; l’essai la rouvre quand il en a besoin.
      for (const view of [member, visitor]) await closePage(view);
      return id;
    };
    const results = member.getByRole('dialog', { name: 'Résultats des votes', exact: true });
    const show = async () => {
      await member.getByRole('button', { name: /résultats/iu }).first().click();
      await expect(results).toBeVisible();
      await button(results, 'Afficher sur le tableau').click();
      await expect(mark(member, home)).toHaveText('1');
    };

    // Effacé : les pastilles partent chez le membre et chez le visiteur, même si leur première relecture est refusée.
    let id = await finished('Premier tour');
    await show();
    let refused = 0;
    for (const view of [member, visitor]) {
      let first = true;
      await view.route(url => url.pathname.endsWith('/voting/history'), route => {
        if (!first || route.request().method() !== 'GET') return route.continue();
        first = false;
        refused++;
        return route.fulfill({ status: 429, json: { code: 'rate_limited', message: 'Trop de demandes.' } });
      });
    }
    await change({ action: 'delete', id });
    for (const view of [member, visitor]) await expect(mark(view, home)).toHaveCount(0, { timeout: 15_000 });
    expect(refused).toBe(2);
    for (const view of [member, visitor]) await view.unrouteAll({ behavior: 'wait' });

    // Un accès refusé retire aussi les totaux, sans attendre la relecture suivante.
    id = await finished('Accès refusé');
    await show();
    for (const view of [member, visitor]) await view.route(url => /\/voting(\/|$)/u.test(url.pathname), route => route.request().method() === 'GET'
      ? route.fulfill({ status: 403, json: { code: 'forbidden', message: 'Accès refusé.' } }) : route.continue());
    await change({ action: 'delete', id });
    for (const view of [member, visitor]) await expect(mark(view, home)).toHaveCount(0, { timeout: 15_000 });
    for (const view of [member, visitor]) {
      await view.unrouteAll({ behavior: 'wait' });
      await view.reload();
      await expect(view.locator('#connection-status').or(view.getByTestId('board-canvas')).first()).toBeVisible();
    }

    // Un nouveau vote retire les totaux du précédent, chez le visiteur aussi.
    const second = await finished('Deuxième tour');
    id = randomUUID();
    await change({ action: 'start', id, name: 'Troisième tour', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null });
    await expect(mark(visitor, home)).toHaveCount(0, { timeout: 1500 });
    // Clos avant d’avoir été vu, un vote n’ouvre pas sa page de résultats : voir `finished`.
    for (const view of [member, visitor]) await expect(bar(view).or(invitation(view)).first()).toBeVisible();
    await change({ action: 'close', id });
    for (const view of [member, visitor]) await closePage(view);
    // Le dernier vote effacé, le précédent reprend sa place : plus aucun ne doit rester pour la suite.
    await expect(mark(visitor, home)).toHaveText('1');
    await change({ action: 'delete', id: second });

    // La fenêtre des résultats, ouverte pendant l’effacement, ne garde pas le vote.
    id = await finished('Quatrième tour');
    await member.getByRole('button', { name: /résultats/iu }).first().click();
    await expect(results).toContainText('Quatrième tour');
    await change({ action: 'delete', id });
    await expect(results).not.toContainText('Quatrième tour');
    await member.keyboard.press('Escape');

    // Coupés pendant l’effacement, ils l’apprennent à leur retour.
    id = await finished('Cinquième tour');
    await show();
    for (const view of [member, visitor]) await view.evaluate(() => { window.holdSockets = true; window.liveSockets.forEach(socket => socket.close()); });
    await change({ action: 'delete', id });
    for (const view of [member, visitor]) await view.evaluate(() => { window.holdSockets = false; });
    for (const view of [member, visitor]) await expect(mark(view, home)).toHaveCount(0, { timeout: 30_000 });
  } finally { for (const close of cleanup.reverse()) await close(); }
});

test('les voix restent sur les objets pour chacun, après un rechargement et pour qui arrive plus tard, jusqu’à ce qu’on les masque chez soi', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(120_000);
  const cleanup = [];
  try {
    const { owner, member, visitor, page, objects, path, account, token } = await openVote(browser, '1440', cleanup);
    const [home, offline, pdf] = objects;
    const change = async data => {
      const response = await owner.request.post(`${path}/voting`, { headers: account, data });
      expect(response.status(), await response.text()).toBe(200);
    };
    const later = view => button(invitation(view), 'Plus tard').click();
    const session = async (name, votes, views) => {
      const id = randomUUID();
      await change({ action: 'start', id, name, votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null });
      if (votes.length) await change({ action: 'vote', id, expectedVersion: 0, votes });
      for (const view of views) {
        // Un vote ouvert cache les totaux du précédent : ils pèseraient sur les choix.
        await expect(view.getByTestId('canvas-vote-mark')).toHaveCount(0);
        // Qui a déjà voté n’est plus invité.
        if (view === owner && votes.length) await expect(button(bar(owner), 'Reprendre')).toBeVisible();
        else if (votes.length) await later(view);
        else await expect(invitation(view)).toBeVisible();
      }
      await change({ action: 'close', id });
      return id;
    };
    const everyone = [owner, member, visitor];

    // Les autres n’ouvrent pas la page des résultats : les voix sont là quand même.
    const first = await session('Premier tour', [home.id, home.id, offline.id], everyone);
    for (const view of everyone) {
      await expect(mark(view, home)).toHaveText('2');
      await expect(mark(view, offline)).toHaveText('1');
    }
    // La page des résultats s’ouvre chez chacun, même sans avoir voté. La fermer laisse les voix.
    for (const view of everyone) {
      await closePage(view);
      await expect(view.getByRole('dialog')).toHaveCount(0);
      await expect(mark(view, home)).toHaveText('2');
    }
    await member.reload();
    await visitor.reload();
    const late = await page();
    await late.goto(`/visiteur#visiteur=${token}`);
    await button(late, 'Entrer en visiteur').click();
    for (const view of [member, visitor, late]) await expect(mark(view, home)).toHaveText('2');

    // Masquer ne vaut que pour soi, survit au rechargement et se défait dans le menu.
    for (const view of [member, visitor]) {
      await button(view, 'Masquer les votes').click();
      await expect(view.getByTestId('canvas-vote-mark')).toHaveCount(0);
      await view.reload();
      await button(view, 'Vote').click();
      await expect(view.getByRole('menuitemcheckbox', { name: 'Afficher les votes', exact: true })).toBeEnabled();
      await expect(view.getByRole('menuitemcheckbox', { name: 'Afficher les votes', exact: true })).toHaveAttribute('aria-checked', 'false');
      await view.keyboard.press('Escape');
      await expect(view.getByTestId('canvas-vote-mark')).toHaveCount(0);
    }
    for (const view of [owner, late]) await expect(mark(view, home)).toHaveText('2');
    await button(member, 'Vote').click();
    await member.getByRole('menuitemcheckbox', { name: 'Afficher les votes', exact: true }).click();
    await expect(mark(member, home)).toHaveText('2');

    // Un nouveau vote se montre à tous, même à qui avait masqué le précédent.
    const second = await session('Second tour', [pdf.id], everyone);
    for (const view of [...everyone, late]) await closePage(view);
    for (const view of [...everyone, late]) {
      await expect(mark(view, pdf)).toHaveText('1');
      await expect(mark(view, home)).toHaveCount(0);
    }
    // Un vote sans aucune voix n’efface pas ce qu’on lisait.
    await session('Lancé par erreur', [], [...everyone, late]);
    for (const view of [...everyone, late]) await closePage(view);
    await expect(owner.getByRole('region', { name: 'Vote en cours', exact: true })).toHaveCount(0);
    for (const view of [...everyone, late]) await expect(mark(view, pdf)).toHaveText('1');

    // Supprimé depuis le menu, le dernier rend la place au précédent, puis plus rien ne reste.
    await button(owner, 'Animer').click();
    await owner.getByRole('menuitem', { name: 'Vote', exact: true }).press('ArrowRight');
    await owner.getByRole('menuitem', { name: 'Supprimer des votes', exact: true }).click();
    const results = owner.getByRole('dialog', { name: 'Résultats des votes', exact: true });
    for (const name of ['Lancé par erreur', 'Second tour']) await results.getByLabel(`Cocher « ${name} »`).check();
    await button(results, 'Supprimer 2 votes').click();
    await button(results.getByRole('group', { name: 'Supprimer 2 votes ?', exact: true }), 'Supprimer définitivement').click();
    await expect(results.getByRole('button', { name: /^Second tour/u })).toHaveCount(0);
    await button(results, 'Fermer').click();
    for (const view of [owner, member, late]) await expect(mark(view, home)).toHaveText('2');
    await change({ action: 'delete', id: first });
    for (const view of [owner, member, late]) await expect(view.getByTestId('canvas-vote-mark')).toHaveCount(0);
    expect(second).not.toBe(first);
  } finally { for (const step of cleanup.reverse()) await step(); }
});

test('les voix suivent un objet déplacé, restent lisibles de loin et pendant une présentation', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(90_000);
  const cleanup = [];
  try {
    const { owner, objects, press, openSetup, launch, member, visitor } = await openVote(browser, '1440', cleanup);
    const [home] = objects;
    for (const view of [member, visitor]) await view.close();
    await launch(await openSetup(), 1);
    await expect(bar(owner)).toContainText('1 personne vote encore');
    // Personne n’a encore voté : la question prévient déjà.
    await button(bar(owner), 'Terminer').click();
    await expect(owner.getByRole('dialog', { name: 'Terminer le vote ?', exact: true })).toContainText(warning);
    await owner.keyboard.press('Escape');
    // Sous la souris, l’objet que le clic désignerait se cerne ; la touche Maj retire.
    await press(owner, home);
    await expect(mark(owner, home)).toHaveText('1');
    await press(owner, home, { remove: true });
    await expect(mark(owner, home)).toHaveCount(0);
    await press(owner, home);
    await expect(bar(owner)).toContainText('Tous vos votes sont placés');
    // Seule à voter, elle a fini : la question se pose quand même, car le total serait son choix.
    await button(bar(owner), 'Terminer').click();
    const closing = owner.getByRole('dialog', { name: 'Terminer le vote ?', exact: true });
    await expect(closing).toContainText(warning);
    await expect(closing).not.toContainText('des votes à placer');
    // Les totaux remplacent ses propres voix par une pastille neuve : elle doit être en place dès qu’elle existe.
    await owner.evaluate(id => {
      const states = globalThis.markStates = [];
      new MutationObserver(records => {
        if (!records.some(({ addedNodes }) => [...addedNodes].some(node => node instanceof Element && node.matches('.canvas-vote-marks, .canvas-vote-mark')))) return;
        const found = document.querySelector(`[data-testid="canvas-vote-mark"][data-object-id="${id}"]`);
        if (found) states.push({ hidden: found.hidden, placed: found.style.transform !== '' });
      }).observe(document.body, { childList: true, subtree: true });
    }, home.id);
    await button(closing, 'Terminer').click();
    await button(owner.getByRole('dialog', { name: 'Résultats des votes', exact: true }), 'Fermer').click();
    await expect.poll(() => owner.evaluate(() => globalThis.markStates)).toEqual([{ hidden: false, placed: true }]);

    const badge = mark(owner, home);
    // Les totaux se lisent après la fin du vote : la pastille peut arriver une fois la page fermée.
    await expect(badge).toBeVisible();
    const before = await badge.boundingBox();
    const from = { x: before.x + before.width / 2 - 60, y: before.y + before.height / 2 + 30 };
    await owner.mouse.move(from.x, from.y);
    await owner.mouse.down();
    await owner.mouse.move(from.x - 120, from.y + 90, { steps: 6 });
    // Avant de lâcher, la pastille est déjà avec l’objet.
    await expect.poll(async () => Math.round((await badge.boundingBox()).x - before.x)).toBeLessThan(-100);
    await owner.mouse.up();
    for (let step = 0; step < 9; step++) await button(owner, 'Réduire le zoom').click();
    await expect(badge).toHaveText('1');
    await expect.poll(async () => (await badge.boundingBox()).height).toBeGreaterThanOrEqual(24);
    await presentInWindow(owner);
    await expect(owner.getByRole('main', { name: /^Présentation de/u })).toBeVisible();
    await expect(badge).toHaveText('1');
    await expect(owner.locator('.voting-bar')).toHaveCount(0);
  } finally { for (const step of cleanup.reverse()) await step(); }
});

test('terminer coupe seulement quand personne d’autre n’a de vote à placer, et la page s’ouvre aussi chez qui était revenu au tableau', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(90_000);
  const cleanup = [];
  try {
    const { owner, member, visitor, objects, press, openSetup, launch } = await openVote(browser, '1440', cleanup);
    const [home, offline] = objects;
    const closing = owner.getByRole('dialog', { name: 'Terminer le vote ?', exact: true });
    await visitor.close();
    await launch(await openSetup(), 1);
    await button(invitation(member), 'Commencer à voter').click();
    await press(member, home);
    await expect(bar(owner)).toContainText('1 votant');
    await press(owner, home);
    await expect(bar(owner)).toContainText('tout le monde a fini');
    // Le membre reprend sa voix : l’animation, qui vient de voter, ne doit pas le couper.
    await press(member, home, { remove: true });
    await expect(bar(owner)).toContainText('1 personne vote encore');
    await button(bar(owner), 'Terminer').click();
    await expect(closing).toContainText('1 autre personne a encore des votes à placer.');
    await button(closing, 'Annuler').click();
    // L’objet choisi par l’animation est supprimé : elle a déjà fini pour le serveur, le membre n’est toujours pas coupé.
    await button(bar(owner), 'Revenir au tableau').click();
    await press(owner, home);
    await owner.keyboard.press('Delete');
    await expect(mark(owner, home)).toHaveCount(0);
    await owner.waitForTimeout(3_200);
    await button(bar(owner), 'Terminer').click();
    await expect(closing).toContainText('1 autre personne a encore des votes à placer.');
    await button(closing, 'Annuler').click();
    // Sans réponse sur ce nombre, la question se pose aussi.
    await press(member, offline);
    await button(bar(member), 'Revenir au tableau').click();
    await button(bar(owner), 'Participer').click();
    await expect(bar(owner)).toContainText('tout le monde a fini');
    const silent = route => route.request().method() === 'GET' ? route.abort() : route.continue();
    await owner.route('**/voting', silent);
    await button(bar(owner), 'Terminer').click();
    await expect(closing).toContainText('Il ne sera plus possible de voter ensuite.');
    await button(closing, 'Annuler').click();
    await owner.unroute('**/voting', silent);
    // Le membre écrit dans un champ : il garde sa saisie, et un bouton lui propose la page.
    await member.keyboard.press('Control+f');
    const field = member.getByRole('dialog').or(member.getByRole('search')).getByRole('searchbox').or(member.locator('input:focus')).first();
    await field.fill('Mode');
    // Tout le monde a fini, mais à deux votants chacun déduit le choix de l’autre : la question prévient avant de terminer.
    await button(bar(owner), 'Terminer').click();
    await expect(closing).toContainText(warning);
    await expect(closing).not.toContainText('des votes à placer');
    await button(closing, 'Terminer').click();
    await expect(mark(member, offline)).toHaveText('1');
    await member.waitForTimeout(600);
    await expect(member.getByRole('dialog', { name: 'Résultats des votes', exact: true })).toHaveCount(0);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Mode');
    await button(member.getByRole('region', { name: 'Résultat du vote', exact: true }), 'Voir les résultats').click();
    for (const view of [owner, member]) {
      await button(view.getByRole('dialog', { name: 'Résultats des votes', exact: true }), 'Fermer').click();
      await expect(mark(view, offline)).toHaveText('1');
    }
  } finally { for (const close of cleanup.reverse()) await close(); }
});

test('un visiteur arrivé pendant un vote ne voit à aucun moment les voix du précédent', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(90_000);
  const cleanup = [];
  try {
    const { owner, objects, page, path, account, token } = await openVote(browser, '1440', cleanup);
    const [home, offline] = objects;
    const change = async data => expect((await owner.request.post(`${path}/voting`, { headers: account, data })).status()).toBe(200);
    const rounds = [randomUUID(), randomUUID()];
    const open = id => change({ action: 'start', id, name: 'Tour', votes: 2, closers: 'owner', kinds: ['sticky'], objectIds: null });
    await open(rounds[0]);
    await change({ action: 'vote', id: rounds[0], expectedVersion: 0, votes: [home.id, home.id] });
    await change({ action: 'close', id: rounds[0] });
    await open(rounds[1]);
    await change({ action: 'vote', id: rounds[1], expectedVersion: 0, votes: [offline.id] });
    const late = await page();
    await late.addInitScript(() => {
      window.seenVotes = [];
      const look = () => {
        for (const { dataset, textContent } of document.querySelectorAll('[data-testid="canvas-vote-mark"]')) window.seenVotes.push(`${dataset.objectId} ${textContent}`);
        requestAnimationFrame(look);
      };
      look();
    });
    await late.goto(`/visiteur#visiteur=${token}`);
    await button(late, 'Entrer en visiteur').click();
    await button(invitation(late), 'Plus tard').click();
    await change({ action: 'close', id: rounds[1] });
    await expect(mark(late, offline)).toHaveText('1');
    const seen = () => late.evaluate(() => [...new Set(window.seenVotes)]);
    await expect.poll(async () => (await seen()).length).toBeGreaterThan(0);
    expect(await seen()).toEqual([`${offline.id} 1`]);
  } finally { for (const close of cleanup.reverse()) await close(); }
});

test('la page des résultats rend la vue et la sélection d’avant, et ne coupe pas un objet tenu', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(90_000);
  const cleanup = [];
  try {
    const { owner, visitor, objects, press, path, account } = await openVote(browser, '1440', cleanup);
    const [home, offline] = objects;
    const change = async data => expect((await owner.request.post(`${path}/voting`, { headers: account, data })).status()).toBe(200);
    const round = async () => {
      const id = randomUUID();
      await change({ action: 'start', id, name: 'Tour', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null });
      for (const view of [owner, visitor]) await button(invitation(view), 'Plus tard').click();
      return id;
    };
    const page = view => view.getByRole('dialog', { name: 'Résultats des votes', exact: true });
    let id = await round();
    const places = [];
    for (const view of [owner, visitor]) {
      await press(view, offline);
      await expect(view.locator('.object-bar').first()).toBeVisible();
      await view.mouse.move(300, 700);
      await view.mouse.wheel(60, 40);
      await view.waitForTimeout(300);
      places.push(await view.locator('.object-bar').first().boundingBox());
    }
    await change({ action: 'close', id });
    for (const [index, view] of [owner, visitor].entries()) {
      await expect(page(view)).toBeVisible();
      if (index) await button(page(view), 'Fermer').click();
      else await view.keyboard.press('Escape');
      await expect(page(view)).toHaveCount(0);
      // La barre suit l’objet choisi : au même endroit, ni la vue ni la sélection n’ont bougé.
      await expect(view.locator('.object-bar').first()).toBeVisible();
      const place = await view.locator('.object-bar').first().boundingBox();
      expect([Math.round(place.x), Math.round(place.y)]).toEqual([Math.round(places[index].x), Math.round(places[index].y)]);
    }

    // Un objet tenu se pose d’abord, puis la page s’ouvre.
    id = await round();
    const saved = async () => (await (await owner.request.get(path, { headers: account })).json()).objects.find(object => object.id === home.id);
    const canvas = await owner.getByTestId('board-canvas').boundingBox();
    const [x, y] = [canvas.x + canvas.width / 2 + home.x + 40, canvas.y + canvas.height / 2 + home.y + 40];
    await owner.mouse.move(x, y);
    await owner.mouse.down();
    await owner.mouse.move(x - 80, y - 20, { steps: 4 });
    await change({ action: 'close', id });
    await expect(owner.getByRole('region', { name: 'Vote en cours', exact: true })).toHaveCount(0);
    await owner.waitForTimeout(500);
    await expect(page(owner)).toHaveCount(0);
    await owner.mouse.move(x - 120, y - 20, { steps: 3 });
    await owner.mouse.up();
    await expect(page(owner)).toBeVisible();
    await expect.poll(async () => (await saved()).x).toBeLessThan(home.x - 50);
  } finally { for (const close of cleanup.reverse()) await close(); }
});

test('l’invitation et la page des résultats n’avalent pas un geste en cours, et n’attendent personne d’autre', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(90_000);
  const cleanup = [];
  try {
    const { owner, member, visitor, path, account } = await openVote(browser, '1440', cleanup);
    const change = async data => expect((await owner.request.post(`${path}/voting`, { headers: account, data })).status()).toBe(200);
    const results = view => view.getByRole('dialog', { name: 'Résultats des votes', exact: true });
    const id = randomUUID();
    const menu = member.getByRole('menu').first();
    const busy = async (window, act) => {
      await member.mouse.click(300, 700, { button: 'right' });
      await expect(menu).toBeVisible();
      await act();
      await expect(window(visitor)).toBeVisible();
      await expect(bar(member).or(member.getByRole('region', { name: 'Vote terminé', exact: true })).first()).toBeVisible();
      await member.waitForTimeout(900);
      await expect(window(member)).toHaveCount(0);
      await expect(menu).toBeVisible();
      await member.keyboard.press('Escape');
      await expect(window(member)).toBeVisible();
    };
    await busy(invitation, () => change({ action: 'start', id, name: 'Tour', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null }));
    for (const view of [member, visitor]) await button(invitation(view), 'Plus tard').click();
    await visitor.waitForTimeout(800);
    await busy(results, () => change({ action: 'close', id }));
  } finally { for (const close of cleanup.reverse()) await close(); }
});

// Vu à la main : une note qu’on vient d’écrire reste sélectionnée, et l’invitation ne s’ouvrait jamais.
test('the invitation opens for someone whose note is still selected, but waits for the end of a text', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(90_000);
  const cleanup = [];
  try {
    const { owner, member, visitor, objects, press, openSetup } = await openVote(browser, '1440', cleanup, [], 'editor');
    for (const view of [member, visitor]) {
      await press(view, objects[0]);
      await expect(view.getByTestId('canvas-typing-field')).toBeFocused();
    }
    // La personne membre écrit encore : rien ne lui coupe la parole.
    await member.keyboard.type('!');
    await expect(member.getByTestId('canvas-text-editor')).toBeFocused();
    await button(await openSetup(), 'Lancer le vote').click();
    await expect(invitation(visitor)).toBeVisible();
    await expect(bar(member)).toBeVisible();
    await expect(invitation(member)).toHaveCount(0);
    await member.keyboard.press('Escape');
    await expect(invitation(member)).toBeVisible();
    await button(invitation(visitor), 'Commencer à voter').click();
    await press(visitor, objects[1]);
    await expect(mark(visitor, objects[1])).toBeVisible();
    await expect(bar(owner)).toBeVisible();
  } finally { for (const clean of cleanup.reverse()) await clean(); }
});

// Vu à la main à 125 % : le bouton qui lance était sous le bas de la fenêtre, sans rien pour le dire.
test('on a low window, the button that launches a vote stays in sight and hides no setting', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  const cleanup = [];
  try {
    const { owner, openSetup } = await openVote(browser, '1440', cleanup);
    await owner.setViewportSize({ width: 1093, height: 530 });
    const setup = await openSetup();
    const launch = button(setup, 'Lancer le vote');
    await expect(launch).toBeInViewport({ ratio: 1 });
    // Le dernier choix, atteint au clavier, n’est pas caché sous le bouton.
    const last = setup.getByRole('radio', { name: 'Toute personne qui modifie le tableau' });
    await last.focus();
    await last.press('Space');
    const [choice, action] = await Promise.all([last, launch].map(control => control.boundingBox()));
    expect(choice.y + choice.height <= action.y || choice.y >= action.y + action.height).toBe(true);
    await launch.click();
    await expect(bar(owner)).toBeVisible();
  } finally { for (const clean of cleanup.reverse()) await clean(); }
});
