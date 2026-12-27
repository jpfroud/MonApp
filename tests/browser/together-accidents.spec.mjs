import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, presentTogether, registerByApi, sharingView } from './support.mjs';
import { canvasStage, enterVisit, newId, visitorBoard, visitorCertificates } from './visitor-board.mjs';

// Défauts trouvés en jouant la recette à trois : ce que chacun voit au même moment, et ce qui reste après un accident.
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const live = page => page.locator('#connection-status').filter({ hasText: 'En direct' });

async function pair(browser, baseURL, run) {
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [owner, guest] = await Promise.all(contexts.map(context => context.newPage()));
    await registerByApi(owner, 'Camille Martin');
    await run(owner, guest, await registerByApi(guest, 'Lou Bernard'));
  } finally { await Promise.all(contexts.map(context => context.close())); }
}

test('an invitation that has just been used leaves the open sharing window', async ({ browser, baseURL }) => {
  await pair(browser, baseURL, async (owner, guest) => {
    const board = await createBoardByApi(owner, 'Invitation employée');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const { token } = await (await owner.request.post(`/api/boards/${board}/invite`, { headers: { 'X-Canevif-Account': user.id }, data: { role: 'editor' } })).json();
    await owner.goto(`/?board=${board}`);
    await expect(live(owner)).toBeAttached();
    await button(owner, 'Partager').click();
    const dialog = owner.getByRole('dialog');
    await sharingView(dialog, 'people');
    await expect(dialog.getByRole('group', { name: 'Invitations en attente', exact: true })).toBeVisible();
    await guest.goto(`/#invite=${token}`);
    await expect(live(guest)).toBeAttached();
    await expect(dialog.getByText('Lou Bernard')).toBeVisible();
    await expect(dialog.getByRole('group', { name: 'Invitations en attente', exact: true })).toHaveCount(0);
  });
});

test('a finished vote no longer covers the shared presentation', async ({ browser, baseURL }) => {
  await pair(browser, baseURL, async (owner, guest, email) => {
    const objects = [{ id: randomUUID(), type: 'frame', x: 0, y: 0, w: 600, h: 400, text: 'Priorités' },
      { id: randomUUID(), type: 'sticky', x: 60, y: 120, w: 160, h: 160, color: '#fff1a5', text: 'Idée' }];
    const { board } = await (await owner.request.post('/api/boards/import', { data: { name: 'Après le vote', objects } })).json();
    await grantByApi(owner, board.id, email, 'editor');
    await Promise.all([owner, guest].map(page => page.goto(`/?board=${board.id}`)));
    await Promise.all([owner, guest].map(page => expect(live(page)).toBeAttached()));
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const act = data => owner.request.post(`/api/boards/${board.id}/voting`, { headers: { 'X-Canevif-Account': user.id }, data });
    const id = randomUUID();
    expect((await act({ action: 'start', id, name: 'Choix', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null })).status()).toBe(200);
    expect((await act({ action: 'vote', id, expectedVersion: 0, votes: [objects.find(({ type }) => type === 'sticky').id] })).status()).toBe(200);
    // L’animation a voté elle aussi : sa page des résultats s’ouvrira.
    await expect(owner.getByRole('region', { name: 'Vote en cours', exact: true }).getByRole('button', { name: 'Reprendre', exact: true })).toBeVisible();
    await button(guest, 'Commencer à voter').click();
    expect((await act({ action: 'close', id })).status()).toBe(200);
    for (const view of [owner, guest]) await button(view.getByRole('dialog', { name: 'Résultats des votes', exact: true }), 'Fermer').click();
    const ended = guest.getByRole('region', { name: 'Résultat du vote', exact: true });
    await expect(ended).toBeVisible();
    await presentTogether(owner);
    await expect(button(guest, 'Rejoindre la présentation')).toBeVisible();
    await button(guest, 'Rejoindre la présentation').click();
    await expect(button(guest, 'Quitter la présentation')).toBeVisible();
    await expect(ended).toHaveCount(0);
    await button(guest, 'Quitter la présentation').click();
    await expect(ended).toBeVisible();
  });
});

test('a session ended elsewhere says so before asking to sign in again', async ({ browser, baseURL }) => {
  await pair(browser, baseURL, async owner => {
    const board = await createBoardByApi(owner, 'Session finie');
    await owner.goto(`/?board=${board}`);
    await expect(live(owner)).toBeAttached();
    expect((await owner.request.post('/api/auth/logout')).ok()).toBe(true);
    const notice = owner.getByText('Votre session est terminée. Reconnectez-vous pour continuer.', { exact: true });
    await expect(notice).toBeVisible();
    await expect(button(owner, 'Se connecter')).toBeVisible();
    await owner.reload();
    await expect(button(owner, 'Se connecter')).toBeVisible();
    await expect(notice).toHaveCount(0);
  });
});

test('after an outage a visitor puts an unsaved text back in its note, unless someone changed it', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [first, second, marked] = [-300, 100, 300].map(x => ({ id: newId(), type: 'sticky', text: 'Avant', x, y: -80, w: 160, h: 160, color: '#fff1a5' }));
  const board = await visitorBoard(browser, { objects: [first, second, marked],
    textFormats: [{ objectId: marked.id, format: { version: 1, label: { basis: 'Avant', runs: [{ start: 0, end: 2, highlight: '#fff1a5' }] } } }] });
  try {
    const { address } = await board.link();
    const guest = await board.open();
    await enterVisit(guest, address, { name: 'Ana' });
    const connected = guest.getByText('En direct', { exact: true });
    await expect(connected).toBeAttached();
    const [stage, member] = [await canvasStage(guest), await board.member()];
    const text = async id => (await board.scene()).objects.find(object => object.id === id).text;
    const restore = button(guest, 'Remettre dans l’objet');
    async function interrupted(x, draft) {
      await stage.dblclick(x, 0);
      await expect(guest.getByTestId('canvas-text-editor')).toBeFocused();
      await guest.keyboard.press('Control+a');
      await guest.keyboard.insertText(draft);
      await guest.context().setOffline(true);
      board.liveSockets.at(-1).destroy();
      await expect(connected).toHaveCount(0);
      await guest.keyboard.press('Escape');
      await expect(guest.getByLabel('Texte non enregistré')).toHaveValue(draft);
      await expect(restore).toHaveCount(0);
    }
    await interrupted(-220, 'Écrit avant la coupure');
    await guest.context().setOffline(false);
    await expect(connected).toBeAttached({ timeout: 20_000 });
    await restore.click();
    await expect(guest.getByLabel('Texte non enregistré')).toHaveCount(0);
    await expect.poll(() => text(first.id)).toBe('Écrit avant la coupure');

    await interrupted(180, 'Arrivé trop tard');
    await member.write(second.id, { text: 'Version de Lou' });
    await guest.context().setOffline(false);
    await expect(connected).toBeAttached({ timeout: 20_000 });
    await expect(button(guest, 'Post-it (N)')).toBeEnabled();
    await expect(guest.getByLabel('Texte non enregistré')).toHaveValue('Arrivé trop tard');
    await expect(restore).toHaveCount(0);
    expect(await text(second.id)).toBe('Version de Lou');

    // Un passage surligné par un membre se perdrait : le texte se copie, l’objet reste entier.
    await button(guest, 'Fermer le brouillon').click();
    await interrupted(380, 'Sur un passage surligné');
    await guest.context().setOffline(false);
    await expect(connected).toBeAttached({ timeout: 20_000 });
    await expect(button(guest, 'Post-it (N)')).toBeEnabled();
    await expect(restore).toHaveCount(0);
    expect(await text(marked.id)).toBe('Avant');
  } finally { await board.close(); }
});

test('losing the network shows at once and the work resumes as soon as it returns', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const board = await visitorBoard(browser);
  try {
    const { address } = await board.link();
    const guest = await board.open();
    await enterVisit(guest, address, { name: 'Ana' });
    const { owner } = board;
    await owner.goto(`${board.origin}/?board=${board.boardId}`);
    for (const page of [owner, guest]) await expect(live(page)).toBeAttached();
    // La liaison reste ouverte, comme sur un réseau perdu : seul le navigateur sait qu’il n’y en a plus.
    await Promise.all([owner, guest].map(page => page.context().setOffline(true)));
    await Promise.all([owner, guest].map(page => expect(live(page)).toHaveCount(0, { timeout: 3_000 })));
    await Promise.all([owner, guest].map(page => expect(page.locator('#connection-status')).toHaveText(/Hors ligne|Connexion…|Reconnexion…/u)));
    await owner.getByTestId('board-canvas').dblclick({ position: { x: 500, y: 300 } });
    await owner.keyboard.type('Écrit sans réseau');
    await owner.keyboard.press('Escape');
    await Promise.all([owner, guest].map(page => page.context().setOffline(false)));
    await Promise.all([owner, guest].map(page => expect(live(page)).toBeAttached({ timeout: 15_000 })));
    await expect.poll(async () => (await board.scene()).objects.map(({ text }) => text)).toEqual(['Écrit sans réseau']);
  } finally { await board.close(); }
});

test.describe('session answers held by the test', () => {
  // WebKit laisse le service worker demander la session hors de portée des réponses simulées.
  test.use({ serviceWorkers: 'block' });

  test('signing out on purpose never says the session was lost, even when the live link closes first', async ({ page }) => {
    await registerByApi(page, 'Camille Martin');
    await page.goto(`/?board=${await createBoardByApi(page, 'Départ voulu')}`);
    await expect(live(page)).toBeAttached();
    const answered = Promise.withResolvers();
    await page.route('**/api/auth/logout', async route => {
      const response = await route.fetch();
      await expect(button(page, 'Se connecter')).toBeVisible();
      await route.fulfill({ response });
      answered.resolve();
    });
    await button(page, 'Mon compte').click();
    await page.getByRole('menuitem', { name: 'Se déconnecter', exact: true }).click();
    await expect(button(page, 'Se connecter')).toBeVisible();
    await answered.promise;
    await expect(page.getByText('Votre session est terminée.', { exact: false })).toHaveCount(0);
  });

  test('a relay failure while the session renews never signs out; only the server ends the session', async ({ page }) => {
    await registerByApi(page, 'Camille Martin');
    const board = await createBoardByApi(page, 'Relais en panne');
    let current;
    let held = false;
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      current = route;
      if (held) return;
      const upstream = route.connectToServer();
      route.onMessage(message => upstream.send(message));
      upstream.onMessage(message => route.send(message));
    });
    await page.goto(`/?board=${board}`);
    await expect(live(page)).toBeAttached();
    let asked = 0;
    let ended = false;
    await page.route('**/api/auth/me', route => {
      asked += 1;
      if (ended) return route.fulfill({ json: { user: null } });
      return asked % 2 ? route.abort() : route.fulfill({ status: 502, body: 'Bad gateway' });
    });
    held = true;
    await current.close({ code: 1008, reason: 'Session renewed' });
    await expect.poll(() => asked, { timeout: 20_000 }).toBeGreaterThan(4);
    await expect(button(page, 'Se connecter')).toHaveCount(0);
    ended = true;
    await expect(button(page, 'Se connecter')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Votre session est terminée.', { exact: false })).toBeVisible();
  });

  test('a renewed session whose cookie comes late keeps the board', async ({ page }) => {
    await registerByApi(page, 'Camille Martin');
    const board = await createBoardByApi(page, 'Preuve en route');
    let current;
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      current = route;
      const upstream = route.connectToServer();
      route.onMessage(message => upstream.send(message));
      upstream.onMessage(message => route.send(message));
    });
    await page.goto(`/?board=${board}`);
    await expect(live(page)).toBeAttached();
    // Un pod isolé retient la réponse qui porte le nouveau cookie : l’ancien ne désigne plus personne.
    const late = Date.now() + 3000;
    await page.route('**/api/auth/me', route => Date.now() < late ? route.fulfill({ json: { user: null } }) : route.continue());
    await current.close({ code: 1008, reason: 'Session renewed' });
    await expect(live(page)).toHaveCount(0);
    await expect(live(page)).toBeAttached({ timeout: 15_000 });
    await expect(button(page, 'Se connecter')).toHaveCount(0);
  });

  test('a live outage while the session renews keeps the board and resumes with the same account', async ({ page }) => {
    await registerByApi(page, 'Camille Martin');
    const board = await createBoardByApi(page, 'Direct en panne');
    let current;
    let refused = 0;
    let held = false;
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      if (held) { refused += 1; route.close({ code: 1011 }); return; }
      current = route;
      const upstream = route.connectToServer();
      route.onMessage(message => upstream.send(message));
      upstream.onMessage(message => route.send(message));
    });
    await page.goto(`/?board=${board}`);
    await expect(live(page)).toBeAttached();
    held = true;
    await current.close({ code: 1008, reason: 'Session renewed' });
    // Davantage que les essais comptés d’un accès refusé.
    await expect.poll(() => refused, { timeout: 30_000 }).toBeGreaterThan(5);
    await expect(page.getByText('La connexion à ce tableau n’a pas pu reprendre.', { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('board-canvas')).toBeVisible();
    held = false;
    await expect(live(page)).toBeAttached({ timeout: 20_000 });
  });

  const typedIn = {
    sticky: { text: 'Avant', field: 'canvas-text-editor', saved: ' un deux' },
    frame: { text: 'Avant', field: 'canvas-text-editor', saved: ' un deux' },
    table: { text: 'Avant', field: 'table-cell-editor', saved: 'Avant un deux' },
  };
  const leaves = [['sticky', 'blur'], ['sticky', 'Escape'], ['sticky', 'Control+Enter'], ['sticky', 'bold'], ['frame', 'blur'], ['frame', 'Escape'], ['table', 'blur'], ['table', 'paste']];
  for (const [type, leave] of leaves) test(`typing in a ${type}, left by ${leave}, goes on while the session renews`, async ({ page }) => {
    const { text, field, saved } = typedIn[type];
    const styled = leave === 'bold'; // La mise en forme change seule, sans une lettre.
    const sent = [];
    await registerByApi(page, 'Camille Martin');
    const object = { id: randomUUID(), type, text, x: 0, y: 0, w: 320, h: 200 };
    const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Session renouvelée', objects: [object] } })).json();
    let current;
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      current = route;
      const upstream = route.connectToServer();
      route.onMessage(message => { sent.push(String(message)); upstream.send(message); });
      upstream.onMessage(message => route.send(message));
    });
    await page.goto(`/?board=${board.id}`);
    await expect(live(page)).toBeAttached();
    await page.getByTestId('board-canvas').click();
    await page.keyboard.press('Control+a');
    await expect(page.locator('.object-bar, [data-object-bar]').first()).toBeVisible();
    await page.keyboard.press('Enter');
    const editor = page.getByTestId(field);
    await expect(editor).toBeFocused();
    if (!styled) await page.keyboard.type(' un');
    const session = Promise.withResolvers();
    await page.route('**/api/auth/me', async route => { await session.promise; await route.continue(); });
    // La page attend de savoir qui est connecté.
    const asked = page.waitForRequest('**/api/auth/me');
    await current.close({ code: 1008, reason: 'Session renewed' });
    await asked;
    await expect(live(page)).toHaveCount(0);
    if (!styled) await page.keyboard.type(' deux', { delay: 20 });
    await expect(editor).toBeFocused();
    // Quitter le champ avant la fin ne perd rien : le texte s’enregistre dès que l’écriture se rouvre.
    if (leave === 'blur') await editor.evaluate(input => input.blur());
    else if (leave === 'paste') await editor.evaluate(input => {
      const data = new DataTransfer();
      data.setData('text/plain', 'Un\tDeux\nTrois\tQuatre');
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      input.dispatchEvent(event);
    });
    else if (styled) {
      await editor.press('ControlOrMeta+a');
      await editor.press('ControlOrMeta+b');
      await page.keyboard.press('Escape');
    } else await page.keyboard.press(leave);
    // Partir maintenant perdrait ce texte : la page le retient.
    expect(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
    session.resolve();
    await expect(live(page)).toBeAttached();
    const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects[0].text;
    await expect.poll(read).toContain(styled ? text : leave === 'paste' ? 'Quatre' : saved);
    if (styled) await expect.poll(() => sent.some(message => message.includes('"bold":true'))).toBe(true);
    await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);
    // La sélection est restée.
    if (type !== 'table') {
      // Un script a retiré le curseur : Suppr attend un geste de la personne, ici le raccourci du retour au tableau.
      if (leave === 'blur') {
        await page.waitForTimeout(750);
        await page.keyboard.press('Alt+Equal');
      }
      await page.keyboard.press('Delete');
      await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.length).toBe(0);
    }
  });
});

for (const revoked of [false, true]) test(revoked
  ? 'a session revoked while the network was away during its renewal is refused on return'
  : 'losing the network while the session renews waits for it instead of signing out', async ({ page }) => {
  await registerByApi(page, 'Camille Martin');
  const board = await createBoardByApi(page, 'Session renouvelée');
  let current;
  let openings = 0;
  let held = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    current = route;
    openings += 1;
    if (held) return;
    const upstream = route.connectToServer();
    route.onMessage(message => upstream.send(message));
    upstream.onMessage(message => route.send(message));
  });
  await page.goto(`/?board=${board}`);
  await expect(live(page)).toBeAttached();
  held = true;
  await current.close({ code: 1008, reason: 'Session renewed' });
  await expect.poll(() => openings).toBe(2);
  await page.context().setOffline(true);
  // Un renouvellement renonce après cinq essais : sans réseau, la page en fait davantage et reste là.
  let failed = 0;
  page.on('requestfailed', request => { if (request.url().endsWith('/api/auth/me')) failed += 1; });
  await expect.poll(() => failed, { timeout: 20_000 }).toBeGreaterThan(4);
  await expect(button(page, 'Se connecter')).toHaveCount(0);
  held = false;
  if (revoked) await page.context().clearCookies();
  await page.context().setOffline(false);
  if (revoked) {
    await expect(button(page, 'Se connecter')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Votre session est terminée.', { exact: false })).toBeVisible();
  } else await expect(live(page)).toBeAttached({ timeout: 15_000 });
});
