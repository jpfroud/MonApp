import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, openBoardSearch, registerByApi, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const shapeActions = view => view.getByRole('group', { name: 'Ajouter une forme connectée', exact: true });

async function select(view, label) {
  const plan = await openBoardSearch(view, 'keyboard');
  const query = plan.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
  await query.fill(label);
  await query.press('Enter');
  await expect(plan.getByRole('navigation', { name: 'Résultats de recherche', exact: true })).toContainText('Résultat 1 sur 1');
  const properties = await showObjectProperties(view);
  await expect(properties.getByRole('heading', { name: 'Propriétés', exact: true })).toBeFocused();
  const connections = properties.locator('details:not([open]) > summary').filter({ hasText: /^Formes connectées$/u });
  if (await connections.isVisible()) await connections.press('Enter');
}

test('an editor extends a diagram from the keyboard and can undo the pair together', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const [, address] = await Promise.all([registerByApi(page, 'Alix Diagrammes'), registerByApi(reader, 'Camille Lecture')]);
    const source = { id: randomUUID(), type: 'ellipse', shape: 'ellipse', x: 0, y: 0, w: 118, h: 70, text: 'Point de départ' };
    const locked = { ...source, id: randomUUID(), x: -170, text: 'Point verrouillé', locked: true };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Formes connectées', objects: [source, locked] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = '/api/boards/' + board.id;
    await grantByApi(page, board.id, address, 'viewer');
    await Promise.all([page, reader].map(view => view.goto('/?board=' + board.id)));
    for (const view of [page, reader]) await expect(view.locator('#connection-status')).toContainText('En direct');

    const snapshot = async () => {
      const response = await reader.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    };
    await select(reader, 'Point de départ');
    await expect(shapeActions(reader)).toHaveCount(0);
    await page.bringToFront();
    await select(page, 'Point verrouillé');
    await expect(shapeActions(page)).toHaveCount(0);
    await select(page, 'Point de départ');
    const before = await snapshot();
    const down = button(shapeActions(page), 'En dessous');
    await down.focus();
    await expect(down).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 2);
    const state = await snapshot();
    const link = state.objects.find(object => object.type === 'connector');
    expect(link).toMatchObject({ fromId: source.id, lineAnchors: 'outline', lineEndArrow: 'arrow' });
    expect(state.objects.find(object => object.id === link.toId)).toMatchObject({ type: 'ellipse', x: 0, y: 150, w: 118, h: 70 });
    await expect(page.getByRole('spinbutton', { name: 'Position verticale', exact: true })).toHaveValue('150');
    await expect(down).toBeFocused();
    expect(state.objects).toHaveLength(4);

    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 4);
    expect((await snapshot()).objects).toEqual(before.objects);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 6);
    const restored = await snapshot();
    const restoredLink = restored.objects.find(object => object.type === 'connector');
    expect(restoredLink.fromId).toBe(source.id);
    expect(restoredLink.id).not.toBe(link.id);
    expect(restored.objects.find(object => object.id === restoredLink.toId)).toMatchObject({ type: 'ellipse', x: 0, y: 150, w: 118, h: 70 });
  } finally { await context.close(); }
});

test('undo skips an irretrievable connected pair and keeps a temporarily locked pair', async ({ page, browser, baseURL }) => {
  const peer = await browser.newContext({ baseURL });
  let live;
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const colleague = await peer.newPage();
    const [, address] = await Promise.all([registerByApi(page, 'Noa Historique'), registerByApi(colleague, 'Iris Concurrente')]);
    const source = { id: randomUUID(), type: 'ellipse', shape: 'ellipse', x: 0, y: 0, w: 118, h: 70, text: 'Début de chaîne' };
    const made = await page.request.post('/api/boards/import', { data: { name: 'Historique de formes connectées', objects: [source] } });
    expect(made.status()).toBe(201);
    const { board } = await made.json();
    const path = '/api/boards/' + board.id;
    await grantByApi(page, board.id, address, 'editor');
    const session = (await peer.cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
    expect(Boolean(session)).toBe(true);
    live = connectBoard(baseURL, board.id, session.name + '=' + session.value);
    await live.open;
    const initial = await live.next(frame => frame.type === 'snapshot');
    const change = async operation => {
      const op = { id: randomUUID(), ...operation };
      live.send({ type: 'op', draftScope: initial.draftScope, op });
      const result = await live.next(frame => frame.op?.id === op.id || frame.opId === op.id);
      expect(result.type).toBe('op');
      return result.revision;
    };
    const snapshot = async () => {
      const response = await colleague.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    };

    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.bringToFront();
    await select(page, source.text);
    const down = button(shapeActions(page), 'En dessous');
    await down.focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await snapshot()).revision).toBe(initial.revision + 2);
    const older = (await snapshot()).objects.find(object => object.type === 'connector');
    await expect(page.getByRole('spinbutton', { name: 'Position verticale', exact: true })).toHaveValue('150');
    await expect(down).toHaveAttribute('aria-disabled', 'false');
    await expect(down).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await snapshot()).revision).toBe(initial.revision + 4);
    const newest = (await snapshot()).objects.find(object => object.type === 'connector' && object.fromId === older.toId);
    expect(newest).toBeDefined();

    const undo = button(page, 'Annuler (Ctrl+Z)');
    const lockedRevision = await change({ kind: 'update', objectId: newest.toId, patch: { locked: true } });
    const locked = await snapshot();
    expect(locked.revision).toBe(lockedRevision);
    await undo.click();
    await expect(page.getByText('Un objet de la sélection est verrouillé.', { exact: true })).toBeVisible();
    expect(await snapshot()).toEqual(locked);
    await expect(undo).toBeEnabled();

    await change({ kind: 'update', objectId: newest.toId, patch: { locked: false } });
    const deletedRevision = await change({ kind: 'delete', objectId: newest.id });
    const afterPeer = await snapshot();
    expect(afterPeer.revision).toBe(deletedRevision);
    await undo.click();
    await expect(page.getByText('L’objet récupéré n’est plus présent dans sa version d’origine.', { exact: true })).toBeVisible();
    expect(await snapshot()).toEqual(afterPeer);

    await undo.click();
    await expect.poll(async () => (await snapshot()).revision).toBe(deletedRevision + 2);
    expect((await snapshot()).objects.map(object => object.id)).toEqual([source.id, newest.toId]);
    await expect(undo).toBeDisabled();
  } finally {
    try { await live?.close(); }
    finally { await peer.close(); }
  }
});
