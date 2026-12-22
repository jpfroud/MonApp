import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { chooseContextCommand, grantByApi, registerByApi } from './support.mjs';

const label = 'Synthétiser la sélection';
const title = 'Synthèse de la sélection';
const shared = 'Préparer le dossier.';
const initial = [shared + '\nRendez-vous jeudi matin.', shared + '\nDossier à relire.', 'Valider le budget'];
const rewrite = 'Le rendez-vous passe à vendredi.';
const button = (where, name) => where.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog', { name: title, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const palette = page => page.getByRole('dialog', { name: 'Palette de commandes', exact: true });
const excerptList = page => dialog(page).getByRole('list', { name: 'Extraits et sources', exact: true });
const boardPath = id => '/api/boards/' + id;

function notes() {
  return initial.map((text, index) => ({
    id: randomUUID(), type: 'sticky', text, x: -180 + 160 * index, y: -30, w: 140, h: 90,
  }));
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function importNotes(page, objects) {
  return (await json(await page.request.post('/api/boards/import', {
    data: { name: 'Sélection de recette', objects },
  }), 201)).board;
}

async function open(page, id) {
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function showSelectionProperties(page) {
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties).toBeVisible();
  return properties;
}

async function openSummary(page, command = false) {
  await canvas(page).press('Control+a');
  if (command) {
    await canvas(page).press('/');
  } else {
    await showSelectionProperties(page);
  }
  const host = command ? palette(page) : page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await button(host, label).click();
  await expect(dialog(page).getByRole('heading', { name: 'Extraits des notes sélectionnées', exact: true })).toBeVisible();
}

async function boardWriter(page, baseURL, boardId) {
  const cookie = (await page.context().cookies(baseURL)).find(item => item.name === 'monapp_session');
  if (!cookie) throw new Error('Session de recette manquante.');
  const peer = connectBoard(baseURL, boardId, cookie.name + '=' + cookie.value);
  await peer.open;
  const { draftScope } = await peer.next(message => message.type === 'snapshot');
  return {
    close: peer.close,
    async write(fields) {
      const op = { id: randomUUID(), ...fields };
      peer.send({ type: 'op', op, draftScope });
      const applied = await peer.next(message => message.op?.id === op.id || message.opId === op.id);
      expect(applied.type, applied.code).toBe('op');
      return applied.revision;
    },
  };
}

test('the local summary cites selected notes, clears stale quotes and navigates to the current source', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  let writer;
  try {
    const viewer = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Ciel Synthèse'), registerByApi(viewer, 'Lou Consultation')]);
    const objects = notes();
    const board = await importNotes(page, objects);
    await grantByApi(page, board.id, email, 'viewer');
    writer = await boardWriter(page, baseURL, board.id);
    const origin = new URL(baseURL).origin;
    const external = [];
    const submissions = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.origin !== origin) external.push(url.origin);
      const body = request.postData() ?? '';
      if (url.pathname.startsWith('/api/') && request.method() !== 'GET' && url.pathname !== '/api/auth/draft-key'
        || [shared, rewrite].some(text => body.includes(text))) submissions.push(request.method() + ' ' + url.pathname);
    });
    const writes = [];
    page.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== boardPath(board.id) + '/live') return;
      socket.on('framesent', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (message.type === 'op' || message.type?.startsWith('op_')) writes.push(message.type);
      });
    });

    await Promise.all([open(page, board.id), open(viewer, board.id)]);
    await canvas(viewer).press('Control+a');
    await canvas(viewer).press('/');
    await expect(palette(viewer)).toBeVisible();
    await expect(button(palette(viewer), label)).toHaveCount(0);
    await expect(dialog(viewer)).toHaveCount(0);

    await openSummary(page);
    const before = await json(await viewer.request.get(boardPath(board.id)));
    expect(before.revision).toBe(0);
    const repeated = excerptList(page).getByRole('listitem').filter({ hasText: shared });
    await expect(repeated).toHaveCount(1);
    await expect(repeated.getByRole('button')).toHaveCount(2);
    await expect(dialog(page).getByText(/Mots-clés communs.*dossier/u)).toBeVisible();
    await expect(dialog(page)).toContainText('3 notes citées sur 3');
    await expect(excerptList(page).getByText('Rendez-vous jeudi matin.', { exact: true })).toBeVisible();

    const updateRevision = await writer.write({ kind: 'update', objectId: objects[0].id, patch: { text: rewrite } });
    await expect(excerptList(page)).toHaveCount(0);
    await expect(dialog(page).getByText('Une note a changé depuis le calcul de l’aperçu.', { exact: true })).toBeVisible();
    const refresh = button(dialog(page), 'Recalculer l’aperçu');
    await expect(refresh).toBeFocused();
    await refresh.press('Enter');
    const changed = excerptList(page).getByRole('listitem').filter({ hasText: rewrite });
    await expect(changed).toBeVisible();
    await expect(excerptList(page).getByText('Rendez-vous jeudi matin.', { exact: true })).toHaveCount(0);
    await changed.getByRole('button', { name: /^Aller à la note source /u }).press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(rewrite);
    const after = await json(await viewer.request.get(boardPath(board.id)));
    expect(after.revision).toBe(updateRevision);
    expect(after.objects).toEqual(objects.map(object => object.id === objects[0].id ? { ...object, text: rewrite } : object));
    expect(external).toEqual([]);
    expect(submissions).toEqual([]);
    expect(writes).toEqual([]);
  } finally { await writer?.close(); await context.close(); }
});

test('a live classification change purges the editor preview and preserves the owner’s allowed access', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  let writer;
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Ciel Classification'), registerByApi(editor, 'Lou Édition')]);
    const { user } = await json(await page.request.get('/api/auth/me'));
    const headers = { 'X-MonApp-Account': user.id };
    const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Notes classifiées' } }), 201);
    const root = '/api/organizations/' + organization.id;
    const internal = { id: 'internal', name: 'Interne', description: '', color: 'blue', guidelineUrl: null };
    const restricted = { id: 'restricted', name: 'Restreint', description: '', color: 'red', guidelineUrl: null, restrictReplication: true };
    const { state: draft } = await json(await page.request.put(root + '/classification', {
      headers, data: { expectedVersion: 0, catalog: { labels: [internal, restricted], defaultId: internal.id } },
    }));
    await json(await page.request.post(root + '/classification/publish', { headers, data: { expectedVersion: draft.version } }));
    const { space } = await json(await page.request.post(root + '/spaces', { data: { name: 'Dossiers classifiés' } }), 201);
    const { board } = await json(await page.request.post('/api/boards', { data: { name: 'Recette de restriction', spaceId: space.id } }), 201);
    const { token } = await json(await page.request.post(root + '/invites'), 201);
    await json(await editor.request.post('/api/organization-invites/redeem', { data: { token } }));
    const { user: member } = await json(await editor.request.get('/api/auth/me'));
    await json(await page.request.put('/api/spaces/' + space.id + '/members/' + member.id, { data: { role: 'editor' } }));
    writer = await boardWriter(page, baseURL, board.id);
    for (const object of notes()) await writer.write({ kind: 'create', object });

    await open(editor, board.id);
    await openSummary(editor, true);
    await expect(excerptList(editor).getByText(shared, { exact: true })).toBeVisible();
    const path = boardPath(board.id);
    const { draftScope } = await json(await page.request.get(path));
    const { classification } = await json(await page.request.get(path + '/classification', { headers }));
    await json(await page.request.put(path + '/classification', { headers, data: {
      draftScope, expectedVersion: classification.version, catalogVersion: classification.catalogVersion, labelId: restricted.id,
    } }));
    await expect(dialog(editor)).toHaveCount(0);
    await expect(editor.getByRole('banner').locator('.board-classification')).toHaveText('Restreint');
    await canvas(editor).press('/');
    await expect(palette(editor)).toBeVisible();
    await expect(button(palette(editor), label)).toHaveCount(0);

    await open(page, board.id);
    await openSummary(page);
    await expect(excerptList(page).getByText(shared, { exact: true })).toBeVisible();
    expect((await json(await page.request.get(path))).revision).toBe(3);
  } finally { await writer?.close(); await context.close(); }
});

test('an expired organization proof removes an open preview with the protected scene', async ({ page }) => {
  await registerByApi(page, 'Recette synthèse SSO');
  const { user } = await json(await page.request.get('/api/auth/me'));
  const board = await importNotes(page, notes());
  const budget = 30_000;
  await page.addInitScript(({ userId, boardId, organizationId, key, budget }) => {
    const network = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(String(input), location.origin);
      if (url.origin === location.origin && url.pathname === '/api/auth/oidc/config') {
        return Promise.resolve(Response.json({ enabled: true, linked: true }));
      }
      if (url.origin === location.origin && url.pathname === '/api/boards/' + boardId + '/local-data-key') {
        const { purpose, draftScope } = JSON.parse(init.body);
        if (purpose === 'outbox' && new Headers(init.headers).get('X-MonApp-Account') === userId) {
          return Promise.resolve(Response.json({ mode: 'sso', userId, boardId, organizationId, purpose, draftScope,
            keyId: 'clock-test-summary-key', key, leaseMs: budget }));
        }
      }
      return network(input, init);
    };
  }, { userId: user.id, boardId: board.id, organizationId: randomUUID(), key: Buffer.alloc(32, 17).toString('base64url'), budget });
  await page.routeWebSocket(url => url.pathname === boardPath(board.id) + '/live', route => {
    const server = route.connectToServer();
    server.onMessage(message => {
      const data = JSON.parse(String(message));
      route.send(data.type === 'snapshot' ? JSON.stringify({ ...data, organizationProofRemainingMs: budget }) : message);
    });
  });
  await page.clock.install();
  await open(page, board.id);
  await openSummary(page);
  await expect(excerptList(page).getByText(shared, { exact: true })).toBeVisible();
  await page.clock.fastForward(budget + 500);
  await expect(page.getByRole('heading', { name: 'Vérifier l’identité d’organisation', exact: true })).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await expect(canvas(page)).toHaveCount(0);
  expect((await json(await page.request.get(boardPath(board.id)))).revision).toBe(0);
});
