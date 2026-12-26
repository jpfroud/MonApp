import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { connectedShapeBatchType, connectedShapeGuardInput, connectedShapePair } from '../../server/connected-shape.mjs';
import { boardObjectInput } from '../../server/validation.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const sourceDirectory = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sourceDirectory) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
      const typescript = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(typescript)) return nextResolve(typescript.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { connectorSidePoints, connectorSides, sideMiddle, sidedConnectorRoute } = await import('../../src/connector-route.ts');
const { connectionGeometry } = await import('../../src/connection-line.ts');
const { copyObjects } = await import('../../src/clipboard.ts');
const { connectionPointAt, connectionPoints, connectionSnapAt, hasConnectionPoints, rotationCornerAt } = await import('../../src/selection-marks.ts');
hook.deregister();

const source = { id: 'source', type: 'rect', x: 0, y: 0, w: 100, h: 80 };
const target = { id: 'cible', type: 'rect', x: 300, y: 200, w: 120, h: 60 };
const link = (from, to, fields = {}) => ({ id: 'lien', type: 'connector', x: 50, y: 40, w: 310, h: 190, fromId: source.id, toId: target.id,
  lineAnchors: 'outline', points: [{ x: 0, y: 0 }, { x: 310, y: 190 }, ...connectorSidePoints(from, to)], ...fields });
const near = (actual, expected) => {
  for (const axis of ['x', 'y']) assert.ok(Math.abs(actual[axis] - expected[axis]) < 1e-6, `${JSON.stringify(actual)} vs ${JSON.stringify(expected)}`);
};
const inside = (a, b, { x, y, w, h }) => Math.max(a.x, b.x) > x + 1 && Math.min(a.x, b.x) < x + w - 1
  && Math.max(a.y, b.y) > y + 1 && Math.min(a.y, b.y) < y + h - 1;

test('the attachment sides travel with the line and an older line keeps its automatic anchors', () => {
  assert.deepEqual(connectorSides(link('e', 'n')), ['e', 'n']);
  assert.deepEqual(connectorSides(link('e', undefined)), ['e', undefined]);
  assert.equal(connectorSides(link(undefined, undefined)), undefined);
  assert.equal(connectorSides({ ...link('e', 'n'), points: [{ x: 0, y: 0 }, { x: 310, y: 190 }] }), undefined);
  assert.deepEqual(boardObjectInput(link('e', 'n')), link('e', 'n'));
  assert.equal(sidedConnectorRoute(link(undefined, undefined), source, target), undefined);

  const [from, to, copy] = copyObjects([source, target, link('s', 'w')]);
  assert.deepEqual([copy.fromId, copy.toId], [from.id, to.id]);
  assert.deepEqual(connectorSides(copy), ['s', 'w']);
});

test('a line leaves and reaches the middle of the chosen sides, even when a shape turns', () => {
  const { path } = sidedConnectorRoute(link('e', 'n'), source, target);
  near(path.points[0], sideMiddle(source, 'e'));
  near(path.points.at(-1), sideMiddle(target, 'n'));

  const turned = { ...target, rotation: 90, rotationActive: true };
  const end = sidedConnectorRoute(link('e', 'n'), source, turned).path.points.at(-1);
  near(end, { x: 390, y: 230 });

  const automatic = sidedConnectorRoute(link('e', undefined), source, target);
  assert.ok(['n', 'w'].some(side => { const middle = sideMiddle(target, side); const last = automatic.path.points.at(-1);
    return Math.abs(middle.x - last.x) < 1e-6 && Math.abs(middle.y - last.y) < 1e-6; }), 'the free end faces the source');
  assert.deepEqual(connectionGeometry(link('e', 'n'), new Map([source, target].map(object => [object.id, object]))).path, sidedConnectorRoute(link('e', 'n'), source, target).path);
});

test('an elbow stays orthogonal, leaves the shapes straight ahead and goes around them', () => {
  for (const from of ['n', 'e', 's', 'w']) for (const to of ['n', 'e', 's', 'w']) {
    const { points } = sidedConnectorRoute(link(from, to, { lineRoute: 'elbow' }), source, target).path;
    near(points[0], sideMiddle(source, from));
    near(points.at(-1), sideMiddle(target, to));
    for (let index = 1; index < points.length; index += 1) {
      const a = points[index - 1], b = points[index];
      assert.ok(Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6, `${from}→${to} has a slanted segment`);
      assert.ok(!inside(a, b, source) && !inside(a, b, target), `${from}→${to} crosses a shape: ${JSON.stringify(points)}`);
    }
    const [leave, next] = points;
    const heading = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] }[from];
    assert.ok((next.x - leave.x) * heading[0] + (next.y - leave.y) * heading[1] > 0, `${from}→${to} leaves backwards`);
  }
});

test('a curve leaves and arrives perpendicular to the chosen sides', () => {
  const { path } = sidedConnectorRoute(link('e', 'n', { lineRoute: 'curve' }), source, target);
  assert.equal(path.kind, 'curve');
  const [start, first, last, end] = path.points;
  assert.equal(first.y, start.y);
  assert.ok(first.x > start.x);
  assert.equal(last.x, end.x);
  assert.ok(last.y < end.y);
});

test('the four connection points follow the shape on screen and catch a nearby pointer', () => {
  const camera = { x: 40, y: 10, zoom: 2 };
  const points = connectionPoints(source, camera);
  assert.deepEqual(points.n, { x: 140, y: -6 });
  assert.deepEqual(points.e, { x: 256, y: 90 });
  assert.equal(connectionPointAt(source, camera, { x: 262, y: 94 }), 'e');
  assert.equal(connectionPointAt(source, camera, { x: 300, y: 94 }), undefined);
  assert.equal(connectionSnapAt(source, camera, { x: 238, y: 92 }), 'e');
  assert.equal(connectionSnapAt(source, camera, { x: 140, y: 90 }), undefined);

  assert.equal(hasConnectionPoints(source, 0.3), false);
  assert.equal(connectionPointAt(source, { ...camera, zoom: 0.3 }, { x: 70, y: 10 }), undefined);
  assert.equal(hasConnectionPoints({ ...source, type: 'frame' }, 1), false);
  assert.equal(hasConnectionPoints({ ...source, opacity: 0 }, 1), false);

  // Une forme tourne depuis l'extérieur de ses coins, jamais depuis un bord ou l'intérieur.
  const corner = (x, y) => rotationCornerAt(source, camera, { x: 240 + x, y: 170 + y });
  assert.equal(Math.round(corner(10, 10)), 45);
  assert.equal(corner(10, -20), undefined);
  assert.equal(corner(-10, -10), undefined);
  assert.equal(corner(60, 60), undefined);
});

test('a pair dropped on the board keeps the drawn line and the neutral look of a new shape', () => {
  const line = { route: 'elbow', endArrow: 'arrow', side: 'e' };
  const [shape, connector] = connectedShapePair(source, { x: 300, y: 60, target: 'rect', line }, 'nouvelle', 'liaison');
  assert.deepEqual([shape.x, shape.y, shape.w, shape.h], [300, 8, 184, 104]);
  assert.deepEqual([shape.fill, shape.stroke, shape.strokeWidth, shape.textAlign], ['#ffffff', '#33404b', 2, 'center']);
  assert.deepEqual([connector.fromId, connector.toId, connector.lineRoute, connector.lineEndArrow, connector.stroke],
    [source.id, 'nouvelle', 'elbow', 'arrow', '#33404b']);
  assert.deepEqual(connectorSides(connector), ['e', undefined]);

  // Le bord qui fait face au départ se pose à l'endroit du relâchement.
  const [below] = connectedShapePair(source, { x: 50, y: 300, target: 'sticky', line: { ...line, side: 's' } }, 'note', 'liaison');
  assert.deepEqual([below.type, below.x, below.y, below.w, below.h, below.color], ['sticky', -30, 300, 160, 160, '#fff1a5']);
  const [same] = connectedShapePair({ ...source, fill: '#ffe08a', stroke: '#8a5a00' }, { x: -200, y: 40, target: 'same', line: { ...line, side: 'w' } }, 'copie', 'liaison');
  assert.deepEqual([same.x, same.w, same.fill, same.stroke, same.text], [-300, 100, '#ffe08a', '#8a5a00', '']);

  // Un navigateur antérieur n'envoie pas de trait : il attend toujours l'ancienne paire.
  const [legacy, oldLine] = connectedShapePair(source, { x: 300, y: 60, target: 'rect' }, 'nouvelle', 'liaison');
  assert.deepEqual([legacy.x, legacy.y, legacy.w, legacy.h, legacy.stroke], [210, 7, 180, 106, '#7051a7']);
  assert.ok(!Object.hasOwn(oldLine, 'lineRoute'));
  assert.equal(oldLine.points.length, 2);

  for (const wrong of [{ route: 'zigzag', endArrow: 'arrow' }, { route: 'elbow', endArrow: 'arrow', side: 'north' }, { route: 'elbow' },
    { route: 'elbow', endArrow: 'arrow', side: 'e', id: 'elbow' }, null]) {
    assert.throws(() => connectedShapeGuardInput({ sourceId: source.id, sourceRevision: 0, drop: { x: 1, y: 2, target: 'rect', line: wrong } }),
      { code: 'invalid_request' });
  }
});

test('the server recomputes a dropped pair with its line and refuses a pair that differs', { timeout: 12_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: false });
  let live;
  t.after(async () => { await live?.close(); await app.close(); await database.close(); });
  const owner = await account(app.url, 'Aline');
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Liaisons', objects: [source] } });
  assert.equal(imported.status, 201);
  live = connectBoard(app.url, imported.data.board.id, owner.cookie);
  await live.open;
  const snapshot = await live.next(message => message.type === 'snapshot');
  assert.equal(snapshot.connectorDropLines, true);
  const drop = { x: 300, y: 60, target: 'ellipse', line: { route: 'curve', endArrow: 'none', side: 'e' } };
  const command = change => {
    const operations = connectedShapePair(source, drop, randomUUID(), randomUUID())
      .map((object, index) => ({ id: randomUUID(), kind: 'create', object: { ...object, ...change?.[index] } }));
    return { type: connectedShapeBatchType, id: randomUUID(), draftScope: snapshot.draftScope, operations,
      connectedShape: { sourceId: source.id, sourceRevision: snapshot.revision, drop } };
  };
  for (const change of [[{ fill: '#ff0000' }], [{}, { lineEndArrow: 'arrow' }]]) {
    const refused = command(change);
    live.send(refused);
    assert.ok(await live.next(message => message.type === 'batch-error' && message.id === refused.id));
  }
  const accepted = command();
  live.send(accepted);
  await live.next(message => message.type === 'op' && message.op.id === accepted.operations[1].id);
  const { data } = await request(app.url, `/api/boards/${imported.data.board.id}`, { cookie: owner.cookie });
  assert.deepEqual(data.objects.slice(1), accepted.operations.map(operation => operation.object));
});
