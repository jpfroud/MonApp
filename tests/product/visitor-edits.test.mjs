import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { newFrameStyle } from '../../server/frame-appearance.mjs';
import { visitorEditLimit } from '../../server/visitor-board-edits.mjs';
import { accepted, create, pick, pixel, sticky, visitorServer, visitorWorkshop as workshop } from '../support/visitor-guests.mjs';

test('a guest gesture on several objects is written once, replayed once, undone and redone as a whole', async t => {
  const { guest, scene, current, server, link } = await workshop(t);
  const [note, shape] = [sticky(0, 0), { id: randomUUID(), type: 'rect', x: 300, y: 0, w: 200, h: 120, text: '', fill: '#ffffff', stroke: '#223344', strokeWidth: 2 }];
  const connector = { id: randomUUID(), type: 'connector', x: 160, y: 80, w: 140, h: 20, fromId: note.id, toId: shape.id, color: '#223344' };
  const operationId = randomUUID();
  const before = (await scene()).revision;
  // Le connecteur est donné en premier : le serveur écrit d’abord ses extrémités.
  const created = await accepted(guest.edit([create(connector), create(note), create(shape)], operationId));
  assert.equal(created.revision, before + 3);
  assert.deepEqual(created.objects.map(([id]) => id), [note.id, shape.id, connector.id]);
  assert.deepEqual(await accepted(guest.edit([create(connector), create(note), create(shape)], operationId)), { ...created, duplicate: true });
  assert.equal((await scene()).revision, before + 3);
  assert.equal((await guest.edit([create(sticky(0, 400))], operationId)).data.code, 'visitor_operation_conflict');

  const generations = new Map(created.objects);
  const moved = await accepted(guest.edit([note, shape].map(object => ({ kind: 'update', objectId: object.id, createdRevision: generations.get(object.id),
    expected: { x: object.x, y: object.y }, patch: { x: object.x + 50, y: object.y + 60 } }))));
  assert.deepEqual(pick(await current(note.id), ['x', 'y']), { x: 50, y: 60 });
  assert.deepEqual((await guest.read()).contribution.edits.history, moved.history);
  assert.equal(moved.history.redo, null);

  const undone = await accepted(guest.history('undo', moved.history.undo));
  assert.deepEqual([pick(await current(note.id), ['x', 'y']), pick(await current(shape.id), ['x', 'y'])], [{ x: 0, y: 0 }, { x: 300, y: 0 }]);
  const emptied = await accepted(guest.history('undo', undone.history.undo));
  assert.deepEqual((await scene()).objects, []);
  assert.equal(emptied.history.undo, null);
  const restored = await accepted(guest.history('redo', emptied.history.redo));
  assert.equal((await scene()).objects.length, 3);
  await accepted(guest.history('redo', restored.history.redo));
  assert.deepEqual(pick(await current(shape.id), ['x', 'y']), { x: 350, y: 60 });

  // La pile d’un invité reste la sienne.
  const peer = await server.guest(link);
  assert.deepEqual((await peer.read()).contribution.edits.history, { undo: null, redo: null });
  assert.equal((await peer.history('undo', moved.history.undo)).data.code, 'visitor_history_conflict');
});

test('a deleted guest selection comes back intact, and a change made by someone else is never overwritten', async t => {
  const zone = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 640, h: 400, text: 'Idées' };
  const inside = sticky(40, 60, { frameParentId: zone.id, tags: ['À revoir'] });
  const { guest, scene, current, server, link, update } = await workshop(t, [zone, inside]);
  const original = [await current(zone.id), await current(inside.id)];
  const removal = async () => Promise.all([zone, inside].map(async object => ({ kind: 'delete', objectId: object.id, createdRevision: await guest.generation(object.id) })));
  const removed = await accepted(guest.edit(await removal()));
  assert.deepEqual((await scene()).objects, []);
  await accepted(guest.history('undo', removed.history.undo));
  assert.deepEqual([await current(zone.id), await current(inside.id)], original);

  const mine = await accepted(guest.edit([await update(inside, { color: '#8ce99a' })]));
  const peer = await server.guest(link);
  await accepted(peer.edit([{ kind: 'update', objectId: inside.id, createdRevision: await peer.generation(inside.id),
    expected: { color: '#8ce99a' }, patch: { color: '#74c0fc' } }]));
  assert.equal((await guest.history('undo', mine.history.undo)).data.code, 'visitor_history_conflict');
  assert.equal((await current(inside.id)).color, '#74c0fc');
  // Le geste impossible à reprendre quitte la pile : le précédent reste accessible.
  assert.notEqual((await guest.read()).contribution.edits.history.undo, mine.history.undo);
});

test('an object that sticks out of its area returns into it when a guest undoes its deletion, alone or with the area', async t => {
  const zone = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 640, h: 400, text: 'Idées' };
  const over = sticky(600, 60, { frameParentId: zone.id });
  const { guest, current } = await workshop(t, [zone, over]);
  const original = await current(over.id);
  assert.ok(original.x + original.w > zone.w && original.frameParentId === zone.id);
  for (const gone of [[over], [zone, over]]) {
    const removed = await accepted(guest.edit(await Promise.all(gone.map(async ({ id }) => ({ kind: 'delete', objectId: id, createdRevision: await guest.generation(id) })))));
    await accepted(guest.history('undo', removed.history.undo));
    assert.deepEqual(await current(over.id), original);
  }
});

test('an object enters the area that contains it, leaves it, and an area moves only with its whole content', async t => {
  const zone = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 640, h: 400, text: 'Idées' };
  const { guest, current, update } = await workshop(t, [zone]);
  const inside = sticky(40, 60, { frameParentId: zone.id });
  const outside = sticky(900, 60, { frameParentId: zone.id });
  await accepted(guest.edit([create(inside), create(outside)]));
  assert.equal((await current(inside.id)).frameParentId, zone.id);
  // Le navigateur propose, le serveur vérifie : hors de la zone, le rattachement est ignoré.
  assert.equal((await current(outside.id)).frameParentId ?? null, null);

  await accepted(guest.edit([await update(outside, { x: 300, y: 80 }, { frameParentId: zone.id })]));
  assert.equal((await current(outside.id)).frameParentId, zone.id);
  const left = await accepted(guest.edit([await update(outside, { x: 900, y: 80 })]));
  assert.equal((await current(outside.id)).frameParentId, null);
  await accepted(guest.history('undo', left.history.undo));
  assert.equal((await current(outside.id)).frameParentId, zone.id);

  assert.equal((await guest.edit([await update(zone, { x: 100, y: 50 })])).data.code, 'frame_move_incomplete');
  const shifted = await accepted(guest.edit([await update(zone, { x: 100, y: 50 }), await update(inside, { x: 140, y: 110 }), await update(outside, { x: 400, y: 130 })]));
  assert.deepEqual(pick(await current(inside.id), ['x', 'y', 'frameParentId']), { x: 140, y: 110, frameParentId: zone.id });
  await accepted(guest.history('undo', shifted.history.undo));
  assert.deepEqual([pick(await current(zone.id), ['x', 'y']), pick(await current(inside.id), ['x', 'y', 'frameParentId'])],
    [{ x: 0, y: 0 }, { x: 40, y: 60, frameParentId: zone.id }]);

  // Une zone posée autour d’un objet le prend dans le même geste, et le rend quand on annule.
  const free = sticky(1200, 100);
  await accepted(guest.edit([create(free)]));
  const around = { id: randomUUID(), type: 'frame', x: 1100, y: 0, w: 560, h: 340, text: 'Zone', ...newFrameStyle };
  const placed = await accepted(guest.edit([create(around), await update(free, { x: 1200, y: 100 }, { frameParentId: around.id })]));
  assert.equal((await current(free.id)).frameParentId, around.id);
  assert.deepEqual(pick(await current(around.id), Object.keys(newFrameStyle)), newFrameStyle);
  await accepted(guest.history('undo', placed.history.undo));
  assert.deepEqual([(await current(free.id)).frameParentId ?? null, await current(around.id)], [null, undefined]);
});

test('the server refuses every guest edit outside its closed list, one reason at a time', async t => {
  const note = sticky(0, 0);
  const image = { id: randomUUID(), type: 'image', x: 0, y: 300, w: 72, h: 72, text: '', url: pixel };
  const pen = { id: randomUUID(), type: 'pen', x: 0, y: 500, w: 10, h: 10, color: '#223344', strokeWidth: 2.5, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] };
  const card = { id: randomUUID(), type: 'card', x: 300, y: 0, w: 200, h: 120, text: 'Tâche' };
  const locked = sticky(600, 0, { locked: true });
  const { guest, scene, server, link, update, owner, boardId } = await workshop(t, [note, image, pen, card, locked]);
  const generation = await guest.generation(note.id);
  assert.equal(await guest.generation(card.id), undefined);
  assert.equal(await guest.generation(locked.id), undefined);
  const all = new Map((await server.call(`/api/boards/${boardId}`, owner)).data.objects.map(object => [object.id, object]));
  assert.equal(all.size, 5);
  const { revision } = await scene();
  const change = (patch, expected = pick(note, Object.keys(patch))) => ({ kind: 'update', objectId: note.id, createdRevision: generation, expected, patch });
  const refusals = [
    ['type réservé aux membres', [create({ id: randomUUID(), type: 'card', x: 0, y: 0, w: 200, h: 120, text: 'Tâche' })], 403, 'visitor_edit_refused'],
    ['document', [create({ id: randomUUID(), type: 'document', x: 0, y: 0, w: 200, h: 120, text: '' })], 403, 'visitor_edit_refused'],
    ['verrou à la création', [create(sticky(0, 0, { locked: true }))], 403, 'visitor_edit_refused'],
    ['lien à la création', [create(sticky(0, 0, { linkUrl: 'https://links.example.test/' }))], 403, 'visitor_edit_refused'],
    ['image distante', [create({ ...image, id: randomUUID(), url: 'https://links.example.test/image.png' })], 400],
    ['image sans fichier', [create({ ...image, id: randomUUID(), url: undefined })], 400],
    ['verrou', [change({ locked: true })], 403, 'visitor_edit_refused'],
    ['lien', [change({ linkUrl: 'https://links.example.test/' })], 403, 'visitor_edit_refused'],
    ['groupe', [change({ groupId: randomUUID() })], 403, 'visitor_edit_refused'],
    ['zone écrite directement', [change({ frameParentId: randomUUID() })], 403, 'visitor_edit_refused'],
    ['fichier d’une image', [{ ...await update(image, { x: 1 }), expected: { url: pixel }, patch: { url: pixel } }], 403, 'visitor_edit_refused'],
    ['tracé existant', [{ ...await update(pen, { x: 1 }), expected: { points: pen.points }, patch: { points: [{ x: 0, y: 0 }] } }], 403, 'visitor_edit_refused'],
    ...['tags', 'stroke', 'strokeWidth', 'shape'].map(field => [`${field} d’un post-it, option V13 désactivée`,
      [change({ [field]: { tags: ['Idée'], stroke: '#223344', strokeWidth: 4, shape: 'ellipse' }[field] })], 403, 'visitor_edit_refused']),
    ['valeur déjà changée', [change({ color: '#74c0fc' }, { color: '#000000' })], 409, 'visitor_edit_changed'],
    ['objet remplacé', [{ ...change({ x: 9 }), createdRevision: generation + 1 }], 409],
    ['objet absent', [{ ...change({ x: 9 }), objectId: randomUUID() }], 404, 'visitor_edit_unavailable'],
    ['objet verrouillé', [{ kind: 'update', objectId: locked.id, createdRevision: -1, expected: { x: 600 }, patch: { x: 9 } }], 409, 'object_locked'],
    ['carte existante', [{ kind: 'delete', objectId: card.id, createdRevision: -2 }], 409, 'visitor_edit_protected'],
    ['identifiant déjà pris', [create(sticky(0, 0, { id: note.id }))], 409],
    ['extrémité absente', [create({ id: randomUUID(), type: 'connector', x: 0, y: 0, w: 10, h: 10, fromId: note.id, toId: randomUUID() })], 404, 'visitor_connector_anchor_unavailable'],
    ['champ sans état attendu', [{ ...change({ x: 9 }), expected: {} }], 400],
    ['champ inconnu', [change({ payload: 1 })], 400],
    ['objet visé deux fois', [change({ x: 9 }), change({ y: 9 })], 400],
    ['geste vide', [], 400],
    ['geste trop long', Array.from({ length: visitorEditLimit + 1 }, (_, index) => create(sticky(index * 200, 0))), 400],
    ['une seule erreur suffit', [create(sticky(0, 900)), change({ locked: true })], 403, 'visitor_edit_refused'],
  ];
  for (const [label, operations, status, code] of refusals) {
    const response = await guest.edit(operations);
    assert.equal(response.status, status, `${label} : ${JSON.stringify(response.data)}`);
    if (code) assert.equal(response.data.code, code, label);
  }
  const command = { id: randomUUID(), kind: 'edit', operations: [change({ color: '#74c0fc' })] };
  const denied = async (label, response, status) => assert.equal((await response).status, status, label);
  await denied('protocole non annoncé', guest.post(command, { 'X-Canevif-Visitor-Edits': undefined }), 400);
  await denied('autre portée', guest.post(command, { 'X-Canevif-Visit-Scope': 'a'.repeat(64) }), 401);
  await denied('autre lien', guest.post(command, { 'X-Canevif-Visit': randomUUID() }), 401);
  await denied('session absente', server.call('/api/visitors/notes', { method: 'POST', body: command, headers: guest.headers }), 401);
  await denied('envoi trop volumineux', guest.edit([create(sticky(0, 0, { text: 'a'.repeat(1100 * 1024) }))]), 413);
  await denied('annulation inconnue', guest.history('undo', randomUUID()), 409);
  assert.equal((await scene()).revision, revision, 'aucun refus n’écrit sur le tableau');
  await accepted(guest.post(command));
  assert.ok(link);
});

test('a guest stroke joins a group made only of free strokes, and nothing else enters a group already on the board', async t => {
  const pen = (y, extra) => ({ id: randomUUID(), type: 'pen', x: 0, y, w: 10, h: 10, color: '#223344', strokeWidth: 2.5, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }], ...extra });
  const [free, mixed, held] = [randomUUID(), randomUUID(), randomUUID()];
  const { guest, current } = await workshop(t, [pen(0, { groupId: free }), pen(100, { groupId: mixed }), sticky(300, 100, { groupId: mixed }),
    pen(400, { groupId: held }), pen(420, { groupId: held, locked: true })]);
  const groupOf = async object => { await accepted(guest.edit([create(object)])); return (await current(object.id)).groupId ?? null; };
  assert.equal(await groupOf(pen(20, { groupId: free })), free);
  assert.equal(await groupOf(sticky(600, 0, { groupId: free })), null);
  assert.equal(await groupOf(pen(120, { groupId: mixed })), null);
  assert.equal(await groupOf(pen(440, { groupId: held })), null);
});

test('a read-only link, a closed tool, a private round, a lock and a tile stop guest edits on the server', async t => {
  const [note, tiled, held, source] = [sticky(0, 0), sticky(0, 400), sticky(600, 0), sticky(0, 900)];
  const { guest, scene, server, owner, boardId, update } = await workshop(t, [note, tiled, held, source]);
  const path = `/api/boards/${boardId}`;
  const { draftScope } = await scene();
  const member = (suffix, method, body) => accepted(server.call(path + suffix, { ...owner, method, body }).then(response => ({ ...response, status: response.status === 201 ? 200 : response.status })));
  const refused = async (operations, code, label) => {
    const { revision } = await scene();
    const response = await guest.edit(operations);
    assert.equal(response.data.code, code, `${label} : ${JSON.stringify(response.data)}`);
    assert.equal((await scene()).revision, revision, label);
  };

  await member('/workshop/tools?shapeTools=1', 'PATCH', { active: true, images: false, drawing: false, shapes: false, expectedVersion: 0, draftScope });
  assert.deepEqual((await guest.read()).contribution.hiddenTools, ['shapes', 'icons', 'images', 'mindMaps', 'drawing']);
  const shape = { id: randomUUID(), type: 'ellipse', x: 0, y: 0, w: 100, h: 100, text: '' };
  await refused([create(shape)], 'workshop_tool_restricted', 'formes coupées');
  await refused([create({ id: randomUUID(), type: 'image', x: 0, y: 0, w: 72, h: 72, text: '', url: pixel })], 'workshop_tool_restricted', 'images coupées');
  await refused([create({ id: randomUUID(), type: 'pen', x: 0, y: 0, w: 10, h: 10, color: '#223344', strokeWidth: 2.5, points: [{ x: 0, y: 0 }] })],
    'workshop_tool_restricted', 'dessin coupé');
  await accepted(guest.edit([create(sticky(0, 1400))]));
  await member('/workshop/tools?shapeTools=1', 'PATCH', { active: false, images: true, drawing: true, shapes: true, expectedVersion: 1, draftScope });
  await accepted(guest.edit([create(shape)]));

  const { data: lock } = await server.call(`${path}/object-lock/${held.id}`, owner);
  const heldMove = await update(held, { x: 620 });
  await member(`/object-lock/${held.id}`, 'PUT', { operationId: randomUUID(), draftScope, expectedGeneration: lock.generation, expectedToken: null, mode: 'facilitator' });
  assert.equal(await guest.generation(held.id), undefined);
  await refused([heldMove], 'object_locked', 'verrou d’animateur');

  await member('/synced-copies', 'POST', { id: randomUUID(), sourceBoardId: boardId, sourceObjectId: source.id, draftScope, x: 900, y: 900 });
  const copy = (await scene()).objects.find(object => object.x === 900 && object.y === 900);
  assert.equal(await guest.generation(copy.id), undefined);
  await refused([{ kind: 'delete', objectId: source.id, createdRevision: await guest.generation(source.id) }], 'visitor_edit_referenced', 'source d’une copie liée');

  const { x, y, w, h } = tiled;
  const tileMove = await update(tiled, { x: 40 });
  const areaId = randomUUID();
  await member('/grid-areas', 'POST', { id: randomUUID(), draftScope, observedRevision: (await scene()).revision,
    areas: [{ id: areaId, expected: null, next: { x: 300, y: 400, w: 320, text: 'Classées', noteIds: [tiled.id] } }],
    notes: [{ id: tiled.id, expected: { x, y, w, h, parentId: null } }] });
  await refused([{ ...tileMove, expected: { x: (await scene()).objects.find(({ id }) => id === tiled.id).x } }], 'grid_area_managed', 'case d’un tableau');

  const bounds = await server.call(`${path}/appearance/canvas-bounds`, { ...owner, method: 'PATCH', body: { expectedVersion: 0, draftScope, bounds: { width: 4000, height: 4000 } } });
  assert.equal(bounds.status, 200);
  await refused([create(sticky(1950, 0))], 'visitor_edit_bounds', 'création hors du canevas');
  await refused([await update(note, { x: 1950 })], 'visitor_edit_bounds', 'déplacement hors du canevas');

  await member('/private-workshop', 'POST', { action: 'start', anonymous: false, allowOthersToClose: false });
  await refused([create(sticky(0, 0))], 'visitor_private_workshop', 'atelier privé');
});

test('a read-only guest and a guest whose link is replaced keep no edit right', async t => {
  const server = await visitorServer(t);
  const owner = await server.account('Membre de recette');
  const boardId = await server.board(owner, 'Lecture seule', [sticky(0, 0)]);
  const reading = await server.link(owner, boardId, null);
  const reader = await server.guest(reading, { contributes: false });
  const revoke = async ({ id }) => assert.equal((await server.call(`/api/boards/${boardId}/visitor-link/${id}`, { ...owner, method: 'DELETE' })).status, 200);
  assert.equal((await reader.read()).contribution, undefined);
  assert.equal((await reader.edit([create(sticky(0, 0))])).data.code, 'visitor_read_only');
  await revoke(reading);
  assert.equal((await reader.edit([create(sticky(0, 0))])).data.code, 'visitor_access_unavailable');
  const contributing = await server.link(owner, boardId);
  const writer = await server.guest(contributing);
  await accepted(writer.edit([create(sticky(0, 300))]));
  await revoke(contributing);
  assert.equal((await writer.edit([create(sticky(0, 600))])).data.code, 'visitor_access_unavailable');
  assert.equal((await server.scene(owner, boardId)).objects.length, 2);
});

test('the V13 option alone opens the appearance of an existing sticky, with the same undo', async t => {
  const note = sticky(0, 0);
  const { guest, current, update } = await workshop(t, [note], { v13Styles: true });
  assert.equal((await guest.read()).contribution.edits.appearance, true);
  const styled = await accepted(guest.edit([await update(note, { tags: ['À revoir'], stroke: '#223344', strokeWidth: 4, shape: 'ellipse' })]));
  assert.deepEqual(pick(await current(note.id), ['tags', 'stroke', 'strokeWidth', 'shape']), { tags: ['À revoir'], stroke: '#223344', strokeWidth: 4, shape: 'ellipse' });
  await accepted(guest.history('undo', styled.history.undo));
  assert.deepEqual(await current(note.id), note);
});

test('a mind map is created, removed and given back whole, whatever the order in which the guest sends its branches', async t => {
  const node = (text, x, mindMapParentId) => ({ id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', text, x, y: 0, w: 176, h: 56, mindMapParentId });
  const root = node('Projet', 0, null);
  const branch = node('Étape', 260, root.id);
  const leaf = node('Détail', 520, branch.id);
  const { guest, scene } = await workshop(t);
  const map = [leaf, branch, root];
  const sorted = objects => objects.toSorted((a, b) => a.id.localeCompare(b.id));
  const created = await accepted(guest.edit(map.map(create)));
  const original = sorted((await scene()).objects);
  assert.deepEqual(original.map(({ id, mindMapParentId }) => [id, mindMapParentId]), sorted(map).map(({ id, mindMapParentId }) => [id, mindMapParentId]));
  await accepted(guest.history('undo', created.history.undo));
  assert.deepEqual((await scene()).objects, []);
  await accepted(guest.history('redo', (await guest.read()).contribution.edits.history.redo));
  assert.deepEqual(sorted((await scene()).objects), original);

  for (const order of [[root, branch, leaf], [leaf, root, branch]]) {
    const operations = await Promise.all(order.map(async ({ id }) => ({ kind: 'delete', objectId: id, createdRevision: await guest.generation(id) })));
    const removed = await accepted(guest.edit(operations));
    assert.deepEqual((await scene()).objects, []);
    const back = await accepted(guest.history('undo', removed.history.undo));
    assert.deepEqual(sorted((await scene()).objects), original);
    const again = await accepted(guest.history('redo', back.history.redo));
    assert.deepEqual((await scene()).objects, []);
    await accepted(guest.history('undo', again.history.undo));
    assert.deepEqual(sorted((await scene()).objects), original);
  }
  // Comme pour un membre, un nœud supprimé seul laisse ses branches sur le tableau ; l’annuler les raccroche.
  const alone = await accepted(guest.edit([{ kind: 'delete', objectId: root.id, createdRevision: await guest.generation(root.id) }]));
  assert.deepEqual(sorted((await scene()).objects), original.filter(({ id }) => id !== root.id));
  await accepted(guest.history('undo', alone.history.undo));
  assert.deepEqual(sorted((await scene()).objects), original);
});

test('a guest removes nothing that a comment or another object still needs', async t => {
  const [first, second] = [sticky(0, 0), sticky(400, 0)];
  const link = { id: randomUUID(), type: 'connector', x: 160, y: 80, w: 240, h: 0, fromId: first.id, toId: second.id };
  const { guest, scene, current, server, owner, boardId } = await workshop(t, [first, second, link]);
  const remove = async id => ({ kind: 'delete', objectId: id, createdRevision: await guest.generation(id) });
  assert.equal((await guest.edit([await remove(first.id)])).data.code, 'visitor_edit_referenced');
  // Supprimé avec son connecteur, l’objet n’est plus attendu par personne.
  const removed = await accepted(guest.edit([await remove(first.id), await remove(link.id)]));
  assert.deepEqual((await scene()).objects.map(({ id }) => id), [second.id]);
  await accepted(guest.history('undo', removed.history.undo));
  assert.deepEqual(await current(link.id), link);

  const comment = await server.call(`/api/boards/${boardId}/comments`, { ...owner, method: 'POST', body: { text: 'À garder', objectId: second.id, x: 400, y: 0 } });
  assert.equal(comment.status, 201, JSON.stringify(comment.data));
  const refused = await guest.edit([await remove(second.id), await remove(link.id)]);
  assert.equal(refused.data.code, 'visitor_edit_referenced');
  assert.equal((await scene()).objects.length, 3);
});

test('members receive a guest gesture in one batch and other guests read it without a new visit', async t => {
  const note = sticky(0, 0);
  const { guest, server, owner, boardId, link, update } = await workshop(t, [note]);
  const ws = server.socket(`/api/boards/${boardId}/live`, owner.cookie);
  t.after(() => ws.close());
  const messages = [];
  const waiting = [];
  ws.on('message', raw => {
    const message = JSON.parse(raw.toString());
    messages.push(message);
    for (const wait of [...waiting]) if (wait.accepts(message)) { waiting.splice(waiting.indexOf(wait), 1); wait.resolve(message); }
  });
  const next = accepts => {
    const found = messages.find(accepts);
    return found ? Promise.resolve(found) : new Promise(resolve => waiting.push({ accepts, resolve }));
  };
  await next(({ type }) => type === 'snapshot');
  const added = sticky(300, 0);
  const written = await accepted(guest.edit([await update(note, { color: '#8ce99a' }), create(added)]));
  const batch = await next(({ type, operations }) => type === 'ops' && operations.some(({ op }) => op.object?.id === added.id));
  assert.equal(batch.operations.length, 2);
  assert.equal(batch.operations.at(-1).revision, written.revision);
  assert.equal(JSON.stringify(batch).includes('visitorGesture'), false);
  // Un champ retiré demande une relecture : aucun membre ne garde l’ancienne valeur.
  const snapshots = messages.filter(({ type }) => type === 'snapshot').length;
  await accepted(guest.edit([await update(added, { fontSize: 40 })]));
  await accepted(guest.edit([await update(added, { fontSize: null })]));
  const refreshed = await next(message => message.type === 'snapshot' && messages.indexOf(message) >= snapshots && message.revision === written.revision + 2);
  assert.equal(Object.hasOwn(refreshed.objects.find(({ id }) => id === added.id), 'fontSize'), false);
  const peer = await server.guest(link);
  assert.equal((await peer.read()).objects.length, 2);
});

test('contributions made with the earlier commands stay on the same undo stack', async t => {
  const { guest, current, update } = await workshop(t);
  const note = sticky(0, 0);
  const { w, h, ...legacy } = note;
  const first = await accepted(guest.post({ id: randomUUID(), kind: 'create', object: { ...legacy, w, h, text: 'Avant la mise à jour' } }));
  const earlier = await accepted(guest.post({ id: randomUUID(), kind: 'update', objectId: note.id, expectedCreatedRevision: first.createdRevision,
    expected: { x: 0, y: 0 }, patch: { x: 80, y: 0 } }));
  assert.equal((await guest.read()).contribution.edits.history.undo, earlier.operationId);
  const recolored = await accepted(guest.edit([await update(note, { color: '#8ce99a' })]));
  const back = await accepted(guest.history('undo', recolored.history.undo));
  assert.equal(back.history.undo, earlier.operationId);
  const moved = await accepted(guest.history('undo', back.history.undo));
  assert.deepEqual(pick(await current(note.id), ['x', 'color']), { x: 0, color: '#ffe066' });
  assert.equal(moved.history.undo, first.operationId);
  const redone = await accepted(guest.history('redo', moved.history.redo));
  await accepted(guest.history('redo', redone.history.redo));
  assert.deepEqual(pick(await current(note.id), ['x', 'color']), { x: 80, color: '#8ce99a' });
});

test('a guest writes text and its format together, and never moves or reveals a link', async t => {
  const note = sticky(0, 0, { text: 'Avant' });
  const { guest, current, scene, server, owner, boardId } = await workshop(t, [note]);
  const generation = await guest.generation(note.id);
  const bold = text => ({ version: 1, label: { basis: text, runs: [{ start: 0, end: text.length, bold: true }] } });
  const write = (expected, text, format) => guest.edit([{ kind: 'text', objectId: note.id, createdRevision: generation, expected, text, format }]);
  const shown = async () => (await guest.read()).textFormats?.find(({ objectId }) => objectId === note.id)?.format ?? null;
  const written = await accepted(write({ text: 'Avant', format: null }, 'Après', bold('Après')));
  assert.equal((await current(note.id)).text, 'Après');
  assert.deepEqual(await shown(), bold('Après'));
  assert.equal((await write({ text: 'Avant', format: null }, 'Perdu', null)).data.code, 'visitor_edit_changed');
  const undone = await accepted(guest.history('undo', written.history.undo));
  assert.equal((await current(note.id)).text, 'Avant');
  assert.equal(await shown(), null);
  await accepted(guest.history('redo', undone.history.redo));
  assert.deepEqual(await shown(), bold('Après'));
  assert.equal((await write({ text: 'Après', format: bold('Après') }, 'Lien', { version: 1, label: { basis: 'Lien', runs: [{ start: 0, end: 4, link: 'https://links.example.test/' }] } })).status, 400);

  const { draftScope } = await scene();
  const ws = server.socket(`/api/boards/${boardId}/live?richText=1&richTextLinks=1&account=${owner.account}`, owner.cookie);
  t.after(() => ws.close());
  const answer = accepts => new Promise(resolve => ws.on('message', raw => { const message = JSON.parse(raw.toString()); if (accepts(message)) resolve(message); }));
  const { revision } = await answer(({ type }) => type === 'snapshot');
  const linked = { version: 1, label: { basis: 'Après', runs: [{ start: 0, end: 5, bold: true, link: 'https://links.example.test/prive' }] } };
  const op = { id: randomUUID(), kind: 'update', objectId: note.id, observedRevision: revision, expectedText: 'Après', expectedTextFormat: bold('Après'), patch: {}, textFormat: linked };
  const confirmed = answer(message => message.op?.id === op.id || message.opId === op.id);
  ws.send(JSON.stringify({ type: 'op-rich-text', draftScope, op }));
  assert.notEqual((await confirmed).type, 'op-rejected');
  const visible = await shown();
  assert.equal(JSON.stringify(await guest.read()).includes('links.example.test'), false);
  assert.equal((await write({ text: 'Après', format: visible }, 'Après tout', null)).data.code, 'visitor_rich_text_read_only');
  // La page sait d’avance que ce texte est fermé, sans recevoir l’adresse.
  const closed = await guest.read();
  assert.deepEqual(closed.contribution.edits.linkedTexts, [note.id]);
  assert.equal(JSON.stringify(closed).includes('links.example.test'), false);
});

test('a formatted copy is created, undone and given back with its style, and never carries a link', async t => {
  const { guest, scene, current } = await workshop(t);
  const bold = text => ({ version: 1, label: { basis: text, runs: [{ start: 0, end: text.length, bold: true }] } });
  const shown = async id => (await guest.read()).textFormats?.find(({ objectId }) => objectId === id)?.format ?? null;
  const note = sticky(0, 0, { text: 'Copie' });
  const copied = await accepted(guest.edit([{ kind: 'create', object: note, format: bold('Copie') }]));
  assert.deepEqual(await shown(note.id), bold('Copie'));
  const undone = await accepted(guest.history('undo', copied.history.undo));
  assert.equal(await current(note.id), undefined);
  await accepted(guest.history('redo', undone.history.redo));
  assert.deepEqual(await shown(note.id), bold('Copie'));

  // Un style ajouté depuis par quelqu’un d’autre n’est pas effacé par l’annulation de la création.
  const other = sticky(300, 0, { text: 'Seul' });
  const plain = await accepted(guest.edit([{ kind: 'create', object: other, format: null }]));
  assert.equal(await shown(other.id), null);
  await accepted(guest.edit([{ kind: 'text', objectId: other.id, createdRevision: await guest.generation(other.id), expected: { text: 'Seul', format: null }, text: 'Seul', format: bold('Seul') }]));
  assert.equal((await guest.history('undo', plain.history.undo)).status, 409);
  assert.deepEqual(await shown(other.id), bold('Seul'));

  const { revision } = await scene();
  const area = { id: randomUUID(), type: 'frame', x: 0, y: 400, w: 300, h: 200, text: 'Zone' };
  const refusals = [
    [{ kind: 'create', object: area, format: bold('Zone') }, 403, 'visitor_edit_refused'],
    [{ kind: 'create', object: sticky(0, 700, { text: 'Lien' }), format: { version: 1, label: { basis: 'Lien', runs: [{ start: 0, end: 4, link: 'https://links.example.test/' }] } } }, 400],
    [{ kind: 'create', object: sticky(0, 700, { text: 'Autre' }), format: bold('Un autre texte') }, 400],
  ];
  for (const [operation, status, code] of refusals) {
    const response = await guest.edit([operation]);
    assert.equal(response.status, status, JSON.stringify(response.data));
    if (code) assert.equal(response.data.code, code);
  }
  assert.equal((await scene()).revision, revision);
});

test('the height of a text follows what the guest types, in the same step, and never replaces someone else’s size', async t => {
  const text = { id: randomUUID(), type: 'text', text: 'Une ligne', x: 0, y: 0, w: 200, h: 36, fontSize: 18 };
  const note = sticky(400, 0, { text: 'Une ligne' });
  const { guest, current, server, link } = await workshop(t, [text, note]);
  const write = async (object, before, next, extra = {}) => guest.edit([{ kind: 'text', objectId: object.id, createdRevision: await guest.generation(object.id),
    expected: { text: before, format: null }, text: next, format: null, ...extra }]);
  const shown = async id => pick(await current(id), ['text', 'h']);
  const grown = await accepted(write(text, 'Une ligne', 'Une ligne\nDeux', { h: 64 }));
  assert.deepEqual(await shown(text.id), { text: 'Une ligne\nDeux', h: 64 });
  const undone = await accepted(guest.history('undo', grown.history.undo));
  assert.deepEqual(await shown(text.id), { text: 'Une ligne', h: 36 });

  const peer = await server.guest(link);
  await accepted(peer.edit([{ kind: 'update', objectId: text.id, createdRevision: await peer.generation(text.id), expected: { h: 36 }, patch: { h: 120 } }]));
  // Rétablir le texte garde la hauteur choisie entre-temps par quelqu’un d’autre.
  await accepted(guest.history('redo', undone.history.redo));
  assert.deepEqual(await shown(text.id), { text: 'Une ligne\nDeux', h: 120 });

  await accepted(write(note, 'Une ligne', 'Un post-it garde son format', { h: 400 }));
  assert.deepEqual(await shown(note.id), { text: 'Un post-it garde son format', h: 160 });
  for (const h of ['64', -4, null]) assert.equal((await write(text, 'Une ligne\nDeux', 'Non', { h })).status, 400);
  assert.deepEqual(await shown(text.id), { text: 'Une ligne\nDeux', h: 120 });
});

test('a read-only guest follows the board live and gains no right from that channel', async t => {
  const server = await visitorServer(t);
  const owner = await server.account('Membre de recette');
  const note = sticky(0, 0, { text: 'Avant' });
  const boardId = await server.board(owner, 'Lecture en direct', [note, sticky(400, 0)]);
  const reading = await server.link(owner, boardId, null);
  const reader = await server.guest(reading, { contributes: false });
  const first = await reader.read();
  assert.equal(first.live, true);
  assert.equal(Object.hasOwn(first, 'role') || Object.hasOwn(first, 'contribution'), false);
  // Une page antérieure n’annonce rien et ne reçoit rien de nouveau.
  assert.equal(Object.hasOwn(await reader.read({ 'X-Canevif-Visitor-Edits': undefined }), 'live'), false);

  const frames = [];
  const live = server.socket('/api/visitors/live', reader.cookie, { type: 'join', linkId: reading.id });
  live.on('message', raw => frames.push(JSON.parse(raw.toString())));
  const next = async type => {
    const signal = AbortSignal.timeout(4000);
    for (;;) {
      const index = frames.findIndex(frame => frame.type === type);
      if (index >= 0) return frames.splice(0, index + 1).at(-1);
      await once(live, 'message', { signal });
    }
  };
  const ready = await next('ready');
  assert.deepEqual({ writable: ready.writable, projection: ready.projection }, { writable: false, projection: 1 });
  const follow = async () => {
    const { projectionBasis, live: followed } = await reader.read({ 'X-Canevif-Visit-Projection-Channel': ready.projectionChannel });
    assert.equal(followed, true);
    live.send(JSON.stringify({ type: 'projection-base', basis: projectionBasis }));
  };
  await follow();
  const member = await server.member(owner, boardId);
  await member.write(note.id, { text: 'Après' });
  const delta = await next('projection-delta');
  assert.deepEqual(delta.objects.map(({ id, text }) => ({ id, text })), [{ id: note.id, text: 'Après' }]);
  assert.deepEqual(delta.history, { undo: null, redo: null });
  assert.equal(Object.hasOwn(delta, 'editsHistory'), false);
  live.send(JSON.stringify({ type: 'projection-applied', ack: delta.ack }));
  await member.write(note.id, { locked: true });
  await next('projection-refresh');

  // La continuité de lecture n’ouvre ni écriture, ni annulation, ni commentaire, ni vote.
  const scope = { 'X-Canevif-Visit-Scope': ready.scope };
  const before = (await server.scene(owner, boardId)).revision;
  assert.equal((await reader.post({ id: randomUUID(), kind: 'edit', operations: [create(sticky(0, 400))] }, scope)).data.code, 'visitor_read_only');
  assert.equal((await reader.post({ id: randomUUID(), kind: 'undo', edit: true, targetOperationId: randomUUID() }, scope)).data.code, 'visitor_read_only');
  for (const [path, options] of [['/api/visitors/voting', {}], [`/api/visitors/comments?objectId=${note.id}&createdRevision=0`, {}]]) {
    const refused = await server.call(path, { cookie: reader.cookie, headers: { ...reader.headers, ...scope }, ...options });
    assert.ok([401, 403, 404].includes(refused.status), `${path} ${refused.status}`);
  }
  assert.equal((await server.scene(owner, boardId)).revision, before);

  // Retirer le lien ferme la lecture en direct aussitôt.
  assert.equal((await server.call(`/api/boards/${boardId}/visitor-link/${reading.id}`, { ...owner, method: 'DELETE' })).status, 200);
  await next('ended');
  assert.equal((await reader.read()).code, 'visitor_access_unavailable');
});
