import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { createStore } from '../../server/store.mjs';
import { createCanevifServer } from '../../server/index.mjs';
import { facilitatorLockClaimSchema } from '../../server/facilitator-locks.mjs';
import { facilitatorLockV3 } from '../../server/facilitator-lock-contract.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { grantByApi, openFacilitation, registerByApi, showObjectProperties, slow, slowDrawing } from './support.mjs';

const label = 'Protections d’animation des formes';
const button = (where, name) => where.getByRole('button', { name, exact: true });

async function service() {
  const database = await temporaryDatabase();
  createStore(database.path).close();
  {
    using db = new DatabaseSync(database.path);
    db.exec(`BEGIN IMMEDIATE; DROP TRIGGER facilitator_lock_claim_checked; ${facilitatorLockClaimSchema(facilitatorLockV3)} COMMIT;`);
  }
  const app = createCanevifServer({ dbPath: database.path, authRateLimit: false });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return { url: `http://127.0.0.1:${app.server.address().port}`, database,
    async close() { try { await app.close(); } finally { await database.close(); } } };
}

test('V3 rollback UI releases an outside shape with the same receipt and protects a visible shape from editor unlock', async ({ browser }) => {
  const app = await service();
  const ownerContext = await browser.newContext({ baseURL: app.url, viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const editorContext = await browser.newContext({ baseURL: app.url, viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const owner = await ownerContext.newPage();
    await slowDrawing(owner);
    const editor = await editorContext.newPage();
    // The bridge negotiates removal only. Replay that handshake with the current client;
    // the product transition test separately runs the exact bridge executable.
    for (const page of [owner, editor]) await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      const server = socket.connectToServer();
      server.onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (message.type === 'snapshot') delete message.facilitatorLockV3Placement;
        socket.send(JSON.stringify(message));
      });
    });
    await registerByApi(owner, 'Nora Animation');
    const email = await registerByApi(editor, 'Sam Édition');
    const visible = { id: randomUUID(), type: 'rect', shape: 'diamond', text: 'Repère visible', x: -80, y: -70, w: 160, h: 140, locked: true };
    const distant = { ...visible, id: randomUUID(), text: 'Repère hors limites', x: 620 };
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Repli V3', objects: [visible, distant] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const ownerState = await (await owner.request.get(path)).json();
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const { draftScope } = ownerState;
    await grantByApi(owner, board.id, email, 'editor');
    expect((await owner.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    expect((await owner.request.patch(path + '/appearance/canvas-bounds', { headers: { 'X-Canevif-Account': user.id },
      data: { draftScope, expectedVersion: 0, bounds: { width: 320, height: 320 } } })).status()).toBe(200);
    {
      using db = new DatabaseSync(app.database.path);
      const read = db.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?');
      const claim = db.prepare('INSERT INTO board_facilitator_locks (board_id,object_id,created_revision,token) VALUES (?,?,?,?)');
      for (const object of [visible, distant]) claim.run(board.id, object.id, read.get(board.id, object.id).created_revision, randomUUID());
    }
    const mutations = [];
    editor.on('websocket', socket => {
      socket.on('framesent', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (message.type === 'op' && message.op?.objectId === visible.id && message.op?.patch?.locked === false) mutations.push(message.op);
      });
    });
    await editor.goto(`/?board=${board.id}#object=${visible.id}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    const properties = await showObjectProperties(editor);
    await expect(properties.getByText('Déverrouillage ordinaire indisponible.', { exact: true })).toBeVisible();
    await expect(properties.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true })).toBeDisabled();
    await expect(button(editor, 'Déverrouiller la forme')).toHaveCount(0);
    await button(editor, 'Vérifier le verrou de la forme').click();
    await expect(properties.getByText('Déverrouillage ordinaire indisponible.', { exact: true })).toBeVisible();
    expect(mutations).toHaveLength(0);

    const commands = [];
    const distantPath = `${path}/object-lock/${distant.id}`;
    await owner.route(url => url.pathname === distantPath && url.searchParams.get('v3-release') === '1', async route => {
      if (route.request().method() !== 'PUT') return route.continue();
      commands.push(route.request().postDataJSON());
      if (commands.length === 1) {
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        await route.abort();
      } else await route.continue();
    });
    await owner.goto(`/?board=${board.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await openFacilitation(owner, 'Déverrouiller des objets');
    const workshop = owner.getByRole('dialog', { name: 'Déverrouiller des objets', exact: true });
    await workshop.getByText(label, { exact: true }).click();
    await expect(workshop.getByText('Hors des limites du canevas', { exact: true })).toBeVisible();
    await button(workshop, `Lever la protection de ${distant.text} · ${distant.x}, ${distant.y}`).click();
    const confirm = button(workshop, 'Confirmer le retrait');
    await expect(confirm).toBeFocused();
    await confirm.click();
    const retry = button(workshop, 'Reprendre le retrait');
    await expect(retry).toBeVisible();
    await slow(owner);
    await retry.click();
    await expect(button(workshop, 'Actualiser la liste')).toBeFocused();
    await slow(owner, false);
    await expect(workshop.getByText('Hors des limites du canevas', { exact: true })).toHaveCount(0);
    expect(commands).toHaveLength(2);
    expect(commands[0]).toEqual(commands[1]);
    expect(commands[0].mode).toBe('open');
    const after = await (await owner.request.get(path)).json();
    expect(after.objects.find(item => item.id === distant.id).locked).toBe(false);
    expect(after.revision).toBe(ownerState.revision + 1);
    await expect(workshop.getByRole('button', { name: 'Verrouiller pour l’animation', exact: true })).toHaveCount(0);

    await owner.goto(`/?board=${board.id}#object=${visible.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const ownerProperties = await showObjectProperties(owner);
    await expect(ownerProperties.getByText('Verrou d’animation actif.', { exact: true })).toBeVisible();
    await button(ownerProperties, 'Lever le verrou d’animation').click();
    await button(ownerProperties, 'Confirmer le déverrouillage').click();
    await expect.poll(async () => (await (await owner.request.get(path)).json()).objects.find(item => item.id === visible.id).locked).toBe(false);
    await expect(properties.getByText('Déverrouillage ordinaire indisponible.', { exact: true })).toHaveCount(0);
    // Une nouvelle protection passe par le verrou étendu : l’ancien contrat, en retrait seul, ne reçoit plus rien.
    await button(ownerProperties, 'Verrouiller pour l’animation').click();
    await button(ownerProperties, 'Confirmer le verrouillage').click();
    await expect(ownerProperties.getByText('Verrou d’animation actif.', { exact: true })).toBeVisible();
    await expect(properties.getByText('Déverrouillage ordinaire indisponible.', { exact: true })).toBeVisible();
    using db = new DatabaseSync(app.database.path);
    expect(db.prepare('SELECT count(*) AS claims FROM board_facilitator_locks').get().claims).toBe(0);
  } finally { await editorContext.close(); await ownerContext.close(); await app.close(); }
});

test('a standard V2 database shows no release-only management panel', async ({ page }) => {
  await registerByApi(page, 'Nora V2');
  const created = await page.request.post('/api/boards', { data: { name: 'Atelier V2' } });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await openFacilitation(page, 'Déverrouiller des objets');
  const workshop = page.getByRole('dialog', { name: 'Déverrouiller des objets', exact: true });
  await expect(workshop.getByRole('group', { name: 'Objets à déverrouiller', exact: true })).toBeVisible();
  await expect(workshop.getByText(label, { exact: true })).toHaveCount(0);
});
