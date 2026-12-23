import assert from 'node:assert/strict';
import test from 'node:test';
import { strokeCutInput } from '../../server/stroke-cut.mjs';
import { capGroups, closedAreas, cutIntact, strokeCutLost } from '../../src/drawing/cut-guards.ts';
import { joinSketch, newSketch, sketchLimit } from '../../src/drawing/sketch.ts';
import { cutStroke, strokePieces } from '../../src/drawing/stroke-cut.ts';

const at = (x, y = 0) => ({ x, y });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} au lieu de ${expected}`);

test('gommer le milieu d’un trait laisse ses deux bouts', () => {
  const [left, right, ...others] = cutStroke([at(0), at(400)], at(200, -30), at(200, 30), 25);
  assert.equal(others.length, 0);
  near(left.at(-1).x, 175);
  near(right[0].x, 225);
});

test('la gomme suit un passage oblique, un bout, un point et un trait qui repasse au même endroit', () => {
  assert.equal(cutStroke([at(0), at(100)], at(0, 40), at(100, 40), 20), undefined);
  assert.deepEqual(cutStroke([at(5)], at(0), at(0), 6), []);
  assert.deepEqual(cutStroke([at(0), at(10)], at(5), at(5), 20), []);
  const [rest] = cutStroke([at(0), at(100)], at(0), at(0), 10);
  near(rest[0].x, 10);
  // Une boucle croise deux fois la gomme : trois morceaux.
  assert.equal(cutStroke([at(0), at(100), at(100, 50), at(0, 50)], at(50, -5), at(50, 55), 5).length, 3);
});

test('les morceaux restent un seul dessin, et le plus long garde l’objet', () => {
  const stroke = { id: 'trait', type: 'pen', x: 10, y: 20, w: 100, h: 0, points: [], strokeWidth: 4 };
  const { kept, added } = strokePieces(stroke, [[at(0), at(10)], [at(30), at(60), at(100)]], 'croquis');
  assert.deepEqual(kept, { x: 40, y: 20, w: 70, h: 0, points: [at(0), at(30), at(70)], groupId: 'croquis' });
  assert.equal(added.length, 1);
  assert.equal(added[0].groupId, 'croquis');
  assert.notEqual(added[0].id, 'trait');
  assert.equal(strokePieces({ ...stroke, groupId: 'autre' }, [[at(0), at(1)], [at(3), at(4)]]).added[0].groupId, 'autre');
  assert.equal(strokePieces(stroke, [[at(0), at(1)]]).kept.groupId, undefined);
});

test('un croquis se forme au deuxième trait et ne dépasse pas la taille d’un groupe', () => {
  const objects = new Map();
  const sketch = newSketch();
  const draw = id => {
    const { stroke, joined, groupId } = joinSketch(sketch, { id, type: 'pen' }, key => objects.get(key));
    for (const other of joined) objects.set(other, { ...objects.get(other), groupId });
    objects.set(id, stroke);
    return joined;
  };
  assert.deepEqual(draw('1'), []);
  assert.equal(objects.get('1').groupId, undefined);
  assert.deepEqual(draw('2'), ['1']);
  assert.deepEqual(draw('3'), []);
  assert.equal(new Set([...objects.values()].map(({ groupId }) => groupId)).size, 1);
  objects.set('2', { ...objects.get('2'), locked: true });
  draw('4');
  assert.equal(objects.get('4').groupId, undefined);
  for (let index = 5; index < 5 + sketchLimit; index += 1) draw(String(index));
  const sizes = Map.groupBy(objects.values(), ({ groupId }) => groupId);
  assert.ok([...sizes.values()].every(({ length }) => length <= sketchLimit));
});

test('le lot de la gomme n’accepte que des traits, chacun une fois', () => {
  const geometry = { x: 0, y: 0, w: 1, h: 0, points: [at(0), at(1)] };
  const cut = operations => ({ type: 'op-batch-stroke-cut', id: 'lot', draftScope: 'portee', observedRevision: 3, operations });
  const update = { id: 'a', kind: 'update', objectId: 'trait', patch: geometry };
  const create = { id: 'b', kind: 'create', object: { id: 'reste', type: 'pen', ...geometry } };
  assert.equal(strokeCutInput(cut([update, create])).operations.length, 2);
  for (const operations of [[], [update, { ...update, id: 'c' }], [{ ...update, patch: { text: 'x' } }],
    [{ ...create, object: { ...create.object, type: 'rect' } }], [update, { ...create, id: 'a' }]]) {
    assert.throws(() => strokeCutInput(cut(operations)), { status: 400 });
  }
  assert.throws(() => strokeCutInput({ ...cut([update]), observedRevision: -1 }), { status: 400 });
});

test('un trait neuf n’attend pas ceux qui se synchronisent', () => {
  const sketch = newSketch();
  const first = { id: '1', type: 'pen' };
  joinSketch(sketch, first, () => first);
  const held = joinSketch(sketch, { id: '2', type: 'pen' }, id => id === '1' ? first : undefined, id => id === '1');
  assert.deepEqual(held.joined, []);
  const later = joinSketch(sketch, { id: '3', type: 'pen' }, id => ({ 1: first, 2: held.stroke })[id]);
  assert.deepEqual(later.joined, ['1']);
  assert.equal(later.stroke.groupId, held.stroke.groupId);
});

test('le reste le plus long garde l’objet, même tracé avec moins de points', () => {
  const dense = Array.from({ length: 30 }, (_, index) => at(index / 10));
  assert.equal(strokePieces({ id: 'trait', type: 'pen', x: 0, y: 0, w: 200, h: 0 }, [dense, [at(20), at(200)]]).kept.w, 180);
});

test('des morceaux au-delà de 200 forment un second dessin', () => {
  const others = Array.from({ length: 150 }, (_, index) => ({ id: `a${index}`, type: 'pen', groupId: 'croquis' }));
  const pieces = capGroups(Array.from({ length: 60 }, (_, index) => ({ id: `b${index}`, type: 'pen', groupId: 'croquis' })), others);
  const sizes = Map.groupBy([...others, ...pieces], ({ groupId }) => groupId);
  assert.deepEqual([...sizes.values()].map(({ length }) => length), [200, 10]);
});

test('une zone verrouillée ou pleine garde ses traits entiers', () => {
  const frame = (id, fields) => ({ id, type: 'frame', ...fields });
  const closed = closedAreas([frame('tenue', { locked: true }), frame('racine'), frame('pleine', { frameParentId: 'racine' }),
    ...Array.from({ length: 597 }, (_, index) => ({ id: `n${index}`, type: 'sticky', frameParentId: 'pleine' }))]);
  assert.equal(closed('tenue', 1), true);
  assert.equal(closed('tenue', 0), false);
  assert.equal(closed(undefined, 5), false);
  assert.equal(closed('pleine', 1), false);
  assert.equal(closed('pleine', 1), true);
});

test('annuler une coupe suppose un dessin resté tel quel', () => {
  const piece = { id: 'reste', type: 'pen', x: 60, y: 0, w: 40, h: 0, color: '#223344' };
  const left = [{ kind: 'update', objectId: 'trait', patch: { w: 40 } }, { kind: 'create', object: piece }, { kind: 'delete', objectId: 'parti' }];
  const intact = changes => {
    const objects = new Map(Object.entries({ trait: { id: 'trait', w: 40 }, reste: { ...piece, frameParentId: null }, ...changes }));
    return cutIntact(left, id => objects.get(id));
  };
  assert.equal(intact(), true);
  assert.equal(intact({ reste: { ...piece, color: '#ff0000' } }), false);
  assert.equal(intact({ reste: { ...piece, locked: true } }), false);
  assert.equal(intact({ reste: undefined }), false);
  assert.equal(intact({ trait: { id: 'trait', w: 100 } }), false);
  assert.equal(intact({ parti: { id: 'parti' } }), false);
  assert.equal(strokeCutLost('stroke_cut_changed'), true);
  assert.equal(strokeCutLost('workshop_tool_restricted'), false);
  assert.equal(strokeCutLost(), false);
});
