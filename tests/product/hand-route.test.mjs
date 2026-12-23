import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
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
const { connectorSides, connectorSidePoints } = await import('../../src/connector-route.ts');
const { connectionGeometry } = await import('../../src/connection-line.ts');
const { canShapeConnector, segmentAt, shapedConnector } = await import('../../src/shape-connector.ts');
hook.deregister();

const left = { id: 'a', type: 'sticky', x: 0, y: 0, w: 100, h: 100 };
const right = { id: 'b', type: 'sticky', x: 400, y: 200, w: 100, h: 100 };
const link = { id: 'lien', type: 'connector', x: 50, y: 50, w: 400, h: 200, fromId: 'a', toId: 'b', lineAnchors: 'outline', lineRoute: 'elbow',
  points: [{ x: 0, y: 0 }, { x: 400, y: 200 }] };
const sceneOf = (...objects) => new Map(objects.map(object => [object.id, object]));
const scene = sceneOf(left, right);
const path = (line, objects = scene) => connectionGeometry(line, objects).path.points.map(({ x, y }) => [Math.round(x), Math.round(y)]);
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
  assert.deepEqual(segmentAt(link, scene, { x: 255, y: 150 }, 7), { index: 1, axis: 'y' });
  assert.deepEqual(segmentAt(link, scene, { x: 150, y: 52 }, 7), { index: 0, axis: 'x' });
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
