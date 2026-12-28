import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { motionInput } from '../../server/object-motions.mjs';
import { boardObjectInput } from '../../server/validation.mjs';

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
const { connectorSides, connectorSidePoints, edgePlace } = await import('../../src/connector-route.ts');
const { connectionGeometry } = await import('../../src/connection-line.ts');
const { automaticRoute, canShapeConnector, segmentAt, shapedConnector, steppedConnector } = await import('../../src/shape-connector.ts');
const { reshapedSince } = await import('../../src/route-history.ts');
const { turnedSelection } = await import('../../src/turn-selection.ts');
const { lineEndPatch } = await import('../../src/line-end.ts');
const { isRoute, routedLine, routeMotion } = await import('../../src/motions/route-motion.ts');
const { renderBoardSvg } = await import('../../src/board-svg.ts');
const { withoutHandRoute } = await import('../../src/drawing-choices.ts');
hook.deregister();

const left = { id: 'a', type: 'sticky', x: 0, y: 0, w: 100, h: 100 };
const right = { id: 'b', type: 'sticky', x: 400, y: 200, w: 100, h: 100 };
const link = { id: 'lien', type: 'connector', x: 50, y: 50, w: 400, h: 200, fromId: 'a', toId: 'b', lineAnchors: 'outline', lineRoute: 'elbow',
  points: [{ x: 0, y: 0 }, { x: 400, y: 200 }] };
const sceneOf = (...objects) => new Map(objects.map(object => [object.id, object]));
const scene = sceneOf(left, right);
const path = (line, objects = scene) => connectionGeometry(line, objects).path.points.map(({ x, y }) => [Math.round(x) || 0, Math.round(y) || 0]);
const drag = (line, index, place, objects = scene) => {
  const shaped = shapedConnector(line, objects, { index }, place, 1);
  assert.ok(shaped, `segment ${index} vers ${place}`);
  const next = { ...line, ...shaped };
  assert.deepEqual(boardObjectInput(next).handRoute, next.handRoute, 'le serveur accepte ce tracé');
  const points = path(next, objects);
  for (let step = 1; step < points.length; step += 1) assert.ok(points[step][0] === points[step - 1][0] || points[step][1] === points[step - 1][1], `angle droit : ${JSON.stringify(points)}`);
  return next;
};

test('la suite de gestes de la vidéo donne un S, chaque segment gardant sa place', () => {
  assert.deepEqual(path(link), [[100, 50], [250, 50], [250, 250], [400, 250]]);
  let line = drag(link, 1, 180);
  assert.deepEqual(path(line), [[100, 50], [180, 50], [180, 250], [400, 250]]);
  line = drag(line, 1, 320);
  assert.deepEqual(path(line), [[100, 50], [320, 50], [320, 250], [400, 250]]);
  // L’arrivée glisse le long du côté gauche, puis passe sous l’objet.
  line = drag(line, 2, 280);
  assert.deepEqual(path(line), [[100, 50], [320, 50], [320, 280], [400, 280]]);
  assert.equal(connectorSides(line)[1], 'w');
  line = drag(line, 2, 360);
  assert.deepEqual(path(line), [[100, 50], [320, 50], [320, 360], [450, 360], [450, 300]]);
  assert.equal(connectorSides(line)[1], 's');
  // Le départ sort par le dessous, puis par le dessus dans le même geste.
  assert.deepEqual(path(drag(line, 0, 150)), [[50, 100], [50, 150], [320, 150], [320, 360], [450, 360], [450, 300]]);
  line = drag(line, 0, -60);
  assert.deepEqual(path(line), [[50, 0], [50, -60], [320, -60], [320, 360], [450, 360], [450, 300]]);
  assert.deepEqual(connectorSides(line), ['n', 's']);
  line = drag(line, 2, 220);
  assert.deepEqual(path(line), [[50, 0], [50, -60], [220, -60], [220, 360], [450, 360], [450, 300]]);
  // L’inverse les ramène sur leurs côtés.
  line = drag(line, 1, 40);
  assert.deepEqual(path(line), [[100, 40], [220, 40], [220, 360], [450, 360], [450, 300]]);
  line = drag(line, 3 - 1, 250);
  assert.deepEqual(path(line), [[100, 40], [220, 40], [220, 250], [400, 250]]);
});

test('près du bord, l’attache reste sur le côté', () => {
  const line = drag(link, 0, 112);
  assert.equal(connectorSides(line)[0], 'e');
  assert.deepEqual(path(line)[0], [100, 92]);
});

test('un segment du milieu ne traverse pas son objet et s’aligne sur son voisin', () => {
  assert.deepEqual(path(drag(link, 1, 104))[1], [120, 50]);
  // Au-dessus de l’objet, il repart du côté voisin.
  assert.deepEqual(path(drag(link, 1, 60)), [[60, 100], [60, 250], [400, 250]]);
  const line = drag(drag(link, 2, 360), 0, 150);
  assert.deepEqual(path(drag(line, 1, 357)), [[50, 100], [50, 360], [450, 360], [450, 300]]);
});

test('deux objets alignés : le trait droit se tire d’un seul tenant, puis chaque bout passe dessous', () => {
  const objects = sceneOf(left, { ...right, y: 0 });
  assert.deepEqual(path(link, objects), [[100, 50], [400, 50]]);
  assert.deepEqual(path(drag(link, 0, 70, objects), objects), [[100, 70], [400, 70]]);
  assert.deepEqual(path(drag(link, 0, 160, objects), objects), [[50, 100], [50, 160], [450, 160], [450, 100]]);
});

test('le tracé suit un objet déplacé ou agrandi, et redevient automatique quand il n’a plus la place', () => {
  const line = drag(drag(link, 1, 320), 2, 360);
  assert.deepEqual(path(line, sceneOf({ ...left, x: 30, y: 10 }, { ...right, x: 430, y: 210 })), [[130, 60], [350, 60], [350, 370], [480, 370], [480, 310]]);
  assert.deepEqual(path(line, sceneOf(left, { ...right, h: 140 })).at(-2), [450, 400]);
  const middle = drag(link, 1, 180);
  const crossed = path(middle, sceneOf(left, { ...right, x: -300 }));
  assert.deepEqual(crossed[0], [100, 50]);
  assert.ok(crossed.length > 4, 'le tracé automatique contourne l’objet');
  assert.deepEqual(path(middle), [[100, 50], [180, 50], [180, 250], [400, 250]], 'il revient avec l’objet');
});

test('un bout libre garde sa place : le segment tiré s’y relie par un segment de plus', () => {
  const { toId: _to, ...free } = link, { fromId: _from, ...unattached } = free;
  const line = drag(free, 2, 330);
  assert.deepEqual(path(line).slice(-2), [[450, 330], [450, 250]]);
  assert.deepEqual(path(drag(line, 2, 252)).at(-1), [450, 250]);
  const loose = drag(unattached, 1, 100);
  assert.deepEqual(path(loose), [[50, 50], [100, 50], [100, 250], [450, 250]]);
  assert.deepEqual(path({ ...loose, x: 60, y: 60 }), [[60, 60], [110, 60], [110, 260], [460, 260]]);
});

test('formes tournées, rondes ou triangulaires : l’attache reste sur le contour', () => {
  for (const fields of [{ type: 'ellipse' }, { type: 'rect', shape: 'triangle' }, { type: 'rect', rotation: 90, rotationActive: true, w: 160 }, { type: 'rect', rotation: 30, rotationActive: true }]) {
    const objects = sceneOf({ ...left, ...fields }, right);
    const wanted = fields.rotation === 30 ? 45 : 30;
    const line = drag(link, 0, wanted, objects);
    assert.ok(Math.abs(path(line, objects)[0][1] - wanted) <= 1, JSON.stringify([fields, path(line, objects)]));
    assert.ok(path(line, objects)[0][0] <= path(link, objects)[1][0]);
    drag(line, 0, 400, objects);
  }
});

test('la prise vise le segment le plus proche et ignore ce qui ne se façonne pas', () => {
  assert.deepEqual(segmentAt(link, scene, { x: 255, y: 150 }, 7), { index: 1, axis: 'y', place: 250 });
  assert.deepEqual(segmentAt(link, scene, { x: 150, y: 52 }, 7), { index: 0, axis: 'x', place: 50 });
  assert.equal(segmentAt(link, scene, { x: 300, y: 150 }, 7), undefined);
  assert.equal(segmentAt({ ...link, lineRoute: 'curve' }, scene, { x: 250, y: 150 }, 7), undefined);
  assert.equal(canShapeConnector({ ...link, toId: 'a' }), false);
  assert.equal(canShapeConnector({ ...link, cardDependency: true }), false);
});

test('le serveur borne le tracé façonné', () => {
  const base = { ...link, points: [...link.points, ...connectorSidePoints('e', 'w')] };
  for (const handRoute of [{}, { axis: 'x' }, { turns: [] }, { axis: 'z', turns: [] }, { axis: 'x', turns: [[2, 0]] }, { axis: 'x', turns: [[0, 1e7]] },
    { axis: 'x', turns: [[0]] }, { axis: 'x', turns: Array(17).fill([0, 0]) }, { from: 1.2 }, { from: .2, autre: 1 }, { axis: 'x', turns: [[0, NaN]] }]) {
    assert.throws(() => boardObjectInput({ ...base, handRoute }), { code: 'invalid_request' }, JSON.stringify(handRoute));
  }
  assert.throws(() => boardObjectInput({ id: 'r', type: 'rect', x: 0, y: 0, w: 10, h: 10, handRoute: { from: .2 } }));
  assert.equal(Object.hasOwn(boardObjectInput({ ...base, handRoute: null }), 'handRoute'), false);
});

test('au clavier, la flèche pousse le segment touché, passe l’angle de l’objet et ne s’arrête pas sur un alignement', () => {
  const step = (line, x, y, chosen) => {
    const stepped = steppedConnector(line, scene, { x, y }, chosen);
    return stepped && { line: { ...line, ...stepped.shape }, index: stepped.index };
  };
  assert.deepEqual(path(step(link, 1, 0).line), [[100, 50], [251, 50], [251, 250], [400, 250]]);
  assert.deepEqual(path(step(link, 0, 10, 2).line), [[100, 50], [250, 50], [250, 260], [400, 260]]);
  let held = { line: link, index: 2 };
  for (let press = 0; press < 8; press += 1) held = step(held.line, 0, 10, held.index);
  assert.equal(connectorSides(held.line)[1], 's');
  assert.ok(path(held.line)[2][1] > 300);
  for (let press = 0; press < 8; press += 1) held = step(held.line, 0, -10, held.index);
  assert.equal(connectorSides(held.line)[1], 'w', 'et revient');
});

test('un bout se rattache à un point du bord ; les segments ne restent que sur le même côté', () => {
  assert.deepEqual(edgePlace(right, { x: 404, y: 280 }, 14), { side: 'w', share: .8 });
  assert.equal(edgePlace(right, { x: 450, y: 250 }, 14), undefined);
  const line = drag(link, 1, 180);
  const end = { edge: 'to', end: { x: 400, y: 280 }, fixed: { x: 100, y: 50 }, targetId: 'b' };
  assert.deepEqual(path({ ...line, ...lineEndPatch(line, { ...end, targetSide: 'w', targetShare: .8 }) }), [[100, 50], [180, 50], [180, 280], [400, 280]]);
  const below = lineEndPatch(line, { ...end, targetSide: 's', targetShare: .25 });
  assert.deepEqual(below.handRoute, { to: .25 });
  assert.deepEqual(path({ ...line, ...below }).at(-1), [425, 300]);
  assert.equal(lineEndPatch(line, { edge: 'to', end: { x: 300, y: 300 }, fixed: { x: 100, y: 50 } }).handRoute, null);
  assert.equal(Object.hasOwn(lineEndPatch(link, end), 'handRoute'), false, 'un connecteur jamais façonné n’envoie rien de nouveau');
});

test('« Tracé automatique » rend au connecteur son premier dessin', () => {
  const { handRoute, ...line } = { ...drag(drag(link, 2, 360), 0, -60), ...automaticRoute(link) };
  assert.equal(handRoute, null);
  assert.deepEqual(path(line), path(link));
});

test('les autres voient le même tracé pendant le geste, et un message forgé s’ignore', () => {
  const shape = shapedConnector(link, scene, { index: 2 }, 360, 1);
  const motion = routeMotion(link, shape);
  const { kind, values } = motionInput({ key: 1, ...motion }, 400);
  assert.equal(kind, 'route');
  assert.deepEqual(path(routedLine(link, values)), path({ ...link, ...shape }));
  assert.equal(motionInput({ key: 1, ...motion, values: values.slice(0, -1) }, 400), undefined);
  assert.equal(motionInput({ key: 1, ...motion, values: [...values, ...Array(40).fill(0)] }, 400), undefined);
  assert.equal(isRoute([0, 0, 0, .5]), false);
  for (const [index, value] of [[0, 5], [0, 1.5], [2, 32], [2, .5], [3, 1.1], [4, -1], [5, 1e6], [6, 1e7]]) assert.equal(motionInput({ key: 1, ...motion, values: values.with(index, value) }, 400), undefined, `rang ${index}`);
});

test('SVG : les angles s’arrondissent ; une version sans ce réglage garde les deux bouts et ses côtés', async () => {
  const line = drag(link, 2, 360);
  const svg = await renderBoardSvg([left, right, line]).text();
  assert.equal(svg.match(/ A 8 8 0 0 [01] /gu).length, 3);
  const { handRoute: _unknown, ...older } = line;
  assert.deepEqual([path(older)[0], path(older).at(-1)], [[100, 50], [450, 300]]);
});

test('1 000 connecteurs façonnés se recalculent sans ralentir une image', () => {
  const line = drag(drag(link, 2, 360), 0, -60);
  const lines = Array.from({ length: 1000 }, (_, index) => ({ ...line, id: `lien-${index}` }));
  const moved = Array.from({ length: 5 }, (_, step) => sceneOf(left, { ...right, x: 401 + step }));
  for (const each of lines) connectionGeometry(each, scene);
  const started = performance.now();
  for (const objects of moved) for (const each of lines) connectionGeometry(each, objects);
  const frame = (performance.now() - started) / moved.length;
  console.log(`# ${frame.toFixed(1)} ms pour 1 000 connecteurs`);
  assert.ok(frame < 100, `${frame} ms`);
});

test('deux objets de tailles ou de places inégales : le trait droit se tire quand même', () => {
  for (const other of [{ y: -20, w: 140, h: 140 }, { y: 13.337, w: 73.3, h: 73.326 }, { y: 0.004 }, { y: -7, w: 111, h: 114 }]) {
    const objects = sceneOf(left, { ...right, ...other });
    assert.ok(segmentAt(link, objects, { x: 200, y: 50 }, 7), JSON.stringify(other));
    for (const place of [41, 57.123, 63, 70]) assert.ok(Math.abs(path(drag(link, 0, place, objects), objects)[0][1] - place) <= 1, JSON.stringify([other, place]));
  }
  const line = drag(link, 0, -60);
  assert.deepEqual(path(drag(line, 1, 247)), [[50, 0], [50, 250], [400, 250]].map((point, index) => index ? point : [50, 100]));
});

test('un connecteur façonné sans ses points se dessine encore', () => {
  for (const points of [undefined, [], null]) {
    const bare = { ...link, points, toId: undefined, handRoute: { axis: 'x', turns: [] } };
    assert.ok(connectionGeometry(bare, scene).path.points.every(({ x, y }) => Number.isFinite(x + y)));
    assert.ok(connectionGeometry(routedLine(bare, [1, 0, 0, .5, .5]), scene).path.points.every(({ x, y }) => Number.isFinite(x + y)));
  }
});

test('un segment qui a changé de sens depuis l’appui ne se tire plus ; un ancien serveur ne reçoit rien de nouveau', () => {
  assert.ok(shapedConnector(link, scene, { index: 1, axis: 'y' }, 180, 1));
  assert.equal(shapedConnector(link, scene, { index: 1, axis: 'x' }, 180, 1), undefined);
  const line = drag(link, 1, 180);
  assert.equal(Object.hasOwn(withoutHandRoute({ kind: 'create', object: line }).object, 'handRoute'), false);
  assert.deepEqual(withoutHandRoute({ kind: 'update', patch: { x: 2, handRoute: null } }).patch, { x: 2 });
});

/** Le tracé visible, comparé à celui d’avant tourné du même angle autour du même milieu. */
const spun = (points, middle, quarters) => points.map(([x, y]) => {
  for (let turn = 0; turn < quarters; turn += 1) [x, y] = [middle.x - (y - middle.y), middle.y + (x - middle.x)];
  return [Math.round(x) || 0, Math.round(y) || 0];
});

test('le tracé façonné tourne avec ses deux objets, à tout quart de tour et par petits pas, et revient', () => {
  const middle = { x: 250, y: 150 };
  const line = drag(drag(link, 1, 180), 0, 70);
  const turnedBy = (objects, degrees) => {
    const places = turnedSelection([...objects.values()], middle, degrees);
    return new Map([...objects].map(([id, object]) => [id, { ...object, ...places.get(id) }]));
  };
  const before = path(line, scene);
  for (const quarters of [1, 2, 3]) {
    assert.deepEqual(path({ ...line }, turnedBy(scene, quarters * 90)).map(point => point.map(value => Math.round(value) || 0)), spun(before, middle, quarters), `${quarters * 90}°`);
  }
  let objects = scene;
  for (let step = 1; step <= 24; step += 1) {
    objects = turnedBy(objects, 15);
    assert.equal(path({ ...line }, objects).length, before.length, `segments à ${step * 15}°`);
    if (step === 6) assert.deepEqual(path({ ...line }, objects).map(point => point.map(value => Math.round(value) || 0)), spun(before, middle, 1));
  }
  assert.deepEqual(path({ ...line }, objects).map(point => point.map(value => Math.round(value) || 0)), before.map(point => point.map(value => Math.round(value) || 0)));
});

test('annuler son tracé reste possible tant que personne ne l’a changé', () => {
  const mine = drag(link, 1, 180), theirs = drag(mine, 1, 320);
  const step = (line, fields = line) => [{ kind: 'update', objectId: line.id, patch: { points: fields.points, handRoute: fields.handRoute ?? null } }];
  const seen = (line, gone) => id => id === link.id ? line : id === gone ? undefined : { id };
  assert.equal(reshapedSince(step(mine), seen(mine)), false);
  assert.equal(reshapedSince(step(mine), seen({ ...mine, x: 900, stroke: '#000000' })), false, 'déplacer ou recolorer ne compte pas');
  assert.equal(reshapedSince(step(mine), seen(theirs)), true);
  assert.equal(reshapedSince(step(link), seen(link)), false, 'tracé automatique');
  assert.equal(reshapedSince(step(link), seen(mine)), true);
  // Une autre personne fixe un côté, ou rattache un bout, sans toucher à `handRoute`.
  const automatic = { ...link, ...automaticRoute(link), handRoute: undefined };
  const end = { edge: 'to', end: { x: 450, y: 300 }, fixed: { x: 50, y: 50 }, targetId: 'b', targetSide: 's' };
  const sided = { ...automatic, ...lineEndPatch(automatic, end) }, elsewhere = { ...automatic, ...lineEndPatch(automatic, { ...end, targetId: 'c', targetSide: undefined }) };
  for (const line of [sided, elsewhere]) {
    assert.equal(line.handRoute, undefined);
    assert.equal(reshapedSince(step(automatic), seen(line)), true);
  }
  assert.equal(reshapedSince(step(automatic), seen(automatic)), false);
  assert.equal(reshapedSince(step(mine), () => undefined), false);
  // Son objet supprimé, la liaison reste où on la voyait : ses deux bouts changent, pas ce que quelqu’un a choisi.
  const settled = line => ({ ...line, points: [{ x: 0, y: 0 }, { x: 77, y: 33 }, ...line.points.slice(2)] });
  assert.equal(reshapedSince(step(mine), seen(settled(mine), link.toId)), false);
  assert.equal(reshapedSince(step(mine), seen(settled(mine))), true);
  assert.equal(reshapedSince(step(mine), seen(settled(theirs), link.toId)), true);
  assert.equal(reshapedSince(step(automatic), seen(settled(sided), 'b')), true);
  assert.equal(reshapedSince([{ kind: 'update', objectId: link.id, patch: { x: 3 } }, { kind: 'delete', objectId: link.id }], seen(theirs)), false);
});

test('un tracé libre des deux bouts tourne avec la sélection', () => {
  const free = { ...link, fromId: undefined, toId: undefined, handRoute: { axis: 'x', turns: [[.25, 10]] } };
  const middle = { x: 250, y: 150 };
  const turned = { ...free, ...turnedSelection([free], middle, 90).get(free.id) };
  assert.deepEqual(path(turned, new Map()), spun(path(free, new Map()), middle, 1));
  assert.equal(turnedSelection([free], middle, 15).get(free.id).handRoute, undefined);
});

test('façonné sur des objets déjà tournés, le tracé reste où on le met, part en direct et revient avec eux', () => {
  const middle = { x: 250, y: 150 };
  const turnedBy = degrees => {
    const places = turnedSelection([left, right], middle, degrees);
    return sceneOf({ ...left, ...places.get('a') }, { ...right, ...places.get('b') });
  };
  const flat = path(drag(link, 1, 180));
  for (const quarters of [1, 2, 3]) {
    const objects = turnedBy(quarters * 90), automatic = path({ ...link }, objects);
    const middleSegment = quarters % 2 ? 'y' : 'x';
    // Le même geste, vu tourné.
    const wanted = spun([[180, 100]], middle, quarters)[0][middleSegment === 'x' ? 0 : 1];
    const line = drag(link, 1, wanted, objects);
    assert.equal(automatic.length, 4);
    assert.deepEqual(line.handRoute.quarters, [quarters, quarters]);
    assert.deepEqual(path({ ...line }, objects), spun(flat, middle, quarters));
    assert.deepEqual(path({ ...line }), flat, 'remis droits, les objets ramènent le tracé');
    const { values } = motionInput({ key: 1, ...routeMotion(link, line) }, 400);
    assert.deepEqual(routedLine(link, values).handRoute.quarters, [quarters, quarters]);
    assert.deepEqual(path(routedLine(link, values), objects), path({ ...line }, objects));
  }
});

test('un seul objet tourné ne fait pas tourner le tracé ; un bout libre suit son seul objet', () => {
  const line = drag(link, 1, 180);
  const alone = sceneOf(left, { ...right, rotation: 180, turned: true });
  const points = path({ ...line }, alone);
  assert.ok(points.length >= 2 && points.flat().every(Number.isFinite));
  assert.deepEqual(points[0], [100, 50], 'l’autre bout ne bouge pas');
  const { toId: _none, ...loose } = link;
  const shaped = drag(loose, 1, 180);
  const middle = { x: 50, y: 50 };
  const places = turnedSelection([left, shaped], middle, 90);
  const turned = { ...shaped, ...places.get('lien') }, objects = sceneOf({ ...left, ...places.get('a') });
  assert.equal(places.get('lien').handRoute, undefined);
  assert.deepEqual(path(turned, objects), spun(path({ ...shaped }), middle, 1));
});

test('un trait sans points, remis par l’historique, garde le tracé que l’annulation écrit en clair', () => {
  const line = { id: 'trait', type: 'connector', x: 12.3, y: 4.5, w: 162, h: 0 };
  const undone = [{ kind: 'update', objectId: 'trait', patch: { handRoute: null, lineAnchors: 'center', points: [{ x: 0, y: 0 }, { x: 162, y: 0 }] } }];
  assert.equal(reshapedSince(undone, () => line), false);
  assert.equal(reshapedSince(undone, () => ({ ...line, w: 200 })), true);
});
