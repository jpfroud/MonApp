import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { areaBatchLimit, areaBatchOperations } from '../../server/area-batch.mjs';
import { connectedShapeBatchType, connectedShapePair } from '../../server/connected-shape.mjs';
import { frameHierarchyLimits } from '../../server/frame-hierarchy.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const area = (id, fields = {}) => ({ id, type: 'frame', x: 0, y: 0, w: 640, h: 400, text: id, ...fields });
const note = (id, fields = {}) => ({ id, type: 'sticky', x: 100, y: 100, w: 160, h: 160, text: id, ...fields });
const layout = object => ({ x: object.x, y: object.y, parentId: object.frameParentId ?? null });
const change = (object, patch) => ({ id: randomUUID(), kind: 'update', objectId: object.id, patch, expectedFrameLayout: layout(object) });
const create = object => ({ id: randomUUID(), kind: 'create', object });
const remove = object => ({ id: randomUUID(), kind: 'delete', objectId: object.id });

async function workshop(t, objects, textFormats) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, reader] = await Promise.all(['Inès', 'Maël'].map(name => account(app.url, name)));
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', headers: { 'X-Canevif-Account': owner.id },
    body: textFormats ? { format: 'canevif-board', version: 2, name: 'Zones', scene: { objects, textFormats } } : { name: 'Zones', objects } });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  assert.equal((await request(app.url, `/api/boards/${id}/share`, { cookie: owner.cookie, method: 'POST',
    body: { email: reader.email, role: 'viewer' } })).status, 200);
  async function open(user) {
    const live = connectBoard(app.url, id, user.cookie);
    await live.open;
    return { ...live, snapshot: await live.next(message => message.type === 'snapshot') };
  }
  const [writer, viewer] = [await open(owner), await open(reader)];
  assert.equal(writer.snapshot.areaBatches, true);
  const scene = async () => new Map((await request(app.url, `/api/boards/${id}`, { cookie: owner.cookie })).data.objects.map(object => [object.id, object]));
  const command = operations => ({ type: 'op-batch-area', id: randomUUID(), draftScope: writer.snapshot.draftScope, operations });
  async function apply(operations) {
    const sent = command(operations);
    writer.send(sent);
    const reply = await writer.next(m => m.id === sent.id || m.op?.id === operations.at(-1).id);
    assert.equal(reply.code, undefined, reply.message);
    await viewer.next(message => message.type === 'op' && message.op.id === operations.at(-1).id);
    return scene();
  }
  async function refuse(operations, code, socket = writer) {
    const before = await scene();
    const refused = command(operations);
    socket.send(refused);
    assert.equal((await socket.next(message => message.type === 'batch-error' && message.id === refused.id)).code, code);
    assert.deepEqual(await scene(), before);
  }
  const organize = body => request(app.url, `/api/boards/${id}/grid-areas`, { cookie: owner.cookie, method: 'POST', body,
    headers: { 'X-Canevif-Account': owner.id } });
  const formats = async () => (await request(app.url, `/api/boards/${id}/native-archive`, { cookie: owner.cookie,
    headers: { 'X-Canevif-Account': owner.id, 'X-Canevif-Native-Archive-Version': '2' } })).data.textFormats;
  return { writer, viewer, scene, apply, refuse, organize, formats };
}

test('an area gesture only creates or removes areas and only changes a layout', () => {
  const [zone, inside] = [area('zone'), note('note')];
  assert.equal(areaBatchOperations([create(zone), change(inside, { frameParentId: zone.id })]).length, 2);
  assert.equal(areaBatchOperations([change(inside, { frameParentId: null }), remove(zone)]).length, 2);
  const refused = [
    [create(zone)],
    [create(note('autre')), change(inside, { frameParentId: zone.id })],
    [create(area('grille', { gridArea: { columns: 2, cellWidth: 200, cellHeight: 200, gap: 20 } })), change(inside, { frameParentId: zone.id })],
    [create(zone), change(inside, { text: 'Autre texte' })],
    [create(zone), { ...change(inside, { frameParentId: zone.id }), expectedFrameLayout: undefined }],
    [change(inside, { x: 1 }), change(inside, { y: 1 })],
    Array.from({ length: areaBatchLimit + 1 }, (_, index) => change(note(`note-${index}`), { x: 0 })),
    'zone',
  ];
  for (const operations of refused) assert.throws(() => areaBatchOperations(operations), { status: 400 });
});

test('creating an area takes its content in one gesture, and undoing it gives everything back', { timeout: 12_000 }, async t => {
  const [first, second, outside] = [note('a'), note('b', { x: 320 }), note('c', { x: 600 })];
  const { apply, refuse, scene, viewer } = await workshop(t, [first, second, outside]);
  const zone = area('zone');
  await refuse([create(zone), change(first, { frameParentId: zone.id })], 'write_scope_changed', viewer);

  const messages = [];
  viewer.socket.on('message', raw => messages.push(JSON.parse(String(raw))));
  const grown = await apply([create(zone), change(first, { frameParentId: zone.id }), change(second, { frameParentId: zone.id })]);
  assert.deepEqual([...grown.values()].map(object => object.frameParentId ?? null), [zone.id, zone.id, null, null]);
  assert.equal(messages.filter(message => message.type === 'ops').length, 1, 'readers see one single change');

  await refuse([change(grown.get('a'), { frameParentId: null }), remove(zone)], 'frame_has_children');
  await refuse([change(grown.get('a'), { frameParentId: null }), remove(outside)], 'invalid_request');
  const undone = await apply([...['a', 'b'].map(id => change(grown.get(id), { frameParentId: null })), remove(zone)]);
  assert.deepEqual([...undone.keys()], ['a', 'b', 'c']);
  assert.ok([...undone.values()].every(object => object.frameParentId == null));
  assert.deepEqual(await scene(), undone);
});

test('a note leaves with its text only while that text is the one read', { timeout: 12_000 }, async t => {
  const table = { id: 'table', type: 'table', x: 0, y: 0, w: 600, h: 200, text: 'canevif/table\n[["Nom"],[""]]' };
  const { apply, refuse } = await workshop(t, [table, note('a')]);
  const take = expectedText => [{ id: randomUUID(), kind: 'update', objectId: 'table', patch: { text: 'canevif/table\n[["Nom"],["a"]]' }, expectedText: table.text },
    { ...remove(note('a')), expectedText }];
  await refuse(take('avant correction'), 'text_changed');
  assert.deepEqual([...(await apply(take('a'))).keys()], ['table']);
});

test('a moved area carries its content, picks up what it covers and gives it back when undone', { timeout: 12_000 }, async t => {
  const zone = area('zone');
  const nested = area('nested', { x: 300, y: 40, w: 300, h: 300, frameParentId: zone.id });
  const [inside, deep, met] = [note('inside', { frameParentId: zone.id }), note('deep', { x: 340, y: 80, frameParentId: nested.id }), note('met', { x: 1200 })];
  const { apply, refuse } = await workshop(t, [zone, nested, inside, deep, met]);
  const move = (object, fields = {}) => change(object, { x: object.x + 1000, y: object.y, ...fields });
  await refuse([move(zone), move(inside), change(met, { frameParentId: zone.id })], 'frame_move_incomplete');
  const moved = await apply([move(zone), move(nested), move(deep), move(inside), change(met, { frameParentId: zone.id })]);
  assert.deepEqual(['zone', 'nested', 'deep', 'inside', 'met'].map(id => [moved.get(id).x, moved.get(id).frameParentId ?? null]),
    [[1000, null], [1300, 'zone'], [1340, 'nested'], [1100, 'zone'], [1200, 'zone']]);

  const back = object => change(moved.get(object.id), { x: object.x, y: object.y });
  await refuse([back(inside), back(deep), back(nested), back(zone)], 'frame_move_incomplete');
  const undone = await apply([change(moved.get('met'), { frameParentId: null }), back(inside), back(deep), back(nested), back(zone)]);
  assert.deepEqual(['zone', 'nested', 'deep', 'inside', 'met'].map(id => [undone.get(id).x, undone.get(id).frameParentId ?? null]),
    [[0, null], [300, 'zone'], [340, 'nested'], [100, 'zone'], [1200, null]]);
});

test('objects inside an area keep every command and never need to leave it', { timeout: 15_000 }, async t => {
  const zone = area('zone', { w: 900, h: 700 });
  const turned = { id: 'turned', type: 'rect', shape: 'rectangle', x: 80, y: 80, w: 120, h: 90, rotation: 30, rotationActive: true };
  const text = { id: 'text', type: 'text', x: 80, y: 300, w: 200, h: 40, text: 'Bonjour' };
  const source = { id: 'source', type: 'rect', shape: 'rectangle', x: 400, y: 300, w: 120, h: 80 };
  const { apply, writer, viewer, scene } = await workshop(t, [zone, turned, text, source]);
  const inside = await apply([turned, text, source].map(object => change(object, { frameParentId: zone.id })));
  assert.ok(['turned', 'text', 'source'].every(id => inside.get(id).frameParentId === zone.id));

  const single = async op => {
    writer.send({ type: 'op', op });
    await viewer.next(message => message.type === 'op' && message.op.id === op.id);
    return (await scene()).get(op.objectId);
  };
  const { x, y, w, h, rotation } = turned;
  const rotated = await single({ id: randomUUID(), kind: 'update', objectId: turned.id, patch: { rotation: 45, rotationActive: true },
    expectedFrameLayout: { x, y, parentId: zone.id, shapeRotation: { observedRevision: 3, w, h, type: 'rect', shape: 'rectangle', rotation, active: true } } });
  assert.deepEqual([rotated.rotation, rotated.frameParentId], [45, zone.id]);
  assert.equal((await single({ id: randomUUID(), kind: 'update', objectId: turned.id, patch: { x: 120, y: 120 } })).x, 120);
  assert.equal((await single(change({ ...rotated, x: 120, y: 120 }, { x: 1200, y: 120, frameParentId: null }))).frameParentId, null);

  const drop = { x: 600, y: 340, target: 'rect', line: { route: 'elbow', endArrow: 'arrow', side: 'e' } };
  const pair = (sourceObject, position, parentId) => {
    const [shape, link] = connectedShapePair(sourceObject, position, randomUUID(), randomUUID());
    return { type: connectedShapeBatchType, id: randomUUID(), draftScope: writer.snapshot.draftScope,
      operations: [create({ ...shape, frameParentId: parentId }), create(link)],
      connectedShape: { sourceId: sourceObject.id, sourceRevision: writer.snapshot.revision + 6, drop: position } };
  };
  const linked = pair(inside.get('source'), drop, zone.id);
  writer.send(linked);
  await viewer.next(message => message.type === 'op' && message.op.id === linked.operations[1].id);
  assert.equal((await scene()).get(linked.operations[0].object.id).frameParentId, zone.id);
  const away = pair(inside.get('source'), { ...drop, x: 880 }, zone.id);
  writer.send(away);
  assert.equal((await writer.next(message => message.type === 'batch-error' && message.id === away.id)).code, 'frame_layout_changed');
});

test('a turned text leaves its area as it grows, and a refused change never comes back for ever', { timeout: 12_000 }, async t => {
  const zone = area('zone');
  const text = { id: 'text', type: 'text', x: 80, y: 80, w: 200, h: 40, text: 'Bonjour', fontSize: 20, rotation: 30, rotationActive: true, frameParentId: zone.id };
  const textFormats = [{ objectId: text.id, format: { version: 1, label: { basis: text.text, runs: [{ start: 0, end: 3, bold: true }] } } }];
  const { writer, viewer, scene, formats } = await workshop(t, [zone, text], textFormats);
  const single = async op => {
    writer.send({ type: 'op', op });
    await viewer.next(message => message.type === 'op' && message.op.id === op.id);
    assert.deepEqual(await formats(), textFormats, 'the words keep their format');
    return (await scene()).get(op.objectId);
  };
  const place = { x: 80, y: 80, w: 1000, h: 200, fontSize: 100 };
  const grown = await single(change(text, { ...place, frameParentId: null }));
  assert.deepEqual([grown.w, grown.fontSize, grown.frameParentId, grown.rotation], [1000, 100, null, 30]);
  const { x, y, w, h, fontSize } = text;
  const back = await single(change(grown, { x, y, w, h, fontSize, frameParentId: zone.id }));
  assert.deepEqual([back.w, back.fontSize, back.frameParentId, back.rotation], [200, 20, zone.id, 30]);

  const refused = change(back, { fill: '#ffffff', frameParentId: null });
  writer.send({ type: 'op', op: refused });
  assert.equal((await writer.next(message => message.opId === refused.id)).code, 'frame_layout_changed');
  assert.equal((await scene()).get(text.id).frameParentId, zone.id);
});

test('a crowded area still accepts every object, up to its published limit', { timeout: 20_000 }, async t => {
  const zone = area('zone', { w: 9000, h: 9000 });
  const crowd = Array.from({ length: frameHierarchyLimits.members }, (_, index) =>
    note(`note-${index}`, { x: 20 + index % 40 * 200, y: 20 + Math.floor(index / 40) * 200 }));
  const { apply, refuse } = await workshop(t, [zone, ...crowd]);
  const [spare, last, ...others] = crowd;
  const members = scene => [...scene.values()].filter(object => object.frameParentId === zone.id).length;
  assert.equal(members(await apply([last, ...others].map(object => change(object, { frameParentId: zone.id })))), frameHierarchyLimits.members - 1);
  // Une place libérée plus tôt dans le même geste redevient disponible ; prise trop tôt, elle est refusée.
  const leaves = () => change({ ...last, frameParentId: zone.id }, { frameParentId: null });
  const enters = () => change(spare, { frameParentId: zone.id });
  await refuse([enters(), leaves()], 'frame_hierarchy_limit');
  assert.equal(members(await apply([leaves(), enters()])), frameHierarchyLimits.members - 1);
});

test('removed areas and objects find their place again whatever the order of the undo', { timeout: 15_000 }, async t => {
  const zone = area('zone');
  const nested = area('nested', { x: 300, y: 40, w: 300, h: 300, frameParentId: zone.id });
  const deep = note('deep', { x: 340, y: 80, frameParentId: nested.id });
  const [inside, far] = [note('inside', { frameParentId: zone.id }), note('far', { x: 100, frameParentId: zone.id })];
  const { apply, writer, scene } = await workshop(t, [zone, nested, inside, deep, far]);
  const single = async op => {
    writer.send({ type: 'op', op });
    const reply = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
    return reply.code ?? (await scene()).get(op.object?.id ?? op.objectId);
  };

  const both = [change(inside, { frameParentId: null }), change(far, { frameParentId: null }), change(deep, { frameParentId: null }), remove(nested), remove(zone)];
  assert.deepEqual([...(await apply(both)).keys()].sort(), ['deep', 'far', 'inside']);
  const back = object => change({ ...object, frameParentId: undefined }, { frameParentId: object.frameParentId });
  const restored = await apply([create(zone), create(nested), ...[deep, far, inside].map(back)]);
  assert.deepEqual(['nested', 'deep', 'inside'].map(id => restored.get(id).frameParentId), ['zone', 'nested', 'zone'], 'both areas return in one batch');

  for (const object of [inside, far, deep, nested, zone]) await single(remove(object));
  assert.equal((await scene()).size, 0);
  await single(create(zone));
  assert.equal((await single(create(inside))).frameParentId, zone.id, 'an area restored later takes its object back');
  const moved = { ...far, x: 5000 };
  assert.equal(await single(create(moved)), 'frame_parent_unavailable', 'an object it no longer surrounds is not forced into it');

  // Un objet qui dépassait de sa zone, comme un texte qui a grandi, revient aussi dedans ; posé ailleurs, non.
  const overhang = note('overhang', { x: 560, y: 60, frameParentId: zone.id });
  assert.ok(overhang.x < zone.x + zone.w && overhang.x + overhang.w > zone.x + zone.w);
  assert.equal((await single(create(overhang))).frameParentId, zone.id);
  const again = async () => { for (const op of [remove(overhang), ...[...(await scene()).values()].filter(object => object.frameParentId === zone.id && object.id !== overhang.id).map(remove), remove(zone), create(zone)]) await single(op); };
  await again();
  assert.equal((await single(create(overhang))).frameParentId, zone.id, 'an object that stuck out of its area returns into it');
  await again();
  assert.equal(await single(create({ ...overhang, x: overhang.x + 20 })), 'frame_parent_unavailable', 'the same object put elsewhere does not');
});

test('an area leaves and returns with all its content in one batch, or not at all', { timeout: 25_000 }, async t => {
  const zone = area('zone', { w: 4000, h: 4000 });
  const notes = Array.from({ length: 230 }, (_, index) => note(`note-${index}`, { x: 20 + index % 20 * 190, y: 20 + Math.floor(index / 20) * 180, frameParentId: zone.id }));
  const { apply, refuse, writer, viewer, scene } = await workshop(t, [zone, ...notes, note('ailleurs', { x: 9000 })]);
  assert.equal(writer.snapshot.areaRemovals, true);
  // Le serveur retient un refus par identifiant : chaque essai porte des opérations neuves.
  const whole = () => [...notes, zone].map(remove);

  await refuse([remove(notes[0]), remove(notes[1])], 'invalid_request');
  await refuse([remove(notes[0]), change(notes[1], { frameParentId: null })], 'invalid_request');
  await refuse(whole().slice(1), 'frame_has_children');
  const lock = locked => ({ id: randomUUID(), kind: 'update', objectId: notes[220].id, patch: { locked } });
  await single(lock(true));
  await refuse(whole(), 'object_locked');
  await single(lock(false));

  assert.deepEqual([...(await apply(whole())).keys()], ['ailleurs']);
  const restored = await apply([zone, ...notes].map(create));
  assert.equal(restored.size, 232);
  assert.ok(notes.every(({ id }) => restored.get(id).frameParentId === zone.id));

  async function single(op) {
    writer.send({ type: 'op', op });
    const reply = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(reply.code, undefined);
  }
  assert.equal((await scene()).size, 232);
});

test('a grid area resting on a moved area follows it whole, without becoming its child', { timeout: 15_000 }, async t => {
  const zone = area('zone', { w: 1200, h: 900 });
  const { writer, apply, refuse, scene, organize } = await workshop(t, [zone, note('inside', { frameParentId: zone.id }), note('n1', { x: 400 }), note('n2', { x: 700 })]);
  assert.equal(writer.snapshot.areaGrids, true);
  const objects = await scene();
  const state = ({ x, y, w, h, frameParentId }) => ({ x, y, w, h, parentId: frameParentId ?? null });
  const made = await organize({ id: randomUUID(), draftScope: writer.snapshot.draftScope, observedRevision: writer.snapshot.revision,
    areas: [{ id: 'grille', expected: null, next: { x: 300, y: 300, w: 480, text: 'Grille', noteIds: ['n1', 'n2'] } }],
    notes: ['n1', 'n2'].map(id => ({ id, expected: state(objects.get(id)) })) });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const before = await scene();
  const at = (id, dx, dy = 0) => change(before.get(id), { x: before.get(id).x + dx, y: before.get(id).y + dy });
  const others = () => [at('zone', 50), at('inside', 50)];
  await refuse([...others(), at('grille', 50)], 'grid_area_managed');
  await refuse([...others(), at('grille', 50), at('n1', 50), at('n2', 60)], 'grid_area_managed');
  await refuse([...others(), at('n1', 50)], 'grid_area_managed');
  await refuse([...others(), at('grille', 50), at('n1', 50), { ...at('n2', 50), patch: { x: before.get('n2').x + 50, w: 300 } }], 'grid_area_managed');
  const moved = await apply([...others(), at('grille', 50), at('n1', 50), at('n2', 50)]);
  for (const id of ['zone', 'inside', 'grille', 'n1', 'n2']) assert.equal(moved.get(id).x, before.get(id).x + 50, id);
  assert.equal(moved.get('grille').frameParentId ?? null, null);
  assert.deepEqual([moved.get('grille').gridArea, moved.get('n1').frameParentId], [before.get('grille').gridArea, 'grille']);
  const undone = await apply(['zone', 'inside', 'grille', 'n1', 'n2'].map(id => change(moved.get(id), { x: before.get(id).x, y: before.get(id).y })));
  assert.deepEqual(undone, before);
});

test('locked objects follow their area and join the one that grows over them, and nothing else moves them', async t => {
  const zone = area('zone');
  const inside = note('inside', { frameParentId: 'zone', locked: true });
  const sealed = area('sealed', { x: 700, y: 20, w: 200, h: 200, locked: true });
  const kept = note('kept', { x: 710, y: 30, w: 50, h: 50, frameParentId: 'sealed' });
  const { apply, refuse, scene } = await workshop(t, [zone, inside, sealed, kept]);
  const first = await scene();
  const place = async () => Object.fromEntries([...(await scene()).values()].map(({ id, x, y, frameParentId }) => [id, [x, y, frameParentId ?? null]]));
  const shift = (objects, dx) => objects.map(object => change(object, { x: object.x + dx, y: object.y }));
  const resize = (object, w) => change(object, { x: object.x, y: object.y, w, h: object.h });

  await apply(shift([zone, inside], 30));
  assert.deepEqual((await place()).inside, [130, 100, 'zone']);
  let now = await scene();
  await apply(shift([now.get('zone'), now.get('inside')], -30));
  assert.deepEqual(await scene(), first);

  // Agrandie, la zone prend la zone verrouillée ; réduite dans l’autre sens, elle la rend.
  await apply([resize(zone, 1000), change(sealed, { frameParentId: 'zone' })]);
  now = await scene();
  assert.deepEqual([now.get('sealed').frameParentId, now.get('sealed').locked], ['zone', true]);
  // La zone verrouillée et son contenu suivent, d’un bloc.
  await apply(shift(['zone', 'inside', 'sealed', 'kept'].map(id => now.get(id)), 50));
  assert.deepEqual(await place(), { zone: [50, 0, null], inside: [150, 100, 'zone'], sealed: [750, 20, 'zone'], kept: [760, 30, 'sealed'] });
  now = await scene();
  await refuse(shift(['zone', 'inside', 'kept'].map(id => now.get(id)), 10), 'frame_move_incomplete');
  await refuse([...shift(['zone', 'inside', 'kept'].map(id => now.get(id)), 10), change(now.get('sealed'), { x: 900, y: 20 })], 'frame_move_incomplete');

  const beside = change(now.get('kept'), { x: 765, y: 35 });
  // Sans la zone, sans changement de taille, ou avec un autre réglage, le verrou tient.
  await refuse([change(now.get('inside'), { x: 0, y: 0 }), beside], 'object_locked');
  await refuse([change(now.get('sealed'), { x: 760, y: 20 }), change(now.get('kept'), { x: 770, y: 30 })], 'object_locked');
  await refuse([change(now.get('inside'), { frameParentId: null }), beside], 'object_locked');
  await refuse([resize(now.get('zone'), 1000), change(now.get('inside'), { frameParentId: null })], 'object_locked');
  await refuse([resize(now.get('zone'), 900), change(now.get('inside'), { frameParentId: null, x: 5, y: 100 })], 'object_locked');
  // Une zone qui s’agrandit ne rend rien.
  await refuse([resize(now.get('zone'), 1100), change(now.get('inside'), { frameParentId: null })], 'object_locked');
  await apply([resize(now.get('zone'), 640), change(now.get('sealed'), { frameParentId: null })]);
  assert.equal((await scene()).get('sealed').frameParentId ?? null, null);
});

test('a new area takes the locked objects it surrounds, gives them back, and never the ones animation holds', async t => {
  const [fixed, free, away] = [note('fixed', { locked: true }), note('free', { x: 300 }), note('away', { x: 2000, locked: true })];
  const { writer, viewer, apply, refuse, scene } = await workshop(t, [fixed, free, away]);
  assert.equal(writer.snapshot.areaLockedPicks, true);
  const before = await scene();
  const zone = area('zone');
  const around = [create(zone), change(fixed, { frameParentId: 'zone' }), change(free, { frameParentId: 'zone' })];
  const now = await apply(around);
  assert.deepEqual([now.get('fixed').frameParentId, now.get('fixed').locked, now.get('fixed').x], ['zone', true, 100]);

  // Hors de la zone neuve, avec un déplacement, ou vers une zone verrouillée : le verrou tient.
  const next = area('next', { x: 1000 });
  await refuse([create(next), change(away, { frameParentId: 'next' })], 'object_locked');
  await refuse([create(area('far', { x: 1900 })), change(away, { x: 1950, y: 100, frameParentId: 'far' })], 'object_locked');
  await refuse([create(area('shut', { x: 1900, locked: true })), change(away, { frameParentId: 'shut' })], 'object_locked');
  await refuse([create(area('far', { x: 1900 })), change(away, { frameParentId: 'far' })], 'write_scope_changed', viewer);

  const undone = await apply([change(now.get('fixed'), { frameParentId: null }), change(now.get('free'), { frameParentId: null }), remove(zone)]);
  assert.deepEqual([...undone.values()].map(({ id, x, locked, frameParentId }) => [id, x, Boolean(locked), frameParentId ?? null]),
    [...before.values()].map(({ id, x, locked }) => [id, x, Boolean(locked), null]));
});

test('a locked area cannot be removed by the gesture that takes its content out', async t => {
  const [zone, inside] = [area('zone', { locked: true }), note('inside', { frameParentId: 'zone' })];
  const { refuse } = await workshop(t, [zone, inside]);
  await refuse([change(inside, { frameParentId: null }), remove(zone)], 'object_locked');
});
