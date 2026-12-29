import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { settleGridArea } from '../../server/grid-area-settle.mjs';
import { newPlanner } from '../../server/planner.mjs';
import { isTableExtra, readTableExtras, writeTableExtras } from '../../server/table-extras.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { firstIcon } from '../support/icons.mjs';
import { pick, accepted, create, pixel, sticky, visitorBoardPath, visitorServer, visitorWorkshop as workshop } from '../support/visitor-guests.mjs';

const frame = (x, y, extra = {}) => ({ id: randomUUID(), type: 'frame', x, y, w: 640, h: 400, text: 'Zone', ...extra });
const shape = (x, y, extra = {}) => ({ id: randomUUID(), type: 'rect', x, y, w: 200, h: 120, text: '', ...extra });
const picture = (url, extra = {}) => ({ id: randomUUID(), type: 'image', x: 0, y: 900, w: 72, h: 72, text: '', url, ...extra });

/** Un atelier, ses commandes de membre et un contrôle commun : un refus ne laisse aucune trace. */
async function stage(t, objects, options) {
  const data = await workshop(t, objects, options);
  const { server, owner, boardId, scene, guest } = data;
  const path = `/api/boards/${boardId}`;
  const member = async (suffix, method, body) => {
    const response = await server.call(path + suffix, { ...owner, method, body });
    assert.ok(response.status < 300, `${suffix} : ${JSON.stringify(response.data)}`);
    return response.data;
  };
  const refused = async (response, expected, label = expected) => {
    const { revision } = await scene();
    const { status, data: body } = await response();
    if (typeof expected === 'number') assert.equal(status, expected, `${label} : ${JSON.stringify(body)}`);
    else assert.equal(body?.code, expected, `${label} : ${status} ${JSON.stringify(body)}`);
    assert.equal((await scene()).revision, revision, label);
  };
  return { ...data, path, member, refused, remove: async ({ id }) => ({ kind: 'delete', objectId: id, createdRevision: await guest.generation(id) }) };
}

async function holdByFacilitator({ server, owner, path, member, scene }, id) {
  const { data: lock } = await server.call(`${path}/object-lock/${id}`, owner);
  await member(`/object-lock/${id}`, 'PUT', { operationId: randomUUID(), draftScope: (await scene()).draftScope,
    expectedGeneration: lock.generation, expectedToken: null, mode: 'facilitator' });
}

test('undo and redo meet the same protections as a first write', async t => {
  const [note, held, tiled, area] = [sticky(0, 0), sticky(300, 0), sticky(600, 0), frame(0, 1200)];
  const board = await stage(t, [note, held, tiled, area]);
  const { guest, server, owner, boardId, member, refused, scene, current, update } = board;
  const live = await server.member(owner, boardId);

  const moved = await accepted(guest.edit([await update(note, { x: 40 })]));
  await live.write(note.id, { locked: true });
  await refused(() => guest.history('undo', moved.history.undo), 'visitor_history_conflict', 'objet verrouillé depuis');
  assert.equal((await current(note.id)).x, 40);

  const recolored = await accepted(guest.edit([await update(held, { color: '#8ce99a' })]));
  const back = await accepted(guest.history('undo', recolored.history.undo));
  await holdByFacilitator(board, held.id);
  await refused(() => guest.history('redo', back.history.redo), 'visitor_history_conflict', 'verrou d’animateur posé depuis');

  // Supprimé puis rendu par sa propriétaire, l’objet garde son identifiant : ce n’est plus celui que l’invité avait posé.
  const own = sticky(0, 400);
  const posed = await accepted(guest.edit([create(own)]));
  await live.write(own.id, undefined, { kind: 'delete' });
  await live.write(own.id, undefined, { kind: 'create', object: own, objectId: undefined });
  await refused(() => guest.history('undo', posed.history.undo), 'visitor_history_conflict', 'objet remplacé depuis');
  assert.equal((await current(own.id)).text, own.text);

  const placed = await accepted(guest.edit([await update(tiled, { x: 640 })]));
  const { x, y, w, h } = await current(tiled.id);
  const { draftScope, revision } = await scene();
  await member('/grid-areas', 'POST', { id: randomUUID(), draftScope, observedRevision: revision,
    areas: [{ id: randomUUID(), expected: null, next: { x: 900, y: 400, w: 320, text: 'Classées', noteIds: [tiled.id] } }],
    notes: [{ id: tiled.id, expected: { x, y, w, h, parentId: null } }] });
  await refused(() => guest.history('undo', placed.history.undo), 'visitor_history_conflict', 'case d’un tableau');

  const created = await accepted(guest.edit([create(sticky(0, 600))]));
  await member('/private-workshop', 'POST', { action: 'start', anonymous: false, allowOthersToClose: false });
  await refused(() => guest.history('undo', created.history.undo), 'visitor_private_workshop', 'atelier privé');
});

test('each hidden tool is refused to a guest, one by one, and what was already there comes back', async t => {
  const objects = { sticky: sticky(0, 0), text: { id: randomUUID(), type: 'text', x: 0, y: 0, w: 200, h: 40, text: 'Titre' }, shapes: shape(0, 0), icons: picture(firstIcon('lightbulb', '#243e52')),
    images: picture(pixel), mindMaps: shape(0, 0, { text: 'Idée centrale', shape: 'rounded-rectangle', mindMapParentId: null }), tables: frame(0, 0),
    drawing: { id: randomUUID(), type: 'pen', x: 0, y: 0, w: 10, h: 10, color: '#223344', strokeWidth: 2.5, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] } };
  const { guest, member, refused, scene } = await stage(t, []);
  const { draftScope } = await scene();
  const hide = (expectedVersion, hidden) => member('/workshop/tools?participantTools=1', 'PATCH', { active: true, hidden, expectedVersion, draftScope });
  const fresh = tool => create({ ...objects[tool], id: randomUUID() });
  const tools = Object.keys(objects);
  for (const [index, tool] of tools.entries()) {
    const made = await accepted(guest.edit([fresh(tool)]));
    const undone = await accepted(guest.history('undo', made.history.undo));
    await hide(index, [tool]);
    assert.deepEqual((await guest.read()).contribution.hiddenTools, [tool]);
    await refused(() => guest.edit([fresh(tool)]), 'workshop_tool_restricted', tool);
    // Un envoi mixte est refusé en entier ; rétablir ce qu’on avait posé reste possible, comme pour un membre.
    await refused(() => guest.edit([fresh(tools[(index + 1) % tools.length]), fresh(tool)]), 'workshop_tool_restricted', `${tool}, envoi mixte`);
    await accepted(guest.history('redo', undone.history.redo));
  }
});

test('undoing a gesture that carried a zone gives its content back to it, whatever else the gesture did', async t => {
  const area = frame(0, 0);
  const inside = sticky(40, 60, { frameParentId: area.id });
  const { guest, server, owner, boardId, refused, update, current } = await stage(t, [area, inside]);
  const carried = async (x, extra = []) => guest.edit([await update(area, { x }), await update(inside, { x: x + 40 }), ...extra]);
  const mixed = await accepted(carried(900, [create(sticky(2000, 0))]));
  assert.equal((await current(inside.id)).frameParentId, area.id);
  await accepted(guest.history('undo', mixed.history.undo));
  const { x, frameParentId } = await current(inside.id);
  assert.deepEqual({ x, frameParentId, area: (await current(area.id)).x }, { x: 40, frameParentId: area.id, area: 0 });

  const alone = await accepted(carried(900));
  const live = await server.member(owner, boardId);
  await live.write(inside.id, { locked: true });
  await refused(() => guest.history('undo', alone.history.undo), 'visitor_history_conflict', 'contenu verrouillé depuis');
});

test('a guest cannot remove or carry away what is locked, linked or arranged in a grid', async t => {
  const area = frame(0, 0);
  const [locked, inside, source, tiled] = [sticky(1000, 0), sticky(40, 60, { frameParentId: area.id }), sticky(1000, 400), sticky(1000, 800)];
  const { guest, server, owner, boardId, member, refused, scene, update, remove, current } = await stage(t, [area, locked, inside, source, tiled]);
  const live = await server.member(owner, boardId);
  const [lockedRemoval, move, tiledRemoval] = [await remove(locked), await update(area, { x: 30 }), await remove(tiled)];
  const wholeMove = [move, await update(inside, { x: 70 })];
  await live.write(locked.id, { locked: true });
  await refused(() => guest.edit([lockedRemoval]), 'object_locked', 'objet verrouillé');
  await live.write(inside.id, { locked: true });
  await refused(() => guest.edit(wholeMove), 'object_locked', 'zone et contenu verrouillé');
  await refused(() => guest.edit([move]), 'object_locked', 'zone seule, contenu verrouillé');
  await live.write(inside.id, { locked: false });
  await refused(() => guest.edit([move]), 'frame_move_incomplete', 'zone sans son contenu');

  const { draftScope } = await scene();
  await member('/synced-copies', 'POST', { id: randomUUID(), sourceBoardId: boardId, sourceObjectId: source.id, draftScope, x: 1400, y: 400 });
  const copy = (await scene()).objects.find(object => object.x === 1400 && object.y === 400);
  const copyRevision = server.database().prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(boardId, copy.id).created_revision;
  await refused(() => guest.edit([{ kind: 'delete', objectId: copy.id, createdRevision: copyRevision }]), 'synced_copy_read_only', 'copie liée');

  const { x, y, w, h } = tiled;
  const gridId = randomUUID();
  await member('/grid-areas', 'POST', { id: randomUUID(), draftScope, observedRevision: (await scene()).revision,
    areas: [{ id: gridId, expected: null, next: { x: 2000, y: 0, w: 320, text: 'Classées', noteIds: [tiled.id] } }],
    notes: [{ id: tiled.id, expected: { x, y, w, h, parentId: null } }] });
  await refused(() => guest.edit([tiledRemoval]), 'grid_area_managed', 'suppression d’une case');

  // Le navigateur propose une zone ; une zone verrouillée ou un tableau ne reçoivent rien d’un visiteur.
  await live.write(area.id, { locked: true });
  const grid = await current(gridId);
  const [first, second] = [sticky(300, 100, { frameParentId: area.id }), sticky(grid.x + 20, grid.y + 60, { w: 40, h: 40, frameParentId: gridId })];
  await accepted(guest.edit([create(first), create(second)]));
  for (const { id } of [first, second]) assert.equal((await current(id)).frameParentId, undefined);
  await accepted(guest.edit([await update(first, { x: 310 }, { frameParentId: area.id })]));
  assert.equal((await current(first.id)).frameParentId, undefined);
});

test('an object of any type held for the facilitators stays out of a guest’s reach, undo included', async t => {
  const table = { id: randomUUID(), type: 'table', x: 0, y: 1300, w: 320, h: 160, text: serializeTableText([['Quoi', 'Qui'], ['Salle', 'Luc']]) };
  const held = [frame(0, 0), shape(900, 0), picture(pixel), table];
  const { guest, refused, scene, update, remove, server, owner, path, member } = await stage(t, held);
  const mine = shape(1400, 0);
  const created = await accepted(guest.edit([create(mine)]));
  const gestures = [];
  for (const object of held) gestures.push([object.type, [await remove(object)]], [object.type, [await update(object, { x: object.x + 40 })]]);
  for (const object of [...held, mine]) await holdByFacilitator({ server, owner, path, member, scene }, object.id);
  for (const [type, edits] of gestures) await refused(() => guest.edit(edits), 'object_locked', `${type} ${edits[0].kind}`);
  await refused(() => guest.history('undo', created.history.undo), 'visitor_history_conflict', 'annuler sa propre création');
  assert.ok((await scene()).objects.every(({ locked }) => locked === true));
});

test('a line only reattaches to an object the guest may use', async t => {
  const [from, to, locked, source] = [sticky(0, 0), sticky(400, 0), sticky(800, 0, { locked: true }), sticky(1200, 0)];
  const line = { id: randomUUID(), type: 'connector', x: 160, y: 80, w: 240, h: 20, fromId: from.id, toId: to.id, color: '#223344' };
  const other = { ...line, id: randomUUID() };
  const { guest, member, boardId, refused, scene, update, current } = await stage(t, [from, to, locked, source, line, other]);
  await member('/synced-copies', 'POST', { id: randomUUID(), sourceBoardId: boardId, sourceObjectId: source.id, draftScope: (await scene()).draftScope, x: 1600, y: 0 });
  const copy = (await scene()).objects.find(({ x }) => x === 1600);
  for (const [label, id, code] of [['verrouillé', locked.id, 'object_locked'], ['absent', randomUUID(), 'visitor_connector_anchor_unavailable'],
    ['autre connecteur', other.id, 'visitor_connector_anchor_unavailable'], ['copie liée', copy.id, 'synced_copy_read_only']]) {
    await refused(async () => guest.edit([await update(line, { toId: id })]), code, label);
    await refused(async () => guest.edit([await update(line, { fromId: id })]), code, label);
  }
  await accepted(guest.edit([await update(line, { toId: source.id })]));
  assert.equal((await current(line.id)).toId, source.id);
});

test('a guest scales an existing stroke with its frame, and never redraws it', async t => {
  const stroke = { id: randomUUID(), type: 'pen', x: 0, y: 0, w: 10, h: 0, color: '#223344', strokeWidth: 2.5, points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 10, y: 0 }] };
  const { guest, refused, update, scene } = await stage(t, [stroke]);
  const saved = async () => (await scene()).objects.find(({ id }) => id === stroke.id);
  const larger = { x: 5, y: 5, w: 30, h: 0, points: [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 30, y: 0 }] };
  for (const [label, patch] of [
    ['tracé seul', { points: larger.points }],
    ['cadre inchangé', { ...larger, w: 10 }],
    ['point déplacé', { ...larger, points: [{ x: 0, y: 0 }, { x: 15, y: 0 }, { x: 30, y: 0 }] }],
    ['point sorti du trait', { ...larger, points: [{ x: 0, y: 0 }, { x: 12, y: 3 }, { x: 30, y: 0 }] }],
    ['point retiré', { ...larger, points: [{ x: 0, y: 0 }, { x: 30, y: 0 }] }],
    ['point ajouté', { ...larger, points: [...larger.points, { x: 30, y: 0 }] }],
    ['tracé effacé', { ...larger, points: null }],
    ['trait réduit à rien, pour l’agrandir ensuite avec un autre tracé', { w: 1e-7, h: 0, points: [{ x: 0, y: 0 }, { x: 9e-8, y: 0 }, { x: 1e-7, y: 0 }] }],
  ]) await refused(async () => guest.edit([await update(stroke, patch)]), 'visitor_edit_refused', label);
  const { history } = await accepted(guest.edit([await update(stroke, larger)]));
  assert.partialDeepStrictEqual(await saved(), larger);
  await accepted(guest.history('undo', history.undo));
  assert.partialDeepStrictEqual(await saved(), { x: 0, y: 0, w: 10, h: 0, points: stroke.points });
  // Largeur changée seule, puis avec le tracé : l’arrondi admis se mesure sur les points, pas sur le cadre.
  await accepted(guest.edit([await update(await saved(), { w: 10_000 })]));
  const shrunk = { w: 10, h: 0, points: stroke.points.map(({ x, y }) => ({ x: x / 1000, y })) };
  await accepted(guest.edit([await update(await saved(), shrunk)]));
  await accepted(guest.edit([await update(await saved(), { w: 10_000 })]));
  await refused(async () => guest.edit([await update(await saved(), { w: 10, h: 0, points: [{ x: 0, y: 0 }, { x: 9e-7, y: 0 }, { x: 1e-5, y: 0 }] })]),
    'visitor_edit_refused', 'tracé écrasé en deux temps');
});

test('what a guest scales with its frame stays in it, even against its edge', async t => {
  const area = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 300, h: 300, text: 'Zone', color: '#dbeafe' };
  const inner = { id: randomUUID(), type: 'rect', x: 200, y: 200, w: 100, h: 100, text: 'Coin', color: '#223344', frameParentId: area.id };
  const { guest, update, scene } = await stage(t, [area, inner]);
  const factor = 1.1, scaled = ({ x, y, w, h }) => ({ x: x * factor, y: y * factor, w: w * factor, h: h * factor });
  const { history } = await accepted(guest.edit([await update(area, { ...scaled(area), w: 330, h: 330 }), await update(inner, scaled(inner))]));
  const saved = async () => (await scene()).objects.find(({ id }) => id === inner.id);
  assert.ok(200 * factor + 100 * factor > 330, 'l’arrondi dépasse la zone');
  assert.equal((await saved()).frameParentId, area.id);
  await accepted(guest.history('undo', history.undo));
  assert.partialDeepStrictEqual(await saved(), { x: 200, y: 200, w: 100, h: 100, frameParentId: area.id });
  await accepted(guest.edit([await update(area, { w: 330 }), await update(await saved(), { x: 900, w: 110 })]));
  assert.equal((await saved()).frameParentId ?? null, null, 'emporté loin de sa zone, il la quitte');
});

test('malformed or oversized values are refused before anything is written', async t => {
  const note = sticky(0, 0);
  const { guest, server, refused, update, path, owner, scene } = await stage(t, [note]);
  const change = await update(note, { x: 5 });
  const nested = depth => JSON.parse(`${'['.repeat(depth)}${']'.repeat(depth)}`);
  const hidden = JSON.parse(`{"__proto__": {"locked": false}, "x": 5}`);
  const exact = `${pixel.slice(0, 22)}${'A'.repeat(750_000 - 22)}`;
  for (const [label, operations, status] of [
    ['état attendu imbriqué', [{ ...change, expected: { x: nested(5) } }], 400],
    ['état attendu très imbriqué', [{ ...change, expected: { x: nested(3_000) } }], 400],
    ['valeur très imbriquée', [{ ...change, patch: { x: nested(3_000) } }], 400],
    ['__proto__ dans une modification', [{ ...change, patch: hidden, expected: { ...hidden, x: 0 } }], 403],
    ['__proto__ dans une création', [create(Object.assign(JSON.parse('{"__proto__": {"locked": true}}'), sticky(0, 0)))], 403],
    ['image SVG', [create(picture('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4='))], 400],
    ['image au-delà de la limite', [create(picture(`${exact}AAAA`))], 400],
    ['tracé sans point', [create({ id: randomUUID(), type: 'pen', x: 0, y: 0, w: 10, h: 10, color: '#223344', strokeWidth: 2.5, points: [{ x: 'a' }] })], 400],
  ]) await refused(() => guest.edit(operations), status, label);
  await accepted(guest.edit([create(picture(exact))]));

  const away = sticky(3000, 0);
  const earlier = sticky(3000, 400);
  await accepted(guest.edit([create(away), create(earlier)]));
  const broughtEarlier = randomUUID();
  await accepted(guest.post({ id: broughtEarlier, kind: 'update', objectId: earlier.id, expectedCreatedRevision: await guest.generation(earlier.id),
    expected: { x: 3000, y: 400 }, patch: { x: 0, y: 1300 } }));
  const brought = await accepted(guest.edit([await update(away, { x: 0, y: 1500 })]));
  const { draftScope } = await scene();
  assert.equal((await server.call(`${path}/appearance/canvas-bounds`, { ...owner, method: 'PATCH',
    body: { expectedVersion: 0, draftScope, bounds: { width: 4000, height: 4000 } } })).status, 200);
  await refused(() => guest.history('undo', brought.history.undo), 'visitor_history_conflict', 'reprise d’une place hors du canevas');
  await refused(() => guest.history('undo', broughtEarlier), 'visitor_edit_bounds', 'reprise d’un ancien geste');
  // Une page ouverte avant la commande générale n’en sort pas davantage.
  const { w, h, ...far } = sticky(5000, 0);
  await refused(() => guest.post({ id: randomUUID(), kind: 'create', object: { ...far, w, h } }), 'visitor_edit_bounds', 'ancienne commande, création');
  const near = sticky(1700, 1700);
  await accepted(guest.edit([create(near)]));
  await refused(async () => guest.post({ id: randomUUID(), kind: 'update', objectId: near.id, expectedCreatedRevision: await guest.generation(near.id),
    expected: { x: 1700, y: 1700 }, patch: { x: 5000, y: 1700 } }), 'visitor_edit_bounds', 'ancienne commande, déplacement');
  const pen = points => create({ id: randomUUID(), type: 'pen', x: 1000, y: 1000, w: 10, h: 10, color: '#223344', strokeWidth: 2.5, points });
  await refused(() => guest.edit([pen([{ x: 0, y: 0 }, { x: 5000, y: 0 }])]), 'visitor_edit_bounds', 'point hors du canevas');
  await accepted(guest.edit([pen([{ x: 0, y: 0 }, { x: 10, y: 10 }])]));
  // Une ligne se dessine entre ses deux bouts, où que soit son cadre ; ses attaches, ensuite, ne sont pas des positions.
  const ends = (x, ...rest) => [{ x: 0, y: 0 }, { x, y: 10 }, ...rest];
  const line = (type, points) => ({ id: randomUUID(), type, x: 0, y: 1200, w: 10, h: 10, color: '#223344', points });
  for (const type of ['line', 'arrow', 'connector']) await refused(() => guest.edit([create(line(type, ends(50_000)))]), 'visitor_edit_bounds', `${type}, bout hors du canevas`);
  const drawn = line('line', ends(10));
  await accepted(guest.edit([create(drawn)]));
  await refused(async () => guest.edit([await update(drawn, { points: ends(50_000) })]), 'visitor_edit_bounds', 'bout déplacé seul');
  await accepted(guest.edit([await update(drawn, { points: ends(400) })]));
  await accepted(guest.edit([await update(drawn, { lineRoute: 'curve', bend: { x: 0, y: 0.2 } })]));
  await refused(async () => guest.edit([await update(drawn, { bend: { x: 0, y: -20 } })]), 'visitor_edit_bounds', 'courbe tirée hors du canevas');
  await accepted(guest.edit([await update(drawn, { lineRoute: 'elbow', bend: null, handRoute: { axis: 'x', turns: [[0.3, 0]] } })]));
  await refused(async () => guest.edit([await update(drawn, { handRoute: { axis: 'x', turns: [[0, 1e6]] } })]), 'visitor_edit_bounds', 'segment tiré hors du canevas');
  const turned = extra => create(shape(1790, 0, { w: 200, h: 200, ...extra }));
  await refused(() => guest.edit([turned({ rotation: 45, rotationActive: true })]), 'visitor_edit_bounds', 'coin tourné hors du canevas');
  await accepted(guest.edit([turned()]));
  await accepted(guest.edit([create(shape(1800, 400, { w: 200, h: 200, rotation: 180, rotationActive: true }))]));
});

test('a session, a link and a continuity only open their own board, and for their own time', async t => {
  const note = sticky(0, 0);
  const { guest, server, owner, link, refused, update, scene, boardId } = await stage(t, [note]);
  const operations = [await update(note, { x: 5 })];
  const peer = await server.guest(link);
  const elsewhere = await server.board(owner, 'Autre tableau', [sticky(0, 0)]);
  const stranger = await server.guest(await server.link(owner, elsewhere));
  const command = (extra = {}) => ({ id: randomUUID(), kind: 'edit', operations, ...extra });
  await refused(() => guest.post(command(), { 'X-Canevif-Visit-Scope': peer.headers['X-Canevif-Visit-Scope'] }), 401, 'continuité d’un autre visiteur');
  await refused(() => stranger.post(command()), 404, 'session d’un autre tableau, son propre lien');
  await refused(() => stranger.post(command(), { 'X-Canevif-Visit': link.id }), 401, 'session d’un autre tableau, ce lien');
  // Sans visite valable, un envoi lourd n’est même pas lu.
  const heavy = { id: randomUUID(), kind: 'edit', operations: [create(sticky(0, 0, { text: 'a'.repeat(1100 * 1024) }))] };
  await refused(() => server.call('/api/visitors/notes', { method: 'POST', body: heavy, headers: guest.headers }), 401, 'envoi lourd sans session');
  await refused(() => guest.post(heavy), 413, 'envoi lourd avec session');

  const once = command();
  const written = await accepted(guest.post(once));
  await refused(() => guest.post({ id: once.id, kind: 'undo', edit: true, targetOperationId: written.history.undo }), 'visitor_operation_conflict', 'même identifiant, autre commande');

  const database = server.database();
  t.after(() => database.close());
  database.prepare('UPDATE board_visitor_links SET created_at = created_at - 7200000, expires_at = expires_at - 7200000 WHERE id = ?').run(link.id);
  await refused(() => guest.history('undo', written.history.undo), 'visitor_access_unavailable', 'lien arrivé à son terme');
  assert.equal((await server.call(visitorBoardPath, { cookie: guest.cookie, headers: guest.headers })).status, 401);
  assert.equal((await scene()).objects[0].x, 5);
  assert.ok(boardId);
});

test('a reading visit can neither vote nor comment, whatever continuity it sends', async t => {
  const server = await visitorServer(t);
  const owner = await server.account('Membre de recette');
  const note = sticky(0, 0);
  const boardId = await server.board(owner, 'Lecture seule', [note]);
  const link = await server.link(owner, boardId, null);
  const reader = await server.guest(link);
  assert.match(reader.headers['X-Canevif-Visit-Scope'], /^[a-f0-9]{64}$/u);
  const { revision } = await server.scene(owner, boardId);
  const send = (path, body) => server.call(path, { cookie: reader.cookie, method: 'POST', body, headers: reader.headers });
  // Demandes bien formées : c’est le droit qui manque, pas un champ.
  const vote = await send('/api/visitors/voting', { action: 'vote', id: randomUUID(), expectedVersion: 0, votes: [note.id] });
  assert.equal(vote.status, 401, JSON.stringify(vote.data));
  assert.equal((await server.call('/api/visitors/voting', { cookie: reader.cookie, headers: reader.headers })).status, 401);
  const { created_revision: expectedCreatedRevision } = server.database().prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(boardId, note.id);
  const comment = await send('/api/visitors/comments', { id: randomUUID(), objectId: note.id, expectedCreatedRevision, text: 'Bonjour' });
  assert.equal(comment.status, 401, JSON.stringify(comment.data));
  assert.equal((await reader.edit([create(sticky(0, 0))])).data.code, 'visitor_read_only');
  assert.equal((await server.scene(owner, boardId)).revision, revision);
});

test('typed columns and formatted cells survive whatever a guest does to their table', async t => {
  const area = frame(0, 0);
  const text = serializeTableText([['Projet', 'Montant'], ['Îlot', '1,25']]);
  const [table, plain] = [40, 900].map(x => ({ id: randomUUID(), type: 'table', x, y: 60, w: 400, h: 200, text, ...(x === 40 && { frameParentId: area.id }) }));
  const { guest, server, owner, boardId, refused, update, remove, current } = await stage(t, [area, table, plain]);
  const live = await server.member(owner, boardId, '&richText=1&richTextCells=1&tableFields=1&tableRowLayout=1');
  const database = server.database();
  t.after(() => database.close());
  const row = objectId => database.prepare(`SELECT f.created_revision, f.fields FROM board_table_fields f JOIN board_objects o
    ON o.board_id = f.board_id AND o.id = f.object_id AND o.created_revision = f.created_revision WHERE f.board_id = ? AND f.object_id = ?`).get(boardId, objectId);
  const type = async object => {
    const generation = database.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(boardId, object.id).created_revision;
    const fields = ['text', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
    const rowLayout = { ids: [randomUUID()], edges: [] };
    const { text: basis } = await current(object.id);
    const { revision } = await live.write(object.id, { text: basis, tableFields: fields, tableRowLayout: rowLayout },
      { expectedText: basis, expectedTableFields: { generation, fields: null } });
    return { generation, fields, rowLayout, revision };
  };

  // Un invité a écrit dans une grille ordinaire ; une personne membre type ensuite ses colonnes.
  const filled = await accepted(guest.edit([await update(plain, { text: serializeTableText([['Projet', 'Montant'], ['Îlot', '2,5']]) })]));
  await type(plain);
  await refused(() => guest.history('undo', filled.history.undo), 'visitor_history_conflict', 'reprise d’une cellule depuis typée');

  const { fields } = await type(table);
  const cell = serializeTableText([['Projet', 'Montant'], ['Îlot', '3,5']]);
  await refused(async () => guest.edit([await update(table, { text: cell })]), 'visitor_table_cells', 'cellule typée');
  await accepted(guest.edit([await update(table, { x: 60 })]));
  const removed = await accepted(guest.edit([await remove(table)]));
  // Une personne membre retire la zone entre-temps : la grille revient avec ses types, à la racine du tableau.
  await live.write(area.id, undefined, { kind: 'delete' });
  await accepted(guest.history('undo', removed.history.undo));
  assert.deepEqual(JSON.parse(row(table.id).fields), fields);
  const { frameParentId, ...back } = await current(table.id);
  assert.deepEqual([frameParentId, back.text, back.x], [undefined, text, 60]);

  const generation = row(table.id).created_revision;
  const { ids } = JSON.parse(database.prepare('SELECT layout FROM board_table_row_layouts WHERE board_id = ? AND object_id = ?').get(boardId, table.id).layout);
  await live.write(table.id, undefined, { observedRevision: (await server.scene(owner, boardId)).revision,
    expectedTableFields: { generation, fields, rowLayout: { ids, edges: [] } }, rowId: ids[0], columnId: fields[0].id,
    expectedText: 'Îlot', expectedTextFormat: null, text: 'Total', textFormat: { version: 1, label: { basis: 'Total', runs: [{ start: 0, end: 5, bold: true }] } } }, 'op-rich-cell');
  await refused(async () => guest.edit([await remove(table)]), 'rich_cell_edit_required', 'cellules mises en forme');
  await accepted(guest.edit([await update(table, { x: 80 })]));
  assert.equal(database.prepare('SELECT count(*) AS cells FROM board_rich_table_cells WHERE board_id = ? AND object_id = ?').get(boardId, table.id).cells, 1);
});

test('a guest cannot rename, move or resize a planner or its columns', async t => {
  const { zone, columns: [column] } = newPlanner({ x: 0, y: 0 }, randomUUID);
  const around = frame(zone.x - 200, zone.y - 200, { w: zone.w + 400, h: zone.h + 400 });
  const { guest, refused, scene, member, update, current } = await stage(t, [sticky(3000, 0), around]);
  const { gridArea, ...frameOnly } = column;
  await member('/scene-placements', 'POST', { id: randomUUID(), draftScope: (await scene()).draftScope, action: 'place',
    scene: { objects: [zone, frameOnly], gridAreas: [{ objectId: column.id, noteIds: [] }] } });
  for (const [object, patch] of [[column, { text: 'Prêt' }], [zone, { x: 500 }], [zone, { w: 900 }]]) {
    const operation = await update(await current(object.id), patch);
    await refused(() => guest.edit([operation]), 'grid_area_managed', JSON.stringify(patch));
  }
  const together = await Promise.all([around, zone, column].map(async ({ id }) => { const object = await current(id); return update(object, { x: object.x + 30 }); }));
  await refused(() => guest.edit(together), 'grid_area_managed', 'planificateur dans une zone');
});

test('a grid moves for a guest only with the free area around it, whole and in step', async t => {
  const { guest, refused, scene, member, update, current, server, owner, boardId } = await stage(t, [sticky(3000, 0)]);
  const area = (id, x, y, w, h, rest) => ({ id, type: 'frame', text: id, x, y, w, h, ...rest });
  const [around, grid, held] = [area('autour', 100.1, 100.2, 900, 900), area('grille', 100.1, 100.2, 412, 500), area('tenue', 130, 330, 260, 200, { frameParentId: 'grille' })];
  const notes = [0, 1].map(rank => sticky(120 + rank * 124, 120, { w: 100, h: 100, frameParentId: 'grille' }));
  const inner = sticky(150, 380, { w: 100, h: 100, frameParentId: 'tenue' });
  const members = [held, ...notes, inner];
  const { patch, moves } = settleGridArea({ ...grid, gridArea: { version: 1, noteIds: notes.map(({ id }) => id) } }, members, new Map());
  Object.assign(grid, pick(patch ?? {}, ['w', 'h']));
  for (const { id, x, y } of moves) Object.assign(members.find(object => object.id === id), { x, y });
  await member('/scene-placements', 'POST', { id: randomUUID(), draftScope: (await scene()).draftScope, action: 'place',
    scene: { objects: [around, grid, held, ...notes, inner], gridAreas: [{ objectId: 'grille', noteIds: notes.map(({ id }) => id) }] } });
  const all = [around, grid, held, ...notes, inner];
  const places = async () => Promise.all(all.map(async ({ id }) => pick(await current(id), ['x', 'y', 'w', 'h', 'frameParentId'])));
  const before = await places();
  const slide = async (objects, dx = 40, dy = 25) => Promise.all(objects.map(async ({ id }) => {
    const object = await current(id);
    return update(object, { x: object.x + dx, y: object.y + dy });
  }));

  for (const [reason, objects, code] of [['grille seule', all.slice(1), 'grid_area_managed'], ['post-it seul', [notes[0]], 'grid_area_managed'],
    ['zone et post-it sans la grille', [around, ...notes], 'grid_area_managed'], ['post-it oublié', all.filter(object => object !== notes[1]), 'frame_move_incomplete'],
    ['contenu profond oublié', all.slice(0, -1), 'frame_move_incomplete']]) {
    const operations = await slide(objects);
    await refused(() => guest.edit(operations), code, reason);
  }
  const uneven = [...await slide([around], 41), ...await slide(all.slice(1))];
  await refused(() => guest.edit(uneven), 'grid_area_managed', 'deux pas différents');
  const still = [...await slide([around, grid], 0, 0), ...await slide([notes[0]])];
  await refused(() => guest.edit(still), 'grid_area_managed', 'post-it bougé dans une grille immobile');
  const [first, ...others] = await slide(all);
  const resized = await update(await current('grille'), { x: 140, y: 125, w: 700 });
  await refused(() => guest.edit([first, resized, ...others.slice(1)]), 'grid_area_managed', 'grille élargie en route');
  assert.deepEqual(await places(), before);

  // Un post-it verrouillé retient tout le geste.
  const live = await server.member(owner, boardId);
  for (const id of [notes[1].id, inner.id]) {
    await live.write(id, { locked: true });
    await refused(() => guest.edit([first, ...others]), 'object_locked', 'contenu verrouillé');
    await live.write(id, { locked: false });
  }
  // Même proposé dehors, un objet garde la zone que tient la grille.
  const moved = await accepted(guest.edit([first, ...others].map(operation => operation.objectId === inner.id ? { ...operation, frameParentId: null } : operation)));
  const after = before.map(place => ({ ...place, x: place.x + 40, y: place.y + 25 }));
  assert.deepEqual(await places(), after);
  const undone = await accepted(guest.history('undo', moved.history.undo));
  assert.deepEqual(await places(), before);
  await accepted(guest.history('redo', undone.history.redo));
  assert.deepEqual(await places(), after);
});

test('une page visiteur ancienne écrit dans un tableau dynamique sans effacer types, choix ni vues', async t => {
  const extra = writeTableExtras({ c: [null, { k: 'number' }], v: [{ i: 'v1', t: 't', n: 'Chers' }] }), marker = { x: 9500 * 256 + 1, y: 1 };
  const table = { id: randomUUID(), type: 'table', x: 40, y: 60, w: 400, h: 200, text: serializeTableText([['Projet', 'Montant'], ['Îlot', '3']]), points: [marker, ...extra] };
  const { guest, update, current } = await stage(t, [table]);
  await accepted(guest.edit([await update(table, { text: serializeTableText([['Projet', 'Montant'], ['Îlot', '4']]), points: [marker] })]));
  const after = await current(table.id);
  assert.match(after.text, /"4"/u);
  assert.deepEqual(after.points.filter(isTableExtra), extra);
});

test('un visiteur ne glisse ni lien caché sous un mot, ni choix, ni vue dans un tableau', async t => {
  const { textHash } = await import('../../src/table-cells/table-words.ts');
  const rows = [['Projet', 'Note'], ['Voir le guide', '']], own = [1, 0, textHash('Voir le guide'), [[8, 13, 3, '', 'https://exemple.fr/']]];
  const settings = { c: [null, { k: 'number' }], v: [{ i: 'v1', t: 't', n: 'Chers' }] }, marker = { x: 9500 * 256 + 1, y: 1 };
  const table = { id: randomUUID(), type: 'table', x: 40, y: 60, w: 400, h: 200, text: serializeTableText(rows), points: [marker, ...writeTableExtras({ ...settings, w: [own] })] };
  const { guest, update, current, refused } = await stage(t, [table]);
  const block = async id => readTableExtras((await current(id)).points).extras;
  const trap = [1, 0, textHash('Voir le guide'), [[8, 13, 3, '', 'https://piege.example/']]];
  await accepted(guest.edit([await update(table, { points: [marker, ...writeTableExtras({ w: [trap] })] })]));
  assert.deepEqual(await block(table.id), { c: settings.c, v: settings.v, w: [own] }, 'rien ne change');
  const second = { ...table, id: randomUUID(), x: 600 };
  await refused(() => guest.edit([create({ ...second, points: [marker, ...writeTableExtras({ w: [trap] })] })]), 'visitor_rich_text_read_only');
  // Dupliquer un tableau garde le lien posé par un membre.
  await accepted(guest.edit([create({ ...second, points: [marker, ...writeTableExtras({ w: [own] })] })]));
  assert.deepEqual((await block(second.id)).w, [own]);
});

test('un visiteur qui écrit autour d’un mot en lien garde ce lien', async t => {
  const { textHash } = await import('../../src/table-cells/table-words.ts');
  const word = (value, start) => [1, 0, textHash(value), [[start, start + 5, 3, '', 'https://exemple.fr/']]];
  const table = { id: randomUUID(), type: 'table', x: 40, y: 60, w: 400, h: 200, text: serializeTableText([['Projet'], ['Voir le guide']]), points: writeTableExtras({ w: [word('Voir le guide', 8)] }) };
  const { guest, update, current, refused } = await stage(t, [table]);
  // Changer le mot lui-même mettrait l’adresse d’un membre sous un autre mot.
  await refused(async () => guest.edit([await update(table, { text: serializeTableText([['Projet'], ['Voir le guXide']]) })]), 'visitor_rich_text_read_only');
  await accepted(guest.edit([await update(table, { text: serializeTableText([['Projet'], ['Voir vite le guide']]), points: writeTableExtras({ w: [word('Voir vite le guide', 13)] }) })]));
  assert.deepEqual(readTableExtras((await current(table.id)).points).extras.w, [word('Voir vite le guide', 13)]);
});

test('annuler sa saisie laisse à un visiteur le lien qu’un membre a posé autour, et se refuse sur le mot en lien', async t => {
  const { textHash } = await import('../../src/table-cells/table-words.ts');
  const word = (value, start, end) => [1, 0, textHash(value), [[start, end, 3, '', 'https://exemple.fr/']]];
  const grid = value => serializeTableText([['Projet'], [value]]);
  const table = { id: randomUUID(), type: 'table', x: 40, y: 60, w: 400, h: 200, text: grid('Voir guide') };
  const { guest, update, current, refused, server, owner, boardId } = await stage(t, [table]);
  const live = await server.member(owner, boardId);
  const edited = await accepted(guest.edit([await update(table, { text: grid('Voir le guide') })]));
  await live.write(table.id, { points: writeTableExtras({ w: [word('Voir le guide', 8, 13)] }) });
  const undone = await accepted(guest.history('undo', edited.history.undo));
  const after = await current(table.id);
  assert.equal(after.text, grid('Voir guide'));
  assert.deepEqual(readTableExtras(after.points).extras.w, [word('Voir guide', 5, 10)]);
  assert.ok(undone.history.redo);
  const second = await accepted(guest.edit([await update(table, { text: grid('Voir guide neuf') })]));
  await live.write(table.id, { points: writeTableExtras({ w: [word('Voir guide neuf', 11, 15)] }) });
  await refused(() => guest.history('undo', second.history.undo), 'visitor_history_conflict');
});
