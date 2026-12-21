import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const creationType = 'op-batch-connected-shape';
const deleteType = 'op-batch-delete';

test.use({ serviceWorkers: 'block' });

test('a connected shape resumes its original guarded batch after disconnect and keeps undo and redo', async ({ page: observer, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const editor = await context.newPage();
    const [, address] = await Promise.all([registerByApi(observer, 'Alix Propriétaire'), registerByApi(editor, 'Camille Édition')]);
    const identity = await editor.request.get('/api/auth/me');
    expect(identity.status()).toBe(200);
    const { user: actor } = await identity.json();
    const source = { id: randomUUID(), type: 'ellipse', shape: 'ellipse', x: 0, y: 0, w: 118, h: 70, text: 'Point de départ' };
    const seeded = await observer.request.post('/api/boards/import', {
      data: { name: 'Forme connectée à confirmer', objects: [source] },
    });
    expect(seeded.status()).toBe(201);
    const { board } = await seeded.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(observer, board.id, address, 'editor');

    async function read() {
      const response = await observer.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    }
    const before = await read();
    expect(before.objects.map(object => object.id)).toEqual([source.id]);

    const observed = [];
    await observer.routeWebSocket(url => url.pathname === path + '/live', downstream => {
      const upstream = downstream.connectToServer();
      upstream.onMessage(wire => {
        const message = JSON.parse(String(wire));
        if (message.type === 'ops') observed.push(message.operations);
        downstream.send(wire);
      });
    });

    const writes = [];
    const snapshots = [];
    const acknowledgements = [];
    let firstSocket;
    let connectionCount = 0;
    let withheld;
    await editor.routeWebSocket(url => url.pathname === path + '/live', downstream => {
      const connection = ++connectionCount;
      if (connection === 1) firstSocket = downstream;
      const upstream = downstream.connectToServer();
      downstream.onMessage(wire => {
        const message = JSON.parse(String(wire));
        if (message.type === creationType || message.type === deleteType) writes.push({ connection, message });
        upstream.send(wire);
      });
      upstream.onMessage(wire => {
        const message = JSON.parse(String(wire));
        if (message.type === 'snapshot') {
          snapshots.push({ connection, scope: message.draftScope, revision: message.revision, role: message.board.role });
        }
        const original = writes[0]?.message;
        // A fresh batch is acknowledged through its own ops broadcast. Explicit ACKs belong to replay.
        if (connection === 1 && !withheld && original && message.type === 'ops'
          && message.operations.length === original.operations.length
          && message.operations.every(({ op }, index) => op.id === original.operations[index].id)) {
          withheld = message.operations;
          return;
        }
        if (message.type === 'ack' && original?.operations.some(operation => operation.id === message.opId)) {
          acknowledgements.push({ connection, opId: message.opId, revision: message.revision });
        }
        downstream.send(wire);
      });
    });

    await Promise.all([observer, editor].map(view => view.goto(`/?board=${board.id}`)));
    for (const view of [observer, editor]) await expect(view.locator('#connection-status')).toContainText('En direct');
    expect(snapshots).toHaveLength(1);
    const [{ scope }] = snapshots;
    expect(scope).toBeTruthy();
    expect(snapshots[0]).toMatchObject({ connection: 1, revision: before.revision, role: 'editor' });

    await button(editor, 'Rechercher').press('Enter');
    const plan = editor.getByRole('complementary', { name: 'Plan du tableau', exact: true });
    await plan.getByRole('button').filter({ hasText: source.text }).press('Enter');
    const properties = editor.getByRole('complementary', { name: 'Propriétés', exact: true });
    const text = properties.getByRole('textbox', { name: 'Texte', exact: true });
    await expect(text).toHaveValue(source.text);
    await properties.locator('summary').filter({ hasText: /^Formes connectées$/u }).press('Enter');
    const directions = editor.getByRole('group', { name: 'Ajouter une forme connectée', exact: true });
    const undo = button(editor, 'Annuler (Ctrl+Z)');
    const redo = button(editor, 'Rétablir (Ctrl+Maj+Z)');
    await button(directions, 'En dessous').press('Enter');

    await expect.poll(() => withheld?.length ?? 0).toBe(2);
    await expect.poll(() => observed).toHaveLength(1);
    expect(writes).toHaveLength(1);
    const first = writes[0].message;
    expect(first).toMatchObject({
      type: creationType,
      draftScope: scope,
      connectedShape: { sourceId: source.id, sourceRevision: before.revision, direction: 'down' },
    });
    const [shapeOperation, linkOperation] = first.operations;
    const shape = shapeOperation.object;
    const link = linkOperation.object;
    expect(shapeOperation).toMatchObject({ kind: 'create', object: { type: 'ellipse', x: 0, y: 150, w: 118, h: 70 } });
    expect(linkOperation).toMatchObject({ kind: 'create', object: {
      type: 'connector', fromId: source.id, toId: shape.id, lineAnchors: 'outline', lineEndArrow: 'arrow',
    } });
    expect(observed[0].map(({ op, revision, userId }) => ({ opId: op.id, objectId: op.object.id, revision, userId }))).toEqual([
      { opId: shapeOperation.id, objectId: shape.id, revision: before.revision + 1, userId: actor.id },
      { opId: linkOperation.id, objectId: link.id, revision: before.revision + 2, userId: actor.id },
    ]);
    const committed = await read();
    expect(committed.revision).toBe(before.revision + 2);
    expect(committed.objects.map(object => object.id)).toEqual([source.id, shape.id, link.id]);
    await expect(text).toHaveValue(source.text);
    await expect(undo).toBeDisabled();

    await firstSocket.close({ code: 4001, reason: 'Lien de recette interrompu' });
    await expect.poll(() => snapshots).toHaveLength(2);
    expect(snapshots[1]).toEqual({ connection: 2, scope, revision: committed.revision, role: 'editor' });
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => acknowledgements).toEqual([
      { connection: 2, opId: shapeOperation.id, revision: before.revision + 1 },
      { connection: 2, opId: linkOperation.id, revision: before.revision + 2 },
    ]);
    expect(writes).toEqual([{ connection: 1, message: first }, { connection: 2, message: first }]);
    expect(await read()).toEqual(committed);
    expect(observed).toHaveLength(1);
    // The properties now belong to the new unlabeled shape. The old button may have been remounted.
    await expect(text).toHaveValue('');
    await expect(undo).toBeEnabled();

    await undo.click();
    await expect.poll(() => observed).toHaveLength(2);
    expect(observed[1].map(({ op, revision }) => ({ objectId: op.objectId, revision }))).toEqual([
      { objectId: link.id, revision: before.revision + 3 },
      { objectId: shape.id, revision: before.revision + 4 },
    ]);
    expect(writes[2]).toMatchObject({ connection: 2, message: { type: deleteType, draftScope: scope, operations: [
      { kind: 'delete', objectId: link.id, expectedCreatedRevision: before.revision + 2 },
      { kind: 'delete', objectId: shape.id, expectedCreatedRevision: before.revision + 1 },
    ] } });
    expect(await read()).toEqual({ revision: before.revision + 4, objects: before.objects });
    await expect(redo).toBeEnabled();

    await redo.click();
    await expect.poll(() => observed).toHaveLength(3);
    await expect(undo).toBeEnabled();
    await expect(redo).toBeDisabled();
    expect(writes).toHaveLength(4);
    const { message: redone } = writes[3];
    expect(writes[3]).toMatchObject({ connection: 2, message: {
      type: creationType,
      draftScope: scope,
      connectedShape: { sourceId: source.id, direction: 'down' },
    } });
    expect(redone.id).not.toBe(first.id);
    expect(redone.operations).toHaveLength(2);
    const [newShape, newLink] = redone.operations.map(operation => operation.object);
    expect(newShape.id).not.toBe(shape.id);
    expect(newLink.id).not.toBe(link.id);
    expect(newShape).toMatchObject({ type: 'ellipse', x: 0, y: 150, w: 118, h: 70 });
    expect(newLink).toMatchObject({ fromId: source.id, toId: newShape.id, lineAnchors: 'outline', lineEndArrow: 'arrow' });
    expect(observed[2].map(({ op, revision }) => ({ objectId: op.object.id, revision }))).toEqual([
      { objectId: newShape.id, revision: before.revision + 5 },
      { objectId: newLink.id, revision: before.revision + 6 },
    ]);
    const restored = await read();
    expect(restored.revision).toBe(before.revision + 6);
    expect(restored.objects.map(object => object.id)).toEqual([source.id, newShape.id, newLink.id]);
    expect(connectionCount).toBe(2);
  } finally { await context.close(); }
});
