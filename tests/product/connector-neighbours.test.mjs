import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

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
const { connectorSidePoints } = await import('../../src/connector-route.ts');

const { connectionGeometry, connectionLabelArea, layoutConnectionLabel } = await import('../../src/connection-line.ts');
const { settledLines } = await import('../../src/released-lines.ts');
const { linkedCopy } = await import('../../src/linked-object.ts');
const { arrange, foldedBranches } = await import('../../src/arrange.ts');
const { nextStickyPlace } = await import('../../src/sticky-appearance.ts');
const { detachExternalLinks } = await import('../../src/clipboard.ts');

hook.deregister();

const note = (id, x, y, fields = {}) => ({ id, type: 'rect', x, y, w: 160, h: 160, text: '', ...fields });
const link = (id, fromId, toId, from, to, fields = {}) => ({ id, type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId, toId, lineAnchors: 'outline', lineRoute: 'elbow',
  points: [{ x: 0, y: 0 }, { x: 1, y: 1 }, ...connectorSidePoints(from, to)], ...fields });
const scene = (...objects) => new Map(objects.map(object => [object.id, object]));
const drawn = (line, ...objects) => connectionGeometry(line, scene(...objects, line)).path.points;
const length = points => points.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - points[index].x, point.y - points[index].y), 0);

test('deux objets voisins se relient sans crochet, quel que soit leur écart', () => {
  for (const gap of [8, 24, 40, 47, 60, 200]) for (const sides of [[], ['e', 'w'], ['e']]) for (const drop of [0, 60, 100]) {
    if (sides.length === 1 && drop) continue;
    const points = drawn(link('l', 'a', 'b', ...sides), note('a', 0, 0), note('b', 160 + gap, drop));
    assert.ok(Math.abs(length(points) - gap - drop) < .01, `écart ${gap}, décalage ${drop}, côtés ${sides} : ${JSON.stringify(points)}`);
    assert.equal(points.length, drop ? 4 : 2);
    if (drop) assert.ok(Math.abs(points[1].x - 160 - gap / 2) < .01, 'le coude se place au milieu');
    const below = drawn(link('l', 'a', 'b', ...(sides.length ? ['s', 'n'] : [])), note('a', 0, 0), note('b', drop, 160 + gap));
    if (sides.length !== 1) assert.ok(Math.abs(length(below) - gap - drop) < .01);
  }
});

test('des objets presque alignés se relient d’un trait droit ; au-delà, ou d’une attache choisie, le coude reste', () => {
  for (const sides of [[], ['e', 'w']]) {
    for (const drop of [6, 15]) {
      const points = drawn(link('l', 'a', 'b', ...sides), note('a', 0, 0), note('b', 300, drop));
      assert.deepEqual(points.map(({ y }) => y), [80 + drop / 2, 80 + drop / 2]);
    }
    assert.equal(drawn(link('l', 'a', 'b', ...sides), note('a', 0, 0), note('b', 300, 16)).length, 4);
  }
  assert.equal(drawn(link('l', 'a', 'b', 'e', 'w', { handRoute: { from: .3 } }), note('a', 0, 0), note('b', 300, 6))[0].y, 48);
});

test('l’aller et le retour s’écartent, leurs textes aussi ; un tracé fait à la main ne bouge pas', () => {
  const [a, b] = [note('a', 0, 0), note('b', 400, 200)];
  for (const route of ['elbow', 'straight', 'curve']) for (const sides of [['e', 'w'], []]) {
    const there = link('l1', 'a', 'b', ...sides, { lineRoute: route }), back = link('l2', 'b', 'a', ...[...sides].reverse(), { lineRoute: route });
    const objects = scene(a, b, there, back);
    const [first, second] = [there, back].map(line => connectionGeometry(line, objects));
    assert.ok(Math.hypot(first.start.x - second.end.x, first.start.y - second.end.y) > 10, `${route} ${sides}`);
    assert.ok(Math.hypot(first.end.x - second.start.x, first.end.y - second.start.y) > 10, `${route} ${sides}`);
    assert.ok(Math.hypot(first.labelCenter.x - second.labelCenter.x, first.labelCenter.y - second.labelCenter.y) > 20, `${route} ${sides}`);
  }
  const hand = link('l1', 'a', 'b', 'e', 'w', { handRoute: { axis: 'x', turns: [[.25, 0]] } });
  assert.deepEqual(connectionGeometry(hand, scene(a, b, hand, link('l2', 'b', 'a', 'w', 'e'))).path.points, drawn(hand, a, b));
});

test('un texte de liaison passe à la ligne, puis rapetisse, avant d’être coupé', () => {
  const lay = (text, fontSize, distance) => {
    const area = connectionLabelArea({ type: 'connector', text, fontSize }, { x: 0, y: 0 }, { x: distance, y: 0 });
    return layoutConnectionLabel(area, value => Array.from(value).length * fontSize * .55);
  };
  assert.deepEqual(lay('si le budget est validé', 15, 100).rows.map(row => row.text), ['si le', 'budget est', 'validé']);
  assert.equal(lay('mène à', 15, 68).text, 'mène à');
  const large = lay('Accord du client', 256, 800);
  assert.equal(large.text, 'Accord du client');
  assert.ok(large.size > 60 && large.w <= 800);
  assert.match(lay('Une phrase vraiment très longue qui ne tiendra jamais ici, même serrée', 15, 100).text, /…$/u);
});

test('une copie sans ses objets garde les bouts et le chemin affichés, boucle comprise', () => {
  const [a, b] = [note('a', 0, 0), note('b', 400, 300)];
  for (const line of [link('l', 'a', 'b', 'e', 'w'), link('l', 'a', 'b', 'e', 'e'), link('l', 'a', 'b', undefined, undefined, { lineRoute: 'straight' }), link('l', 'a', 'a')]) {
    const objects = scene(a, b, line);
    const shown = connectionGeometry(line, objects).path.points;
    const [copy] = detachExternalLinks([line], id => objects.get(id));
    assert.equal(copy.fromId ?? copy.toId, undefined);
    const points = connectionGeometry(copy, scene(copy)).path.points;
    assert.equal(points.length, shown.length);
    points.forEach((point, index) => { for (const axis of ['x', 'y']) assert.ok(Math.abs(point[axis] - shown[index][axis]) < .01, JSON.stringify([points, shown])); });
  }
});

test('un objet supprimé laisse le bout de sa liaison là où on le voyait', () => {
  const [a, b] = [note('a', 0, 0), note('b', 400, 300)], line = link('l', 'a', 'b', 'e', 'w');
  const [settled, ...others] = settledLines(['b'], [a, b, line, link('fixe', 'a', 'b', 's', 'n', { locked: true })]);
  assert.equal(others.length, 0);
  assert.deepEqual(Object.keys(settled.after).sort(), ['h', 'points', 'w', 'x', 'y'], 'le lien reste écrit');
  assert.deepEqual({ x: settled.after.x + settled.after.points[1].x, y: settled.after.y + settled.after.points[1].y }, { x: 400, y: 380 });
  // Sans l’objet, chaque sorte de liaison garde ses deux bouts où on les voyait ; avec lui, elle retrouve son tracé.
  for (const line of [link('l', 'a', 'b', 'e', 'w'), link('l', 'a', 'b', 'n', 's'), link('l', 'a', 'b'), link('l', 'a', 'b', undefined, undefined, { lineRoute: 'straight' }), link('l', 'a', 'b', 'e', 'w', { lineRoute: 'curve' })]) {
    const shown = connectionGeometry(line, scene(a, b, line));
    for (const [gone, ...left] of [[['b'], a], [['a'], b], [['a', 'b']]]) {
      const [{ after }] = settledLines(gone, [a, b, line]);
      const kept = { ...line, ...after }, alone = connectionGeometry(kept, scene(...left, kept));
      for (const end of ['start', 'end']) for (const axis of ['x', 'y']) assert.ok(Math.abs(alone[end][axis] - shown[end][axis]) < 1, JSON.stringify([line, gone, end, alone[end], shown[end]]));
      assert.deepEqual(connectionGeometry(kept, scene(a, b, kept)).path.points, shown.path.points);
      assert.deepEqual(settledLines(gone, [a, b, kept]).map(({ after }) => after), [], 'posée une fois');
    }
  }
});

test('un second objet créé du même côté se range à côté du premier', () => {
  const source = note('a', 0, 0), first = linkedCopy(source, 'e');
  const second = linkedCopy(source, 'e', { others: [source, first] });
  const third = linkedCopy(source, 'e', { others: [source, first, second] });
  assert.equal(second.x, first.x);
  assert.ok(second.y >= first.y + first.h);
  assert.ok(third.y + third.h <= first.y);
  assert.equal(linkedCopy(source, 'e', { others: [note('zone', 200, 0, { type: 'frame' })] }).y, 0);
});

test('aligner et ranger mesurent ce qu’on voit d’un objet tourné, et une idée emmène sa branche', () => {
  const turned = [0, 1, 2].map(index => ({ id: `t${index}`, type: 'rect', x: 0, y: index * 50, w: 240, h: 40, rotation: 90, rotationActive: true }));
  const places = new Map(arrange(turned, turned, 'pack-column').map(({ objectId, patch }) => [objectId, patch.y]));
  const tops = turned.map(({ id, y }) => places.get(id) ?? y);
  assert.deepEqual([tops[1] - tops[0], tops[2] - tops[1]], [264, 264]);

  const node = (id, x, y, mindMapParentId) => ({ id, type: 'rect', x, y, w: 160, h: 60, text: id, mindMapParentId });
  const map = [node('rac', -600, 0, null), node('b1', -372, -50, 'rac'), node('b2', -372, 50, 'rac')], sticky = { id: 'n', type: 'sticky', x: 200, y: 200, w: 160, h: 160 };
  const moved = arrange([...map, sticky], [map[0], sticky], 'right', [...map, sticky]);
  assert.deepEqual(new Set(moved.map(({ objectId }) => objectId)), new Set(['rac', 'b1', 'b2']));
  assert.equal(new Set(moved.map(({ objectId, patch }) => patch.x - map.find(({ id }) => id === objectId).x)).size, 1);
  const siblings = arrange([...map, sticky], [map[1], { ...map[2], x: -300 }], 'left');
  assert.deepEqual(siblings.map(({ objectId, patch }) => [objectId, patch.x]), [['b2', -372]]);
});

test('une branche repliée suit le nœud qui la cache, pas celle que l’on voit ailleurs', () => {
  const node = (id, mindMapParentId) => ({ id, type: 'rect', x: 0, y: 0, w: 160, h: 60, mindMapParentId });
  const map = [node('rac', null), node('a', 'rac'), node('a1', 'a'), node('a2', 'a1'), node('b', 'rac')];
  const hidden = new Set(['a1', 'a2']);
  const folded = chosen => foldedBranches(map, hidden, map.filter(({ id }) => chosen.includes(id))).map(({ id }) => id);
  assert.deepEqual(folded(['a']), ['a1', 'a2']);
  assert.deepEqual(folded(['rac']), []);
  assert.deepEqual(folded(['rac', 'a', 'b']), ['a1', 'a2']);
});

test('une zone pleine pose la note suivante tout à fait dehors', () => {
  const area = { id: 'z', type: 'frame', x: 0, y: 0, w: 400, h: 200 };
  const first = { id: '1', type: 'sticky', x: 20, y: 20, w: 160, h: 160 }, second = { ...first, id: '2', x: 204 };
  assert.ok(nextStickyPlace(second, [area, first, second], area).x >= 400);
});

test('bords collés, centres confondus et troisième liaison en cours de tracé se dessinent', () => {
  const a = note('a', 0, 0);
  for (const b of [note('b', 160, 0), note('b', 0, 160), note('b', 0, 0), note('b', 80, 0)]) for (const sides of [[], ['e', 'w']]) {
    for (const point of drawn(link('l', 'a', 'b', ...sides), a, b)) assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
  }
  const b = note('b', 400, 0), first = link('l1', 'a', 'b', 'e', 'w'), second = link('l2', 'a', 'b', 'e', 'w');
  const [start] = connectionGeometry(link('l3', 'a', 'b', 'e', 'w'), scene(a, b, first, second)).path.points;
  assert.ok(Math.abs(start.y - 80) <= 24.01);
});

test('un fond sous l’objet de départ n’éloigne pas la suite', () => {
  const source = note('a', 0, 0);
  assert.equal(linkedCopy(source, 'e', { others: [note('fond', -500, -500, { w: 2000, h: 2000 })] }).y, 0);
});

test('aligner mesure ce qu’on voit : une branche repliée suit sans compter, un groupe reste entier', () => {
  const node = (id, x, y, mindMapParentId, more) => ({ id, type: 'rect', x, y, w: 160, h: 60, mindMapParentId, ...more });
  const map = [node('a', 0, 0, null), node('a1', 300, 0, 'a'), node('b', 50, 200, null)];
  const moved = Object.fromEntries(arrange(map, [map[0], map[2]], 'right', map, new Set(['a1'])).map(({ objectId, patch }) => [objectId, patch.x]));
  assert.deepEqual(moved, { a: 50, a1: 350 });
  const grouped = [node('p', 0, 0, null), node('c', 200, 0, 'p', { groupId: 'g' }), { ...note('r', 500, 0), groupId: 'g' }, note('s', 900, 300)];
  assert.deepEqual(new Set(arrange(grouped, grouped, 'right').map(({ patch }) => patch.x === undefined ? 0 : 1)).size, 1);
  assert.equal(arrange(grouped, grouped, 'right').length, 3);
});
