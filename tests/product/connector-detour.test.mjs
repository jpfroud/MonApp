import assert from 'node:assert/strict';
import test from 'node:test';
import { connectionGeometry } from '../../src/connection-line.ts';
import { detouredRoute, invalidateObstacles } from '../../src/connector-detour.ts';
import { shapedConnector } from '../../src/shape-connector.ts';

const shape = (id, x, y, more) => ({ id, type: 'rect', x, y, w: 120, h: 80, ...more });
const link = (from, to, more) => ({ id: 'lien', type: 'connector', x: from.x + 60, y: from.y + 40, w: to.x - from.x, h: to.y - from.y, fromId: from.id, toId: to.id,
  lineAnchors: 'outline', lineRoute: 'elbow', points: [{ x: 0, y: 0 }, { x: to.x - from.x, y: to.y - from.y }], ...more });
const scene = objects => new Map(objects.map(object => [object.id, object]));
const pointsOf = (line, objects) => connectionGeometry(line, objects).path.points;
const crossing = (points, { x, y, w, h }) => points.slice(1).some((end, index) => {
  const start = points[index];
  return Math.max(start.x, end.x) > x + 1 && Math.min(start.x, end.x) < x + w - 1 && Math.max(start.y, end.y) > y + 1 && Math.min(start.y, end.y) < y + h - 1;
});
const square = points => points.slice(1).every((end, index) => Math.abs(end.x - points[index].x) < .01 || Math.abs(end.y - points[index].y) < .01);
const [a, b] = [shape('a', 0, 0), shape('b', 500, 0)];

test('an automatic elbow goes around a shape placed between its two ends, and comes back when it leaves', () => {
  const line = link(a, b);
  const free = pointsOf(line, scene([a, b, line]));
  const wall = shape('mur', 250, -20, { h: 120 });
  const objects = scene([a, b, wall, line]);
  const around = pointsOf(line, objects);
  assert.ok(crossing(free, wall));
  assert.ok(!crossing(around, wall) && square(around));
  objects.set('mur', { ...wall, y: 400 });
  invalidateObstacles(objects);
  assert.deepEqual(pointsOf(line, objects), free);
});

test('a chosen side is kept while going around', () => {
  const wall = shape('mur', 250, -20, { h: 120 });
  const line = link(a, b, { points: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 1, y: 0 }, { x: -1, y: 0 }] });
  const points = pointsOf(line, scene([a, b, wall, line]));
  assert.deepEqual([points[0], points.at(-1)], [{ x: 120, y: 40 }, { x: 500, y: 40 }]);
  assert.ok(!crossing(points, wall));
});

test('zones, free text, objects laid against an end and routes without a simple way out change nothing', () => {
  const line = link(a, b);
  const free = pointsOf(line, scene([a, b, line]));
  for (const other of [shape('zone', 200, -50, { type: 'frame', h: 200 }), shape('texte', 250, 20, { type: 'text' }), shape('fond', -50, -50, { w: 900, h: 300 }),
    shape('invisible', 250, 0, { opacity: 0 })]) {
    const copy = { ...line };
    assert.deepEqual(pointsOf(copy, scene([a, b, other, copy])), free, other.id);
  }
  const closed = [shape('gauche', 130, -400, { w: 100, h: 900 }), shape('haut', -400, -200, { w: 500, h: 190 }), shape('bas', -400, 90, { w: 500, h: 190 }), shape('dos', -200, -9, { w: 190, h: 98 })];
  const copy = { ...line };
  assert.deepEqual(pointsOf(copy, scene([a, b, ...closed, copy])), free);
});

test('a route shaped by hand never moves aside', () => {
  const line = link(a, b);
  const objects = scene([a, b, line]);
  const shaped = { ...line, ...shapedConnector(line, objects, { index: 0 }, 200, 1) };
  const before = pointsOf(shaped, scene([a, b, shaped]));
  const wall = shape('mur', before[1].x + 100, before[1].y - 40);
  const same = { ...shaped };
  assert.deepEqual(pointsOf(same, scene([a, b, wall, same])), before);
});

test('a detour can then be shaped by hand', () => {
  const wall = shape('mur', 250, -20, { h: 120 });
  const line = link(a, b);
  const objects = scene([a, b, wall, line]);
  const points = pointsOf(line, objects);
  const middle = Math.floor((points.length - 1) / 2);
  const place = points[middle].y === points[middle + 1].y ? points[middle].y : points[middle].x;
  assert.ok(shapedConnector(line, objects, { index: middle }, place - 30, 1)?.handRoute.turns);
});

test('with a thousand diverted connectors, moving one shape traces its own again and keeps the others', () => {
  const objects = new Map();
  const lines = [];
  for (let index = 0; index < 1000; index += 1) {
    const x = index % 25 * 900, y = Math.floor(index / 25) * 300;
    const [from, wall, to] = [shape(`a${index}`, x, y), shape(`m${index}`, x + 250, y - 20, { h: 120 }), shape(`b${index}`, x + 500, y)];
    const line = { ...link(from, to), id: `l${index}` };
    for (const object of [from, wall, to, line]) objects.set(object.id, object);
    lines.push(line);
  }
  // Le temps de calcul de ce fil, pas celui de l’horloge : une machine chargée le fait attendre sans qu’il travaille plus.
  const time = map => {
    const start = process.threadCpuUsage();
    for (const line of lines) connectionGeometry(line, map);
    const { user, system } = process.threadCpuUsage(start);
    return (user + system) / 1000;
  };
  /** Traits qui cherchent de nouveau leur passage : eux seuls redemandent leur tracé d’origine. */
  const searched = map => lines.filter(line => {
    let again = false;
    detouredRoute(line, map.get(line.fromId), map.get(line.toId), map, () => { again = true; return [{ x: 0, y: 0 }, { x: 1, y: 0 }]; });
    return again;
  }).map(({ id }) => id);
  const shifted = (step, moves) => new Map([...objects].map(([id, object]) => [id, moves(id) ? { ...object, x: object.x + step } : object]));
  const middle = maps => maps.map(time).sort((one, other) => one - other)[Math.floor(maps.length / 2)];
  const steps = [1, 2, 3, 4, 5];
  const first = time(objects);
  const all = middle(steps.map(step => shifted(step, id => id.startsWith('m'))));
  time(objects);
  const one = middle(steps.map(step => shifted(step, id => id === 'm500')));
  console.log(`# mille détours : ${first.toFixed(1)} ms la première fois, ${all.toFixed(1)} ms si tous les obstacles bougent, ${one.toFixed(1)} ms pour un seul`);
  time(objects);
  assert.ok(lines.every(line => !crossing(pointsOf(line, objects), objects.get(line.id.replace('l', 'm')))));
  // Large, pour une machine occupée : une image dure 16 ms.
  assert.ok(one < 60, `${one} ms`);
  assert.ok(all < 1000, `${all} ms`);
  // La charge n’y change rien : un obstacle déplacé ne fait chercher que son trait.
  assert.deepEqual(searched(shifted(6, id => id === 'm500')), ['l500']);
  assert.deepEqual(searched(objects), ['l500']);
  assert.equal(searched(shifted(6, id => id.startsWith('m'))).length, 1000);
});
