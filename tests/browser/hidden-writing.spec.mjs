import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, createBoardByApi, grantByApi, openAtStartView, openFacilitation, registerByApi, showObjectProperties } from './support.mjs';
import { boardActions, bubble, field as commentField } from './comment-support.mjs';
import { field, given, returned } from './writing-support.mjs';

const exactly = (page, name) => page.getByRole('button', { name, exact: true });
const heading = page => page.getByRole('heading', { name: 'Vérifier l’identité d’organisation', exact: true });
const waiting = page => page.getByText('Il attend dans cet onglet, sans s’afficher.');
const live = page => page.locator('#connection-status').filter({ hasText: 'En direct' });

/** Un tableau que le direct dit protégé. Le parcours réel, serveur et fournisseur compris, est dans `organization-sso-runtime`. */
async function guarded(page, { later = false } = {}) {
  const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  expect((await page.request.post('/api/auth/register', { data: { name: 'Anne Protégée', ...credentials } })).status()).toBe(201);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Protégé',
    objects: [{ id: randomUUID(), type: 'sticky', text: 'Idées', x: -100, y: -100, w: 200, h: 200 },
      { id: 'zone', type: 'frame', text: 'Décision', x: -500, y: 150, w: 300, h: 160 }] } })).json();
  await page.addInitScript(({ userId, organizationId, key }) => {
    const network = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const { pathname } = new URL(String(input), location.origin);
      if (pathname === '/api/auth/oidc/config') return Promise.resolve(Response.json({ enabled: true, linked: true }));
      if (pathname.endsWith('/local-data-key')) {
        const { purpose, draftScope } = JSON.parse(init.body);
        if (purpose === 'outbox') return Promise.resolve(Response.json({ mode: 'sso', userId, boardId: pathname.split('/')[3], organizationId, purpose, draftScope,
          keyId: 'cle-de-recette-du-tableau', key, leaseMs: 600_000 }));
      }
      if (window.denied && /^\/api\/boards\/[^/]+(\/activities)?$/u.test(pathname)) {
        window.denials = (window.denials ?? 0) + 1;
        const [status, code] = window.denied === true ? [403, 'organization_sso_required'] : window.denied;
        return Promise.resolve(Response.json({ code, error: 'Refus de recette' }, { status }));
      }
      const answer = network(input, init);
      // Le serveur dit dès cette lecture ce qu’il reste de preuve.
      return sessionStorage.libre || !/^\/api\/boards\/[^/]+$/u.test(pathname) || (init?.method ?? 'GET') !== 'GET' ? answer
        : answer.then(async response => response.ok ? Response.json({ ...await response.json(), organizationProofRemainingMs: window.proofMs ?? 600_000 }) : response);
    };
  }, { userId: user.id, organizationId: randomUUID(), key: Buffer.alloc(32, 13).toString('base64url') });
  const network = { down: false, ends: undefined, socket: undefined, opened: 0, free: later };
  if (later) await page.addInitScript(() => { sessionStorage.libre = 'oui'; });
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    if (network.down) return void socket.close();
    network.socket = socket;
    network.opened++;
    if (network.ends) return void socket.close({ code: 1008, reason: network.ends });
    const server = socket.connectToServer();
    server.onMessage(wire => {
      const message = JSON.parse(String(wire));
      socket.send(message.type === 'snapshot' && !network.free ? JSON.stringify({ ...message, organizationProofRemainingMs: 600_000 }) : wire);
    });
  });
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { id, user, credentials, network, at: (x = 0, y = 0) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y],
    /** La preuve arrive à son terme ; le serveur la refuse jusqu’à `prove`. */
    async expire() {
      await page.evaluate(() => {
        window.denied = true;
        const now = Date.now;
        Date.now = () => now() + 86_400_000;
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
        Date.now = now;
      });
      await expect(heading(page)).toBeVisible();
    },
    prove: () => page.evaluate(accountId => {
      window.denied = false;
      (window.annonce ??= new BroadcastChannel('canevif-identity')).postMessage({ accountId, proven: true });
    }, user.id),
    async login() {
      await page.getByLabel('Adresse e-mail').fill(credentials.email);
      await page.getByLabel('Mot de passe').fill(credentials.password);
      await page.locator('form').getByRole('button', { name: 'Se connecter', exact: true }).click();
    } };
}

/** Dans un autre onglet du même navigateur, un autre compte entre, ou le premier revient. */
const enterBruno = async page => expect((await page.request.post('/api/auth/register', { data: { name: 'Bruno Suivant', email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` } })).status()).toBe(201);
const enterAgain = async (page, { credentials }) => expect((await page.request.post('/api/auth/login', { data: credentials })).ok()).toBe(true);
const login = page => page.getByRole('heading', { name: 'Ouvrez votre espace' });

/** Lignes chiffrées que l’appareil garde de la frappe. */
const stored = page => page.evaluate(async () => {
  if (!(await indexedDB.databases()).some(({ name }) => name === 'canevif-typing')) return 0;
  return new Promise((done, fail) => {
    const request = indexedDB.open('canevif-typing');
    request.onerror = () => fail(request.error);
    request.onsuccess = () => {
      const count = request.result.transaction('texts').objectStore('texts').count();
      count.onsuccess = () => { request.result.close(); done(count.result); };
    };
  });
});

test('session finie sur un tableau protégé : texte en gras et texte ouvert attendent sans se montrer, puis reviennent à la même personne', async ({ page }) => {
  const board = await guarded(page);
  board.network.down = true;
  await board.network.socket.close();
  await expect(live(page)).toHaveCount(0);
  await page.mouse.dblclick(...board.at());
  await field(page).press('ControlOrMeta+a');
  await field(page).press('ControlOrMeta+b');
  await field(page).press('ControlOrMeta+End');
  await page.keyboard.type(' en gras');
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveCount(0);
  await page.mouse.dblclick(...board.at(250, 0));
  await page.keyboard.type('Encore ouvert');

  board.network.ends = 'Session ended';
  board.network.down = false;
  await expect(page.getByRole('heading', { name: 'Ouvrez votre espace' })).toBeVisible({ timeout: 20_000 });
  await expect(waiting(page)).toBeVisible();
  await expect(page.locator('body')).not.toContainText('en gras');
  await expect(returned(page)).toHaveCount(0);
  expect(await stored(page)).toBe(0);
  board.network.ends = undefined;
  await board.login();
  await expect(page.getByRole('dialog', { name: 'Textes non ajoutés', exact: true }).getByRole('textbox', { name: 'Votre texte', exact: true }))
    .toHaveValue('Idées en gras\n\nEncore ouvert');
  await expect(waiting(page)).toHaveCount(0);
});

test('session finie, notes de présentation commencées : elles ne se montrent pas à la connexion', async ({ page }) => {
  const board = await guarded(page);
  await page.mouse.click(...board.at(-350, 230));
  await (await showObjectProperties(page, 'Animation et présentation')).getByRole('button', { name: 'Notes du présentateur', exact: true }).click();
  const notes = page.getByRole('textbox', { name: 'Notes privées de la zone' });
  await expect(notes).toBeEditable();
  await notes.fill('Annoncer la fermeture');
  await board.network.socket.close({ code: 1008, reason: 'Session ended' });
  await expect(page.getByRole('heading', { name: 'Ouvrez votre espace' })).toBeVisible();
  await expect(waiting(page)).toBeVisible();
  await expect(returned(page)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Annoncer la fermeture');
  await board.login();
  await expect(given(page)).toHaveValue('Annoncer la fermeture');
});

test('un autre compte entré ailleurs : le texte protégé s’efface', async ({ page }) => {
  const board = await guarded(page);
  await page.mouse.dblclick(...board.at());
  await field(page).press('ControlOrMeta+End');
  await page.keyboard.type(' secrètes');
  await board.expire();
  await expect(waiting(page)).toBeVisible();
  const announce = accountId => page.evaluate(id => (window.annonce ??= new BroadcastChannel('canevif-identity')).postMessage({ accountId: id, proven: true }), accountId);
  // Une annonce seule ne prouve rien : le serveur dit que la même personne est toujours là.
  const read = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/me');
  await announce('bruno');
  await read;
  await page.waitForTimeout(200);
  await expect(waiting(page)).toBeVisible();
  await enterBruno(page);
  await announce('bruno');
  await expect(waiting(page)).toHaveCount(0);
  await enterAgain(page, board);
  await board.prove();
  await expect(live(page)).toBeAttached();
  await expect(returned(page)).toHaveCount(0);
});

test('commentaire commencé, preuve expirée : la vérification s’ouvre à part, puis le commentaire revient', async ({ page, context }) => {
  const board = await guarded(page);
  await page.mouse.click(...board.at(300, 200), { button: 'right' });
  await chooseContextCommand(boardActions(page), 'Ajouter un commentaire');
  await commentField(bubble(page)).fill('Remarque confidentielle');
  await board.expire();
  await expect(waiting(page)).toBeVisible();
  await expect(page.getByText('Remarque confidentielle')).toHaveCount(0);
  const popup = page.waitForEvent('popup');
  await exactly(page, 'Continuer vers mon organisation').click();
  await popup;
  // Aucune organisation n’est réglée ici : l’onglet se referme, rien n’est perdu.
  await expect.poll(() => context.pages().length).toBe(1);
  await board.prove();
  await expect(given(page)).toHaveValue('Remarque confidentielle');
});

test('texte caché, retour à l’accueil : il se dit, mène à son tableau, et peut s’oublier', async ({ page }) => {
  const board = await guarded(page);
  const write = async () => {
    await page.mouse.dblclick(...board.at());
    await field(page).press('ControlOrMeta+End');
    await page.keyboard.type(' cachées');
    await board.expire();
    await exactly(page, 'Mes tableaux').click();
    await expect(waiting(page)).toBeVisible();
    await expect(page.locator('body')).not.toContainText('cachées');
  };
  await write();
  await page.evaluate(() => { window.denied = false; });
  await page.getByRole('link', { name: 'Ouvrir son tableau', exact: true }).click();
  await expect(given(page)).toHaveValue('Idées cachées');
  await returned(page).getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await expect(live(page)).toBeAttached();
  await write();
  await exactly(page, 'Oublier ce texte').click();
  await expect(waiting(page)).toHaveCount(0);
  await page.evaluate(() => { window.denied = false; });
  await page.goBack();
  await expect(live(page)).toBeAttached();
  await expect(returned(page)).toHaveCount(0);
});

test('étiquette commencée sur un tableau protégé, puis un autre tableau : elle ne s’y montre pas', async ({ page }) => {
  const board = await guarded(page);
  const { board: { id: other } } = await (await page.request.post('/api/boards/import', { data: { name: 'Autre', objects: [] } })).json();
  await page.mouse.click(...board.at());
  await exactly(page, 'Étiquettes du post-it').click();
  await page.getByRole('textbox', { name: 'Nouvelle étiquette', exact: true }).fill('Fusion secrète');
  // Fermée par l’adresse, sans geste dans la page : son auteur doit la retrouver.
  await page.waitForTimeout(1200);
  const go = id => page.evaluate(address => { history.pushState(null, '', address); window.dispatchEvent(new PopStateEvent('popstate')); }, `/?board=${id}`);
  await go(other);
  await expect(page.getByTestId('board-canvas')).toBeVisible();
  await expect(live(page)).toBeAttached();
  await expect(returned(page)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Fusion secrète');
  await go(board.id);
  await expect(given(page)).toHaveValue('Fusion secrète');
});

for (const [name, denied, comesBack] of [['preuve expirée', true, true], ['session finie', [401, 'unauthenticated'], true],
  ['autre compte entré', [403, 'activity_account_changed'], false]]) test(`atelier, ${name} : la réponse commencée se cache${comesBack ? ', puis revient' : ' et s’efface'}`, async ({ page }) => {
  const board = await guarded(page);
  const started = await page.request.post(`/api/boards/${board.id}/activities`, { headers: { 'X-Canevif-Account': board.user.id },
    data: { action: 'start', id: randomUUID(), kind: 'text', prompt: 'Que garder ?', settings: {} } });
  expect(started.status(), await started.text()).toBe(200);
  await page.goto(`/?atelier=${board.id}`);
  const answer = page.getByRole('main').getByRole('textbox').first();
  await answer.fill('Réponse confidentielle');
  await page.evaluate(value => { window.denied = value; }, denied);
  await expect(page.getByText('Votre session ou votre identité d’organisation est à vérifier pour revenir à cet atelier.')).toBeVisible({ timeout: 15_000 });
  await expect(waiting(page)).toHaveCount(comesBack ? 1 : 0);
  await expect(returned(page)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Réponse confidentielle');
  await page.evaluate(() => { window.denied = false; window.dispatchEvent(new Event('focus')); });
  await expect(page.getByText('Que garder ?')).toBeVisible({ timeout: 20_000 });
  if (comesBack) await expect(given(page)).toHaveValue('Réponse confidentielle');
  else await expect(returned(page)).toHaveCount(0);
});

test('note privée pas encore reçue par le serveur, preuve expirée : elle attend sans se montrer, puis revient', async ({ page }) => {
  const board = await guarded(page);
  await openFacilitation(page, 'Mode privé');
  await exactly(page, 'Lancer le mode privé').click();
  await expect(exactly(page, 'Terminer')).toBeVisible();
  await page.keyboard.press('Escape');
  // Le serveur répond aux lectures, plus aux écritures.
  // Dans la page : sous WebKit chargé, une écriture échappait parfois à l’interception de l’essai, et la note arrivait.
  await page.evaluate(() => {
    const network = window.fetch;
    window.fetch = (input, init) => init?.method === 'POST' && String(input).endsWith('/private-workshop') ? Promise.reject(new TypeError('Coupure de recette')) : network(input, init);
  });
  await page.keyboard.press('n');
  await page.mouse.click(...board.at(300, 150));
  await expect(page.getByRole('textbox', { name: 'Texte du post-it privé', exact: true })).toBeFocused();
  await page.keyboard.type('Avis réservé');
  await page.keyboard.press('Escape');
  await expect(page.locator('.private-note')).toHaveCount(1);
  await board.expire();
  await expect(waiting(page)).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Avis réservé');
  await expect(returned(page)).toHaveCount(0);
  await board.prove();
  await expect(given(page)).toHaveValue('Avis réservé');
});

for (const [name, change, stays] of [['la même personne', undefined, 1],
  ['déconnexion faite ailleurs', async page => { expect((await page.request.post('/api/auth/logout')).ok()).toBe(true); }, 0],
  ['autre compte entré ailleurs', page => enterBruno(page), 0]]) test(`page figée puis rendue, ${name} : le texte caché ${stays ? 'attend encore' : 's’efface'}`, async ({ page }) => {
  const board = await guarded(page);
  await page.mouse.dblclick(...board.at());
  await field(page).press('ControlOrMeta+End');
  await page.keyboard.type(' figées');
  await board.expire();
  await expect(waiting(page)).toBeVisible();
  await change?.(page);
  // Figée, la page n’a rien entendu : seul son retour l’instruit.
  const read = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/me');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await read;
  await expect(waiting(page)).toHaveCount(stays);
  await expect(page.locator('body')).not.toContainText('figées');
});

test('accès retiré, puis preuve expirée : le texte rendu ne reste pas à l’écran, même si la fenêtre a repris la main', async ({ page }) => {
  const board = await guarded(page);
  await page.mouse.dblclick(...board.at());
  await field(page).press('ControlOrMeta+End');
  await page.keyboard.type(' retirées');
  await board.network.socket.close({ code: 1008, reason: 'Access revoked' });
  await expect(given(page)).toHaveValue('Idées retirées');
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
    window.denied = true;
    const now = Date.now;
    Date.now = () => now() + 86_400_000;
  });
  await expect(page.locator('body')).not.toContainText('retirées');
  await expect(returned(page)).toHaveCount(0);
});

test('texte rendu, pas encore copié : la page ne se quitte pas sans prévenir', async ({ page }) => {
  const board = await guarded(page);
  await page.mouse.dblclick(...board.at());
  await field(page).press('ControlOrMeta+End');
  await page.keyboard.type(' à copier');
  await board.expire();
  await board.prove();
  await expect(given(page)).toHaveValue('Idées à copier');
  // Le retour à l’accueil par l’adresse est refusé tant que le texte est là.
  await page.evaluate(() => { history.pushState(null, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.getByText('Un texte non ajouté reste à copier.', { exact: false })).toBeAttached();
  await expect(given(page)).toHaveValue('Idées à copier');
  let asked = 0;
  page.on('dialog', dialog => { asked++; void dialog.accept(); });
  await returned(page).getByRole('button', { name: 'Fermer', exact: true }).last().focus();
  await page.reload();
  expect(asked).toBe(1);
});

test('commentaire commencé, session finie avant que le direct réponde : rien ne se montre à la connexion', async ({ page }) => {
  const board = await guarded(page);
  await page.mouse.click(...board.at(300, 200), { button: 'right' });
  await chooseContextCommand(boardActions(page), 'Ajouter un commentaire');
  await commentField(bubble(page)).fill('Remarque confidentielle');
  const go = address => page.evaluate(to => { history.pushState(null, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, address);
  await go('/');
  await expect(page.getByTestId('board-canvas')).toHaveCount(0);
  board.network.ends = 'Session ended';
  await go(`/?board=${board.id}`);
  await expect(login(page)).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Remarque confidentielle');
  await expect(returned(page)).toHaveCount(0);
});

test('tableau déplacé dans une organisation protégée pendant la frappe : rien n’en reste sur l’appareil ni à la connexion', async ({ page }) => {
  const board = await guarded(page, { later: true });
  await page.mouse.dblclick(...board.at());
  await field(page).press('ControlOrMeta+End');
  await page.keyboard.type(' déplacées');
  await expect.poll(() => stored(page)).toBe(1);
  board.network.free = false;
  await board.network.socket.send(JSON.stringify({ type: 'board-space-changed', spaceId: null, organizationId: randomUUID() }));
  await expect.poll(() => board.network.opened).toBe(2);
  await expect(live(page)).toBeAttached();
  await expect.poll(() => stored(page)).toBe(0);
  board.network.ends = 'Session ended';
  await board.network.socket.close({ code: 1008, reason: 'Session ended' });
  await expect(login(page)).toBeVisible();
  await expect(waiting(page)).toBeVisible();
  await expect(page.locator('body')).not.toContainText('déplacées');
});

test('note privée refusée faute de preuve : elle se cache avec le tableau, au lieu de se rendre', async ({ page }) => {
  const board = await guarded(page);
  await openFacilitation(page, 'Mode privé');
  await exactly(page, 'Lancer le mode privé').click();
  await expect(exactly(page, 'Terminer')).toBeVisible();
  await page.keyboard.press('Escape');
  // Refus simulé dans la page ; il attend la fin de la phrase, écrite plus ou moins vite selon le moteur.
  await page.evaluate(() => {
    const network = window.fetch;
    window.fetch = async (input, init) => {
      if (!String(input).endsWith('/private-workshop') || init?.method !== 'POST') return network(input, init);
      while (!window.denied) await new Promise(done => { setTimeout(done, 20); });
      return Response.json({ code: 'organization_sso_required', error: 'Preuve requise' }, { status: 403 });
    };
  });
  await page.keyboard.press('n');
  await page.mouse.click(...board.at(300, 150));
  await expect(page.getByRole('textbox', { name: 'Texte du post-it privé', exact: true })).toBeFocused();
  await page.keyboard.type('Avis réservé');
  await expect(page.getByRole('textbox', { name: 'Texte du post-it privé', exact: true })).toHaveValue('Avis réservé');
  await page.evaluate(() => { window.denied = true; });
  await expect(heading(page)).toBeVisible();
  await expect(waiting(page)).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Avis réservé');
  await board.prove();
  await expect(given(page)).toHaveValue('Avis réservé');
});

test('autre compte entré ailleurs avant que cette session finisse : le texte s’efface, puis ne revient à personne', async ({ page }) => {
  const board = await guarded(page);
  await page.mouse.dblclick(...board.at());
  await field(page).press('ControlOrMeta+End');
  await page.keyboard.type(' précédentes');
  await enterBruno(page);
  const read = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/me');
  board.network.ends = 'Session ended';
  await board.network.socket.close({ code: 1008, reason: 'Session ended' });
  await read;
  await expect(login(page)).toBeVisible();
  await expect(waiting(page)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('précédentes');
});

test('preuve finie pendant l’ouverture : le texte caché attend encore, puis revient', async ({ page }) => {
  const board = await guarded(page);
  await page.mouse.dblclick(...board.at());
  await field(page).press('ControlOrMeta+End');
  await page.keyboard.type(' tardives');
  await board.expire();
  await page.evaluate(() => { window.proofMs = 1; });
  const opened = page.waitForResponse(response => new URL(response.url()).pathname === `/api/boards/${board.id}`);
  await board.prove();
  await opened;
  await expect(heading(page)).toBeVisible();
  await expect(waiting(page)).toBeVisible();
  await expect(returned(page)).toHaveCount(0);
  await page.evaluate(() => { window.proofMs = undefined; });
  await board.prove();
  await expect(given(page)).toHaveValue('Idées tardives');
});

test('réponse sur le compte arrivée après la reconnexion : le texte de la même personne ne s’efface pas', async ({ page }) => {
  const board = await guarded(page);
  await page.mouse.dblclick(...board.at());
  await field(page).press('ControlOrMeta+End');
  await page.keyboard.type(' retrouvées');
  await page.request.post('/api/auth/logout');
  board.network.ends = 'Session ended';
  await board.network.socket.close({ code: 1008, reason: 'Session ended' });
  await expect(waiting(page)).toBeVisible();
  await page.evaluate(() => {
    const network = window.fetch;
    window.fetch = async (input, init) => {
      if (!String(input).endsWith('/api/auth/me') || window.late) return network(input, init);
      window.late = {};
      await new Promise(done => { window.late.send = done; });
      return Response.json({ user: null });
    };
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    window.denied = true;
  });
  board.network.ends = undefined;
  await board.login();
  await expect(heading(page)).toBeVisible();
  await page.evaluate(() => window.late.send());
  await page.waitForTimeout(200);
  await expect(waiting(page)).toBeVisible();
  await board.prove();
  await expect(given(page)).toHaveValue('Idées retrouvées');
});

test('quitter le tableau avec un commentaire commencé : il se rend, puis l’accueil s’ouvre', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const owner = await context.newPage();
    await registerByApi(owner, 'Olga Propriétaire');
    const id = await createBoardByApi(owner, 'À quitter');
    await owner.goto('/');
    await grantByApi(owner, id, await registerByApi(page, 'Lou Départ'), 'commenter');
    await openAtStartView(page, id, undefined, owner);
    const box = await page.getByTestId('board-canvas').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await chooseContextCommand(boardActions(page), 'Ajouter un commentaire');
    await commentField(bubble(page)).fill('Remarque en suspens');
    // La fermeture du direct devance la réponse au départ.
    await page.evaluate(() => {
      const network = window.fetch;
      window.fetch = async (input, init) => {
        const response = await network(input, init);
        if (String(input).endsWith('/membership') && init?.method === 'DELETE') while (!document.body.innerText.includes('Vous avez quitté ce tableau.')) await new Promise(done => { setTimeout(done, 20); });
        return response;
      };
    });
    await exactly(page, 'Options du tableau').click();
    await exactly(page, 'Quitter le tableau').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Quitter', exact: false }).last().click();
    await expect(given(page)).toHaveValue('Remarque en suspens');
    await returned(page).getByRole('button', { name: 'Fermer', exact: true }).last().click();
    await exactly(page, 'Mes tableaux').click();
    await expect(page).toHaveURL(url => !url.search.includes('board='));
    await expect(page.getByText('Vous avez quitté ce tableau.')).toHaveCount(0);
  } finally { await context.close(); }
});

for (const [changed, told] of [[true, true], [true, false], [false, true]]) test(`tableau ordinaire, commentaire commencé, ${told ? 'session dite finie' : 'liaison coupée'}, ${changed ? 'autre compte entré ailleurs : il attend son auteur' : 'session finie : il revient à la connexion'}`, async ({ page }) => {
  const board = await guarded(page, { later: true });
  await page.mouse.click(...board.at(300, 200), { button: 'right' });
  await chooseContextCommand(boardActions(page), 'Ajouter un commentaire');
  await commentField(bubble(page)).fill('Remarque pour moi');
  if (changed) await enterBruno(page);
  else await page.request.post('/api/auth/logout');
  if (told) board.network.ends = 'Session ended';
  await board.network.socket.close(told ? { code: 1008, reason: 'Session ended' } : { code: 1012, reason: 'Service restart' });
  if (changed) {
    await expect(page.getByTestId('board-canvas')).toHaveCount(0);
    await expect(waiting(page)).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Remarque pour moi');
    expect(await page.locator('textarea').evaluateAll(fields => fields.map(({ value }) => value))).not.toContain('Remarque pour moi');
    // Son auteur revient dans cet onglet : le tableau le lui rend.
    board.network.ends = undefined;
    await board.login();
    await expect(given(page)).toHaveValue('Remarque pour moi');
  } else await expect(given(page)).toHaveValue('Remarque pour moi');
});

test('tableau ordinaire, texte d’une fenêtre, autre compte entré : il attend son auteur, même quand une page s’ouvre ailleurs', async ({ page, context }) => {
  const board = await guarded(page, { later: true });
  await exactly(page, 'Post-it (N)').click();
  await exactly(page, 'Ajouter des post-it en série').click();
  await page.getByRole('textbox', { name: 'Une idée par ligne', exact: true }).fill('Idée pour moi');
  await enterBruno(page);
  // Le serveur tarde à dire qui est entré.
  let answer;
  const answered = new Promise(resolve => { answer = resolve; });
  await page.route('**/api/auth/me', async route => { await answered; await route.continue(); });
  await page.evaluate(() => {
    window.shown = 0;
    const look = () => {
      if (!document.querySelector('[data-testid="board-canvas"]') && (document.body.innerText.includes('Idée pour moi') || [...document.querySelectorAll('textarea')].some(({ value }) => value.includes('Idée pour moi')))) window.shown++;
      requestAnimationFrame(look);
    };
    look();
  });
  board.network.ends = 'Session ended';
  await board.network.socket.close({ code: 1008, reason: 'Session ended' });
  await expect(waiting(page)).toBeVisible();
  await page.waitForTimeout(300);
  answer();
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByRole('button', { name: /Tableau vierge|Nouveau tableau/u }).first()).toBeVisible();
  await expect(login(second)).toHaveCount(0);
  await page.waitForTimeout(800);
  await expect(login(page)).toBeVisible();
  await expect(waiting(page)).toBeVisible();
  expect(await page.evaluate(() => window.shown)).toBe(0);
  board.network.ends = undefined;
  await board.login();
  await expect(given(page)).toHaveValue('Idée pour moi');
});
