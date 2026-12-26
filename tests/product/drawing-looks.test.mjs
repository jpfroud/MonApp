import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { connectedShapePair } from '../../server/connected-shape.mjs';
import { drawingLookFields, figureShapes, lineTips } from '../../server/drawing-looks.mjs';
import { boardObjectInput, operationInput } from '../../server/validation.mjs';
import { boardSelectionMermaid } from '../../src/board-mermaid-export.ts';
import { boardSelectionVisio } from '../../src/board-visio-export.ts';
import { connectionGeometry, connectionStrokeHit } from '../../src/connection-line.ts';
import { bareFigure, figureDetails, figureTextAreas, figureVertices, shapeCreation, shapeFields, shownShape } from '../../src/figure-shapes.ts';
import { applyBoardObjectPatch } from '../../src/model.ts';
import { accepted, create, visitorWorkshop } from '../support/visitor-guests.mjs';
import { account, connectBoard, request, startServer } from './support.mjs';

const hook = registerHooks({
  resolve(specifier, context, next) {
    const local = /^\.\.?\//u.test(specifier) && !/\.\w+$/u.test(specifier) && context.parentURL?.includes('/src/');
    return next(local ? `${specifier}.ts` : specifier, context);
  },
});
const { renderBoardSvg } = await import('../../src/board-svg.ts');
const { buildEditablePowerPointScene } = await import('../../src/board-pptx-editable-scene.ts');
const { bendGrip, draggedBend } = await import('../../src/line-bend.ts');
const { dashOf, dashPatch, endOf, endPatch } = await import('../../src/object-bar/line-choices.ts');
hook.deregister();

const line = { id: 'line', type: 'connector', x: 0, y: 0, w: 300, h: 0, points: [{ x: 0, y: 0 }, { x: 300, y: 0 }], strokeWidth: 2 };
const rect = { id: 'rect', type: 'rect', shape: 'rectangle', x: 0, y: 0, w: 200, h: 100 };
const geometryOf = object => connectionGeometry(object, new Map());
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} au lieu de ${expected}`);
const middleOf = ({ points: [a, b, c, d] }) => ({ x: (a.x + 3 * b.x + 3 * c.x + d.x) / 8, y: (a.y + 3 * b.y + 3 * c.y + d.y) / 8 });

test('un bout varié tient au bout du trait, qui s’arrête à son bord', () => {
  for (const tip of lineTips) {
    const { tips, heads, drawn, bounds, end } = geometryOf({ ...line, lineEndArrow: 'arrow', endTip: tip });
    assert.equal(tips.length, tip === 'bar' ? 0 : 1);
    assert.equal(heads.length, tip === 'bar' ? 1 : 0);
    for (const point of tips[0]?.points ?? heads[0]) assert.ok(point.x <= end.x + 0.01 && point.x >= bounds.x && point.y >= bounds.y && point.y <= bounds.y + bounds.h);
    if (tips[0]) assert.ok(drawn.points.at(-1).x < end.x - 5);
    assert.equal(tips[0]?.filled, tip === 'bar' ? undefined : tip !== 'open-triangle');
  }
  // Le champ ne compte qu’avec la flèche qui l’accompagne.
  assert.deepEqual(geometryOf({ ...line, lineEndArrow: 'none', endTip: 'circle' }).tips, []);
  assert.equal(geometryOf({ ...line, type: 'line', endTip: 'circle' }).tips.length, 0);
  const both = geometryOf({ ...line, lineStartArrow: 'arrow', startTip: 'diamond', endTip: 'triangle' });
  assert.equal(both.tips.length, 2);
  assert.ok(both.drawn.points[0].x > 5 && both.drawn.points.at(-1).x < 295);
  assert.ok(connectionStrokeHit({ x: 290, y: 12 }, both, 1), 'le bout se touche');
  // Un trait épais grossit son bout ; un trait court le borne.
  const width = object => { const [tip] = geometryOf(object).tips; return 300 - Math.min(...tip.points.map(({ x }) => x)); };
  assert.ok(width({ ...line, strokeWidth: 16, endTip: 'triangle' }) > width({ ...line, endTip: 'triangle' }) * 2);
  const short = geometryOf({ ...line, w: 30, points: [{ x: 0, y: 0 }, { x: 30, y: 0 }], strokeWidth: 16, lineStartArrow: 'arrow', startTip: 'circle', endTip: 'circle' });
  assert.ok(short.drawn.points[0].x < short.drawn.points.at(-1).x);
});

test('les tirets espacés laissent plus de vide que les tirets', () => {
  assert.deepEqual(geometryOf({ ...line, linePattern: 'dashed' }).dash, [8, 6]);
  assert.deepEqual(geometryOf({ ...line, linePattern: 'dashed', dashGap: 'wide' }).dash, [8, 16]);
  assert.deepEqual(geometryOf({ ...line, linePattern: 'solid', dashGap: 'wide' }).dash, []);
});

test('la courbure garde sa forme quand les bouts bougent, et son libellé suit', () => {
  const curved = { ...line, text: 'Lien', lineRoute: 'curve', bend: { x: 0, y: 0.5 } };
  const { path, labelCenter, start, end } = geometryOf(curved);
  assert.deepEqual([start, end], [{ x: 0, y: 0 }, { x: 300, y: 0 }]);
  near(middleOf(path).x, 150); near(middleOf(path).y, 150);
  assert.deepEqual(labelCenter, { x: 150, y: 150 });
  const turned = geometryOf({ ...curved, points: [{ x: 0, y: 0 }, { x: 0, y: 600 }] });
  near(middleOf(turned.path).x, -300); near(middleOf(turned.path).y, 300);
  assert.equal(geometryOf({ ...curved, lineRoute: 'straight' }).path.kind, 'polyline');
  assert.deepEqual(geometryOf({ ...line, lineRoute: 'curve', bend: { x: 0, y: 0 } }).path.points.map(({ y }) => y), [0, 0, 0, 0]);
  // Deux courbes de la même paire et des côtés choisis prennent aussi leur courbure.
  const other = { ...rect, id: 'other', x: 500, y: 300 };
  const linked = { ...line, fromId: rect.id, toId: other.id, lineAnchors: 'outline', lineRoute: 'curve' };
  for (const more of [{}, { points: [...line.points, { x: 0, y: 1 }, { x: -1, y: 0 }] }]) {
    const pair = [{ ...linked, ...more }, { ...linked, id: 'twin' }];
    const scene = new Map([rect, other, ...pair].map(object => [object.id, object]));
    const plain = connectionGeometry(pair[0], scene);
    const bent = connectionGeometry({ ...pair[0], bend: { x: 0.1, y: 0.4 } }, scene);
    const chord = { x: bent.end.x - bent.start.x, y: bent.end.y - bent.start.y };
    near(middleOf(bent.path).x, (bent.start.x + bent.end.x) / 2 + 0.1 * chord.x - 0.4 * chord.y);
    near(middleOf(bent.path).y, (bent.start.y + bent.end.y) / 2 + 0.1 * chord.y + 0.4 * chord.x);
    assert.deepEqual([bent.start, bent.end], [plain.start, plain.end]);
  }
});

test('la poignée suit le pointeur, évite le libellé et rend le tracé d’origine', () => {
  const curve = { ...line, lineRoute: 'curve' }, none = new Map();
  assert.deepEqual(bendGrip(curve, none, 1), { point: { x: 150, y: 0 }, share: 0.5 });
  assert.equal(bendGrip(curve, none, 0.1), undefined, 'trop courte à l’écran');
  assert.equal(bendGrip(line, none, 1), undefined);
  assert.equal(bendGrip({ ...curve, text: 'Un libellé assez long' }, none, 1).share, 0.25);
  for (const share of [0.5, 0.25]) {
    const bend = draggedBend(curve, none, share, { x: 0, y: -60 }, 1);
    const [a, b, c, d] = geometryOf({ ...curve, bend }).path.points, u = 1 - share;
    const reached = u ** 3 * a.y + 3 * u * u * share * b.y + 3 * u * share * share * c.y + share ** 3 * d.y;
    assert.ok(Math.abs(reached + 60) < 0.2, 'au millième de la corde près');
  }
  const bent = { ...curve, bend: { x: 0, y: 0.3 } };
  assert.equal(draggedBend(bent, none, 0.5, { x: 2, y: -88 }, 1), null);
  assert.deepEqual(draggedBend({ ...curve, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }, none, 0.5, { x: 0, y: 5000 }, 1), { x: 0, y: 20 });
});

test('chaque réglage garde une valeur que la version précédente connaît', () => {
  assert.deepEqual(endPatch(line, 'finish', 'circle'), { lineEndArrow: 'arrow', endTip: 'circle' });
  const tipped = applyBoardObjectPatch(line, endPatch(line, 'finish', 'circle'));
  assert.equal(endOf(tipped, 'finish'), 'circle');
  assert.deepEqual(endPatch(tipped, 'finish', 'arrow'), { lineEndArrow: 'arrow', endTip: null });
  const plain = applyBoardObjectPatch(tipped, endPatch(tipped, 'finish', 'arrow'));
  assert.equal(Object.hasOwn(plain, 'endTip'), false);
  assert.deepEqual(endPatch(line, 'start', 'arrow'), { lineStartArrow: 'arrow' }, 'rien de nouveau pour un serveur ancien');
  const spaced = applyBoardObjectPatch(line, dashPatch(line, 'spaced'));
  assert.deepEqual([spaced.linePattern, dashOf(spaced), dashPatch(spaced, 'dotted')], ['dashed', 'spaced', { linePattern: 'dotted', dashGap: null }]);
  assert.deepEqual(dashPatch(line, 'dashed'), { linePattern: 'dashed' });
  for (const [figure, shape] of Object.entries(figureShapes)) {
    assert.deepEqual(shapeCreation(figure), { shape, figure, ...(bareFigure(figure) && { fill: '#ffffff00' }) });
    const drawn = { ...rect, ...shapeCreation(figure) };
    assert.equal(shownShape(drawn), figure);
    // Une version précédente a changé la forme : elle seule compte.
    assert.equal(shownShape({ ...drawn, shape: 'star' }), 'star');
    assert.deepEqual(shapeFields('star', drawn), { shape: 'star', figure: null });
  }
  assert.deepEqual(shapeFields('star', rect), { shape: 'star' });
});

test('les silhouettes tiennent dans leur boîte et une liaison s’arrête à leur bord', () => {
  for (const [figure, vertices] of Object.entries(figureVertices)) {
    const points = [...vertices, ...(figureDetails[figure] ?? []).flatMap(detail => detail.points)];
    for (const axis of [0, 1]) {
      const values = points.map(point => point[axis]);
      assert.ok(Math.min(...values) >= -1e-9 && Math.min(...values) < 0.01 && Math.max(...values) <= 1 + 1e-9 && Math.max(...values) > 0.99, `${figure} remplit sa boîte`);
    }
    const [x, y, w, h] = figureTextAreas[figure];
    assert.ok(x >= 0 && y >= 0 && x + w <= 1 && y + h <= 1);
  }
  const cylinder = { ...rect, ...shapeCreation('cylinder') }, cloud = { ...rect, ...shapeCreation('cloud') };
  const target = { ...rect, id: 'far', x: 600 };
  const startOf = (from, more) => connectionGeometry({ ...line, fromId: from.id, toId: 'far', lineAnchors: 'outline', ...more }, new Map([[from.id, from], ['far', target]])).start;
  near(startOf(cylinder).x, 200); near(startOf(cylinder).y, 50);
  assert.ok(startOf(cloud).x > 185 && startOf(cloud).x <= 200);
  const north = { points: [...line.points, { x: 0, y: -1 }, { x: 0, y: 0 }] };
  near(startOf(cylinder, north).y, 0);
  assert.ok(startOf({ ...cylinder, turned: true, rotation: 90 }).x < 200);
});

test('les exports dessinent la silhouette et le bout, ou refusent de les perdre', async () => {
  const svg = await renderBoardSvg([{ ...rect, ...shapeCreation('cylinder'), text: 'Base' }, { ...line, y: 200, endTip: 'diamond', lineRoute: 'curve', bend: { x: 0, y: 0.4 } }]).text();
  assert.match(svg, /<polygon[^>]*>.*<polyline[^>]*fill="none"/su);
  assert.match(svg, / Z" fill="#[\da-f]{6}"/u);
  const nodes = [{ ...rect, text: 'A' }, { ...rect, id: 'b', x: 500, text: 'B' }], link = { ...line, fromId: 'rect', toId: 'b', lineRoute: 'straight' };
  for (const write of [boardSelectionMermaid, boardSelectionVisio]) {
    assert.ok(write([...nodes, link]));
    assert.throws(() => write([...nodes, { ...link, endTip: 'circle' }]));
    assert.throws(() => write([{ ...nodes[0], ...shapeCreation('cloud') }, nodes[1], link]));
  }
  const zone = { id: 'zone', type: 'frame', x: -10, y: -10, w: 400, h: 300, text: 'Zone' };
  const inside = { ...rect, frameParentId: 'zone', fill: '#ffffff' };
  assert.equal(buildEditablePowerPointScene([zone, inside], undefined, new Set())[0].shapes.length, 1);
  assert.throws(() => buildEditablePowerPointScene([zone, { ...inside, ...shapeCreation('cylinder') }], undefined, new Set()), /n’est pas une forme compatible/u);
  // Prolonger une forme garde sa silhouette.
  const [next] = connectedShapePair({ ...rect, ...shapeCreation('cloud') }, 'right', 'next', 'link');
  assert.deepEqual([next.shape, next.figure], ['ellipse', 'cloud']);
});

test('les valeurs reçues sont une liste fermée, chacune sur ses objets', () => {
  const update = patch => operationInput({ id: randomUUID(), kind: 'update', objectId: 'a', patch });
  const values = { startTip: 'bar', endTip: 'circle', dashGap: 'wide', bend: { x: 0.2, y: -20 }, handRoute: { from: 0.2, axis: 'x', turns: [[0.5, 12]] }, figure: 'cloud' };
  assert.deepEqual(Object.keys(values), drawingLookFields);
  for (const [field, value] of Object.entries(values)) {
    const [own, wrong] = field === 'figure' ? [rect, line] : [line, rect];
    assert.deepEqual(boardObjectInput({ ...own, [field]: value })[field], value);
    assert.equal(Object.hasOwn(boardObjectInput({ ...own, [field]: null }), field), false);
    assert.throws(() => boardObjectInput({ ...wrong, [field]: value }), { code: 'invalid_request' });
    assert.equal(update({ [field]: null }).patch[field], null);
    for (const refused of ['autre', true, {}, 3]) assert.throws(() => update({ [field]: refused }), { code: 'invalid_request' });
  }
  for (const bend of [{ x: 21, y: 0 }, { x: 0, y: Infinity }, { x: 0 }, { x: 0, y: 0, z: 0 }]) assert.throws(() => update({ bend }), { code: 'invalid_request' });
});

test('le serveur garde les réglages, les efface à la demande et les refuse sans droit', async t => {
  const app = await startServer(':memory:', { staticDir: null });
  const peers = [];
  t.after(async () => { await Promise.all(peers.map(peer => peer.close())); await app.close(); });
  const owner = await account(app.url, 'Trait propriétaire'), reader = await account(app.url, 'Trait lecture');
  const call = (path, method, body) => request(app.url, path, { cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id } });
  const boardId = (await call('/api/boards/import', 'POST', { name: 'Traits', objects: [rect, line] })).data.board.id;
  await call(`/api/boards/${boardId}/share`, 'POST', { email: reader.email, role: 'viewer' });
  const connect = async actor => {
    const peer = connectBoard(app.url, boardId, actor.cookie, [['account', actor.id]]);
    peers.push(peer);
    await peer.open;
    const { draftScope } = await peer.next(message => message.type === 'snapshot');
    return async (objectId, patch) => {
      const op = { id: randomUUID(), kind: 'update', objectId, patch };
      peer.send({ type: 'op', draftScope, op });
      return peer.next(message => message.op?.id === op.id || message.opId === op.id);
    };
  };
  const send = await connect(owner), refused = await connect(reader);
  const read = async id => (await call(`/api/boards/${boardId}`, 'GET')).data.objects.find(object => object.id === id);
  assert.equal((await refused(line.id, { bend: { x: 0, y: 1 } })).code, 'forbidden');
  const look = { lineEndArrow: 'arrow', endTip: 'diamond', linePattern: 'dashed', dashGap: 'wide', lineRoute: 'curve', bend: { x: 0, y: 0.5 } };
  assert.equal((await send(line.id, look)).type, 'op');
  assert.equal((await send(rect.id, shapeCreation('cylinder'))).type, 'op');
  assert.deepEqual(await read(line.id), { ...line, ...look });
  assert.equal((await send(rect.id, { endTip: 'bar' })).code, 'invalid_request');
  assert.equal((await send(line.id, { figure: 'cloud' })).code, 'invalid_request');
  assert.equal((await send(line.id, { endTip: null, dashGap: null, bend: null })).type, 'op');
  const cleared = await read(line.id);
  assert.ok(['endTip', 'dashGap', 'bend'].every(field => !Object.hasOwn(cleared, field)));
  assert.equal((await send(rect.id, { shape: 'star', figure: null })).type, 'op');
  assert.deepEqual(await read(rect.id), { ...rect, shape: 'star' });
});

test('un invité règle bout, courbure et silhouette, puis annule', async t => {
  const { guest, current } = await visitorWorkshop(t);
  assert.equal((await guest.read()).contribution.drawingChoices, true);
  const shape = { ...rect, id: randomUUID(), ...shapeCreation('cloud') }, link = { ...line, id: randomUUID(), y: 300 };
  const made = await accepted(guest.edit([create(shape), create(link)]));
  assert.equal((await current(shape.id)).figure, 'cloud');
  const generations = new Map(made.objects);
  const patch = { lineRoute: 'curve', bend: { x: 0, y: 0.4 }, lineEndArrow: 'arrow', endTip: 'bar' };
  const changed = await accepted(guest.edit([{ kind: 'update', objectId: link.id, createdRevision: generations.get(link.id),
    expected: { lineRoute: null, bend: null, lineEndArrow: null, endTip: null }, patch }]));
  assert.deepEqual((await current(link.id)).bend, patch.bend);
  await accepted(guest.history('undo', changed.history.undo));
  assert.deepEqual(await current(link.id), link);
});

test('crochets et accolades n’ont que leurs traits, sans contour ni fond', async () => {
  assert.deepEqual(Object.keys(figureShapes).filter(bareFigure), ['brackets', 'braces']);
  for (const figure of ['brackets', 'braces']) {
    const svg = await renderBoardSvg([{ ...rect, ...shapeCreation(figure), stroke: '#112233', text: 'Note' }]).text();
    assert.doesNotMatch(svg.match(/<polygon[^>]*>/u)[0], /stroke="/u);
    assert.equal(svg.match(/<polyline[^>]*stroke="#112233"/gu).length, figureDetails[figure].length);
  }
});
