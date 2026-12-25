import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { temporaryDatabase } from '../product/support.mjs';
import { openFacilitation, registerByApi } from './support.mjs';
import { makeVisitorApp } from './visitor-app.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const bar = page => page.getByRole('region', { name: 'Vote en cours', exact: true });
const invitation = page => page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Commencer à voter', exact: true }) });
const mark = (page, object) => page.locator(`[data-testid="canvas-vote-mark"][data-object-id="${object.id}"]`);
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
  const account = { 'X-MonApp-Account': user.id, Origin: origin };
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
  return { owner, member, visitor, sent, objects, press, openSetup, path, account, databasePath: database.path };
}

for (const size of Object.keys(sizes)) {
  test(`a member and a visitor vote on the objects at ${size} px and everyone reads anonymous totals`, async ({ browser }) => {
    test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
    test.setTimeout(90_000);
    const cleanup = [];
    try {
      const { owner, member, visitor, sent, objects, press, openSetup } = await openVote(browser, size, cleanup);
      const [home, offline, pdf] = objects;
      const setup = await openSetup();
      await setup.getByLabel('Nom du vote').fill('Que livrer d’abord ?');
      await button(setup, 'Un vote de moins').click();
      await expect(setup).toContainText(warning);
      await button(setup, 'Lancer le vote').click();
      await expect(bar(owner)).toContainText('2 votes restants');
      // Un premier bulletin peut arriver pendant que cette fenêtre est ouverte : l’avertissement y est déjà.
      const closing = owner.getByRole('dialog', { name: 'Terminer le vote ?', exact: true });
      await button(bar(owner), 'Terminer').click();
      await expect(closing).toContainText('Personne n’a encore voté.');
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

      await button(bar(owner), 'Terminer').click();
      await expect(closing).toContainText('2 votants jusqu’ici');
      await expect(closing).toContainText(warning);
      await button(closing, 'Annuler').click();
      // La consigne s’efface chez qui a voté ; l’avertissement reste aux moments où l’on décide.
      await expect(bar(owner)).toContainText('un objet pour voter');
      for (const view of [member, visitor]) await expect(bar(view)).not.toContainText('un objet pour voter');
      for (const view of [owner, member, visitor]) await expect(bar(view)).not.toContainText(warning);
      await press(owner, home);
      for (const view of [owner, member, visitor]) {
        await expect(bar(view)).toContainText('3 votants');
        await expect(bar(view)).not.toContainText('un objet pour voter');
        // Une seule rangée : les commandes sont en face du texte.
        if (size === '1440') expect((await bar(view).boundingBox()).height).toBeLessThan(64);
      }
      await button(bar(owner), 'Terminer').click();
      await expect(closing).toContainText('3 votants jusqu’ici');
      await expect(closing).not.toContainText(warning);
      await button(closing, 'Terminer').click();
      const results = owner.getByRole('dialog', { name: 'Résultats des votes', exact: true });
      const rows = results.getByRole('row');
      await expect(rows).toHaveCount(4);
      await expect(rows.nth(1)).toContainText(home.text);
      await expect(rows.nth(1).getByRole('cell').nth(2)).toHaveText('3');
      await expect(rows.nth(1).getByRole('cell').nth(3)).toHaveText('3');
      for (const secret of ['Mina', 'Nour', warning]) await expect(results).not.toContainText(secret);
      const downloading = owner.waitForEvent('download');
      await button(results, 'Exporter en CSV').click();
      const csv = await readFile(await (await downloading).path(), 'utf8');
      expect(csv.split('\r\n').slice(0, 2)).toEqual(['\uFEFF"Rang","Votes","Votants","Texte","Type"', `"1","3","3","${home.text}","Post-it"`]);
      expect(csv).not.toMatch(/Mina|Nour|visiteur|@/u);
      await button(results, 'Afficher sur le tableau').click();
      await expect(mark(owner, home)).toHaveText('3');
      await button(owner, 'Masquer les votes').click();
      await expect(mark(owner, home)).toHaveCount(0);

      await expect(mark(visitor, home)).toHaveText('3');
      const outcome = visitor.getByRole('region', { name: 'Résultat du vote', exact: true });
      await expect(outcome).toContainText('Vote terminé · 3 votants');

      // Le mode privé prend la place de la barre du vote terminé, puis la rend.
      await openFacilitation(owner, 'Mode privé');
      await button(owner, 'Lancer le mode privé').click();
      for (const view of [member, visitor]) await expect(view.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
      await expect(button(member, 'Voir les résultats')).toHaveCount(0);
      await expect(outcome).toHaveCount(0);
      await button(owner, 'Tout révéler').click();
      await button(owner.getByRole('dialog', { name: 'Tout révéler ?' }), 'Révéler').click();
      await expect(outcome).toBeVisible();
      await button(member, 'Voir les résultats').click();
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
    const { owner, member, visitor, objects, press, openSetup, path, account, databasePath } = await openVote(browser, '1440', cleanup);
    const [home, offline, pdf] = objects;
    await press(owner, home);
    await owner.keyboard.down('Shift');
    await owner.mouse.click(...Object.values(await owner.getByTestId('board-canvas').boundingBox().then(box => ({
      x: box.x + box.width / 2 + offline.x + offline.w / 2, y: box.y + box.height / 2 + offline.y + offline.h / 2 }))));
    await owner.keyboard.up('Shift');
    const setup = await openSetup();
    await expect(setup.getByLabel('La sélection (2)')).toBeChecked();
    await button(setup, 'Lancer le vote').click();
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

    await expect(bar(owner)).toContainText('1 votant');
    await button(bar(owner), 'Terminer').click();
    const closing = owner.getByRole('dialog', { name: 'Terminer le vote ?', exact: true });
    await expect(closing).toContainText('1 votant jusqu’ici');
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
    await button(results, 'Supprimer ce vote').click();
    await expect(results).toContainText('Aucun vote terminé');
    expect((await (await owner.request.get(`${path}/voting/history`, { headers: account })).json()).sessions).toEqual([]);
  } finally { for (const step of cleanup.reverse()) await step(); }
});

test('the launcher votes as soon as the bar shows, even when a reading answers before the launch', async ({ browser }) => {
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
    await button(setup, 'Lancer le vote').click();
    await expect(bar(owner)).toContainText('3 votes restants');
    for (const object of [home, offline, pdf]) await press(owner, object);
    for (const object of [home, offline, pdf]) await expect(mark(owner, object)).toHaveText('1');
    await expect(bar(owner)).toContainText('Tous vos votes sont placés · 1 votant');

    // La réponse tardive ferme le réglage sans effacer ces votes, et le bulletin reste modifiable.
    voted.resolve();
    await expect(setup).toHaveCount(0);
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
    await button(owner, 'Voir les résultats').click();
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
    const { owner, member, press, openSetup, path, account } = await openVote(browser, '1440', cleanup, [area, label]);
    const setup = await openSetup();
    for (const kind of ['Post-it', 'Texte']) await setup.getByRole('checkbox', { name: new RegExp(`^${kind}`, 'u') }).uncheck();
    await setup.getByRole('checkbox', { name: /^Zone/u }).check();
    await button(setup, 'Lancer le vote').click();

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
    await expect(owner.getByRole('region', { name: 'Vote terminé', exact: true })).toBeFocused();
    await expect(member.getByRole('region', { name: 'Vote terminé', exact: true })).toContainText('n’ont pas pu être confirmés');
    expect((await act({ action: 'start', id: randomUUID(), name: 'Second tour', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null })).status()).toBe(200);
    await expect(bar(owner)).toContainText('Second tour');
    await expect(closing).toHaveCount(0);
  } finally { for (const step of cleanup.reverse()) await step(); }
});

test('a traced part limits the vote, a click on its own mark gives a vote back, and past sessions follow each other', async ({ browser }) => {
  test.skip(!certificates, 'Exécuté par le parcours TLS isolé.');
  test.setTimeout(90_000);
  const cleanup = [];
  try {
    const { owner, member, visitor, objects, press, openSetup, path, account } = await openVote(browser, '1440', cleanup);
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
    await button(setup, 'Lancer le vote').click();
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

    const change = async data => {
      const response = await owner.request.post(`${path}/voting`, { headers: account, data });
      expect(response.status(), await response.text()).toBe(200);
      return response.json();
    };
    const id = randomUUID();
    await change({ action: 'start', id, name: 'Deuxième tour', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null });
    await change({ action: 'vote', id, expectedVersion: 0, votes: [offline.id] });
    await change({ action: 'close', id });

    const results = owner.getByRole('dialog', { name: 'Résultats des votes', exact: true });
    await button(results, 'Fermer').click();
    await button(owner, 'Animer').click();
    await owner.getByRole('menuitem', { name: 'Vote', exact: true }).press('ArrowRight');
    await owner.getByRole('menuitem', { name: 'Résultats des votes', exact: true }).click();
    await button(results, 'Afficher sur le tableau').click();
    const shown = owner.getByRole('region', { name: 'Résultat du vote', exact: true });
    await expect(shown).toContainText('Deuxième tour');
    await expect(mark(owner, offline)).toHaveText('1');
    await button(shown, 'Vote précédent').click();
    await expect(shown).toContainText('Colonne de gauche');
    await expect(mark(owner, home)).toHaveText('2');
    await expect(button(shown, 'Vote précédent')).toBeDisabled();

    await button(shown, 'Résultats').click();
    for (const name of ['Colonne de gauche', 'Deuxième tour']) await results.getByLabel(`Cocher « ${name} »`).check();
    await button(results, 'Supprimer 2 votes').click();
    await button(results.getByRole('group', { name: 'Supprimer 2 votes ?', exact: true }), 'Supprimer 2 votes').click();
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
    await member.getByRole('button', { name: /résultats/iu }).first().click();
    expect((await owner.request.post(`${path}/voting`, { headers: account, data: { action: 'delete', id } })).status()).toBe(200);
    await expect(visitor.getByText('Vote terminé', { exact: false })).toHaveCount(0);
    await expect(member.getByRole('region', { name: 'Vote terminé', exact: true })).toHaveCount(0);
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
      await view.route(url => url.pathname.endsWith('/voting'), route => {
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
    await finished('Deuxième tour');
    id = randomUUID();
    await change({ action: 'start', id, name: 'Troisième tour', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null });
    await expect(mark(visitor, home)).toHaveCount(0, { timeout: 1500 });
    await change({ action: 'close', id });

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
