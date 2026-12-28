import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, openAtStartView, showObjectProperties } from './support.mjs';
import { boardActions, bubble, field as commentField } from './comment-support.mjs';
import { field, given, returned } from './writing-support.mjs';

const exactly = (page, name) => page.getByRole('button', { name, exact: true });
const heading = page => page.getByRole('heading', { name: 'Vérifier l’identité d’organisation', exact: true });
const waiting = page => page.getByText('Il attend dans cet onglet, sans s’afficher.');
const live = page => page.locator('#connection-status').filter({ hasText: 'En direct' });

/** Un tableau que le direct dit protégé. Le parcours réel, serveur et fournisseur compris, est dans `organization-sso-runtime`. */
async function guarded(page) {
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
      return network(input, init);
    };
  }, { userId: user.id, organizationId: randomUUID(), key: Buffer.alloc(32, 13).toString('base64url') });
  const network = { down: false, ends: undefined, socket: undefined };
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    if (network.down) return void socket.close();
    network.socket = socket;
    if (network.ends) return void socket.close({ code: 1008, reason: network.ends });
    const server = socket.connectToServer();
    server.onMessage(wire => {
      const message = JSON.parse(String(wire));
      socket.send(message.type === 'snapshot' ? JSON.stringify({ ...message, organizationProofRemainingMs: 600_000 }) : wire);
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
  await page.evaluate(() => (window.annonce ??= new BroadcastChannel('canevif-identity')).postMessage({ accountId: 'bruno', proven: true }));
  await expect(waiting(page)).toHaveCount(0);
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
