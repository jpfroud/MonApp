import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scaledSelection, stretchedSelection } from '../../src/selection-scale.ts';
import { turnedSelection } from '../../src/turn-selection.ts';
import { gestureMotion } from '../../src/motions/gesture-motion.ts';
import { createMotionSender } from '../../src/motions/motion-sender.ts';
import { createMotionOverlay } from '../../src/motions/object-motions.ts';

globalThis.window ??= globalThis;
const note = (id, x = 0, fields = {}) => ({ id, type: 'sticky', x, y: 0, w: 100, h: 100, ...fields });
const byId = objects => new Map(objects.map(object => [object.id, object]));
const wire = value => JSON.parse(JSON.stringify(value));
const with_ = (before, places) => new Map([...before].map(([id, object]) => [id, places.has(id) ? { ...object, ...places.get(id) } : object]));
const none = new Set();

/** Ce que peint une autre page pour ce geste, sur son propre tableau. */
function painted(scene, motion, mine = none) {
  const overlay = createMotionOverlay(() => false);
  overlay.receive({ started: [wire({ id: 1, key: 1, ...motion })], moved: [], ended: [] });
  overlay.overlay.step(0, true);
  const positions = new Map(scene);
  return { positions, moved: overlay.overlay.apply(positions, mine), overlay };
}

test('a large move sends one common place, an area carries its content, and a saved move is not applied twice', () => {
  const area = { ...note('zone', 0), type: 'frame', w: 900, h: 900 };
  const inside = Array.from({ length: 200 }, (_, index) => note(`n${index}`, index * 10, { frameParentId: 'zone' }));
  const before = byId([area, ...inside]);
  const after = new Map([...before].map(([id, object]) => [id, { ...object, x: object.x + 40, y: object.y + 5 }]));
  const motion = gestureMotion(before, after, { kind: 'move', ids: [...before.keys()] });
  assert.deepEqual(motion.ids, ['zone']);
  assert.deepEqual([motion.kind, motion.values], ['at', [40, 5]]);
  const seen = painted(before, motion);
  assert.equal(seen.moved.size, 201);
  assert.deepEqual([seen.positions.get('n7').x, seen.positions.get('n7').y], [110, 5]);
  assert.equal(painted(after, motion).moved.size, 0, 'une fois enregistré, rien ne s’ajoute');

  const free = byId(inside.map(({ frameParentId, ...object }) => object));
  const common = gestureMotion(free, new Map([...free].map(([id, object]) => [id, { ...object, x: object.x + 3 }])), { kind: 'move', ids: [...free.keys()] });
  assert.equal(common.ids.length, 200);
  assert.deepEqual(common.values, [3, 0]);
  // Une zone dont un objet verrouillé reste en place envoie la liste de ce qui bouge vraiment.
  const partial = new Map(after).set('n0', before.get('n0'));
  assert.equal(gestureMotion(before, partial, { kind: 'move', ids: [...before.keys()] }).ids.length, 200);
});

test('scaling and turning a selection paint exactly what the author sees, once', () => {
  const before = byId([note('a'), note('b', 300, { h: 50 }), { ...note('t', 500), type: 'pen', points: [{ x: 0, y: 0 }, { x: 100, y: 100 }] }]);
  const objects = [...before.values()];
  const frame = { x: 0, y: 0, w: 600, h: 100 };
  const scaled = with_(before, scaledSelection(objects, 'se', { x: 900, y: 150 }, frame));
  const scale = gestureMotion(before, scaled, { kind: 'scale', ids: ['a', 'b', 't'], handle: 'se', end: { x: 900, y: 150 }, frame });
  assert.deepEqual(painted(before, scale).positions, scaled);
  assert.equal(painted(scaled, scale).moved.size, 0);
  const turned = with_(before, turnedSelection(objects, { x: 300, y: 50 }, 30));
  const turn = gestureMotion(before, turned, { kind: 'turn', ids: ['a', 'b', 't'], center: { x: 300, y: 50 }, angle: 30 });
  assert.deepEqual(painted(before, turn).positions, turned);
  assert.equal(painted(turned, turn).moved.size, 0);
});

test('a stretched selection paints for the others what the author sees, by a corner or a side', () => {
  const before = byId([note('a', 0, { type: 'rect', w: 100, h: 100 }), note('b', 300, { type: 'ellipse', w: 100, h: 50 })]);
  const frame = { x: 0, y: 0, w: 400, h: 100 };
  for (const [handle, end] of [['se', { x: 800, y: 50 }], ['w', { x: -400, y: 0 }]]) {
    const stretched = with_(before, stretchedSelection([...before.values()], handle, end, frame));
    const motion = gestureMotion(before, stretched, { kind: 'stretch', ids: ['a', 'b'], handle, end, frame });
    assert.equal(motion.kind, 'stretch');
    assert.deepEqual(painted(before, motion).positions, stretched);
    assert.equal(painted(stretched, motion).moved.size, 0);
  }
});

test('a resized or rotated object takes its place, and what this person holds keeps its own', () => {
  const before = byId([note('a'), note('b', 300)]);
  const after = new Map(before).set('a', { ...before.get('a'), w: 180, h: 160, rotation: 20, rotationActive: true });
  const motion = gestureMotion(before, after, { kind: 'places', main: 'a' });
  const { positions } = painted(before, motion);
  assert.deepEqual([positions.get('a').w, positions.get('a').h, positions.get('a').rotation], [180, 160, 20]);
  assert.equal(positions.get('b'), before.get('b'));
  assert.equal(painted(before, motion, new Set(['a'])).positions.get('a'), before.get('a'));
  const many = byId(Array.from({ length: 80 }, (_, index) => note(`n${index}`)));
  const moved = new Map([...many].map(([id, object]) => [id, { ...object, w: 120 }]));
  assert.deepEqual(gestureMotion(many, moved, { kind: 'places', main: 'n3' }).ids, ['n3']);
  assert.equal(gestureMotion(many, moved, { kind: 'places' }), undefined);
});

test('a note pulled by someone else keeps its exact proportions, whatever the relay rounds', () => {
  for (const [w, h] of [[160, 160], [800 / 3, 160], [83, 700]]) {
    const before = byId([note('a', 0, { w, h })]);
    for (let scale = 0.2; scale < 4; scale *= 1.07) {
      const after = new Map(before).set('a', { ...before.get('a'), w: w * scale, h: h * scale });
      const seen = painted(before, gestureMotion(before, after, { kind: 'places', main: 'a' })).positions.get('a');
      assert.ok(Math.abs(seen.w / seen.h - w / h) < 1e-9, `${w} × ${h} × ${scale}`);
      assert.ok(Math.abs(seen.w - w * scale) < 0.2);
    }
  }
});

test('the received place is approached smoothly, and a gesture that ends or a lost connection gives the object back', async () => {
  const overlay = createMotionOverlay(key => key === 9);
  const scene = byId([note('a')]);
  const x = () => { const positions = new Map(scene); overlay.overlay.apply(positions, none); return positions.get('a').x; };
  const motion = { id: 1, key: 1, ids: ['a'], from: [0, 0, 100, 100, 0], kind: 'at', values: [10, 0] };
  overlay.receive({ started: [motion, { ...motion, id: 2, key: 9, values: [999, 0] }], moved: [], ended: [] });
  overlay.overlay.step(performance.now());
  await new Promise(resolve => { setTimeout(resolve, 50); });
  overlay.receive({ started: [], moved: [[1, [110, 0]]], ended: [] });
  const heard = performance.now();
  assert.equal(overlay.overlay.step(heard + 16), true);
  assert.ok(x() > 10 && x() < 110);
  assert.equal(overlay.overlay.step(heard + 16), true, 'deux images de même heure ne finissent pas le mouvement');
  for (let time = heard + 32; time < heard + 2000; time += 16) overlay.overlay.step(time);
  assert.equal(x(), 110);
  assert.equal(overlay.overlay.step(heard + 2016), false);
  overlay.receive({ started: [], moved: [], ended: [1] });
  await new Promise(resolve => { setTimeout(resolve, 120); });
  assert.equal(x(), 0);
  overlay.receive({ started: [motion], moved: [], ended: [] });
  overlay.clear();
  assert.equal(overlay.overlay.active, false);
});

test('un objet lâché finit son chemin jusqu’à sa place enregistrée, sans y sauter ni revenir', async () => {
  const overlay = createMotionOverlay(() => false, 20);
  let scene = byId([note('a')]);
  const x = () => { const positions = new Map(scene); overlay.overlay.apply(positions, none); return positions.get('a').x; };
  overlay.receive({ started: [{ id: 1, key: 1, ids: ['a'], from: [0, 0, 100, 100, 0], kind: 'at', values: [100, 0], at: 0 }], moved: [], ended: [] });
  overlay.overlay.step(performance.now());
  // Le geste va jusqu’à 130, mais son dernier envoi s’est arrêté à 100.
  scene = byId([note('a', 130)]);
  overlay.receive({ started: [], moved: [], ended: [1] });
  assert.equal(x(), 100);
  const now = performance.now();
  assert.equal(overlay.overlay.step(now + 20), true);
  assert.ok(x() > 100 && x() < 130, String(x()));
  for (let time = now; time < now + 300; time += 16) overlay.overlay.step(time);
  assert.equal(x(), 130);
  await new Promise(resolve => { setTimeout(resolve, 60); });
  assert.equal(overlay.overlay.active, false);
  overlay.clear();
});

test('a gesture is announced once, then at most twenty times a second, and ends after its save', async () => {
  const sent = [];
  let saving = true;
  const sender = createMotionSender({ ready: () => true, busy: () => false, send: message => sent.push(message), awaits: () => saving });
  const action = {};
  let place = 0;
  const read = () => ({ ids: ['a', 'b'], from: [0, 0, 1, 1, 0], kind: 'at', values: [place, 0] });
  for (const until = performance.now() + 450; performance.now() < until; await new Promise(resolve => { setTimeout(resolve, 8); })) {
    place += 1;
    sender.follow(action, read);
  }
  assert.ok(sent.length >= 3 && sent.length <= 10, String(sent.length));
  assert.equal(sent.filter(({ ids }) => ids).length, 1);
  assert.ok(sender.isOwn(sent[0].key));
  sender.finish();
  await new Promise(resolve => { setTimeout(resolve, 120); });
  assert.notDeepEqual(sent.at(-1), {});
  saving = false;
  await new Promise(resolve => { setTimeout(resolve, 120); });
  assert.deepEqual(sent.at(-1), {});
  sender.close();
});

test('un clic juste après un lâcher n’oublie pas de terminer le geste précédent', async () => {
  const sent = [];
  let saving = true;
  const sender = createMotionSender({ ready: () => true, busy: () => false, send: message => sent.push(message), awaits: () => saving });
  sender.follow({}, () => ({ ids: ['a'], from: [0, 0, 1, 1, 0], kind: 'at', values: [5, 0] }));
  assert.equal(sent.length, 1);
  sender.finish();
  // Un simple appui sur un autre objet : rien ne bouge.
  sender.follow({}, () => undefined);
  sender.finish();
  await new Promise(resolve => { setTimeout(resolve, 80); });
  assert.equal(sent.length, 1, 'l’enregistrement de « a » est attendu');
  saving = false;
  await new Promise(resolve => { setTimeout(resolve, 120); });
  assert.deepEqual(sent, [sent[0], {}]);
  sender.close();
});

test('une place gardée attend que le tableau peint la montre ; un geste abandonné, que la page ait peint ce qu’elle avait reçu', async () => {
  let painted = false;
  const overlay = createMotionOverlay(() => false, 10, () => () => painted);
  let scene = byId([note('a')]);
  const x = () => { const positions = new Map(scene); overlay.overlay.apply(positions, none); return positions.get('a').x; };
  const motion = { id: 1, key: 1, ids: ['a'], from: [0, 0, 100, 100, 0], kind: 'at', values: [90, 0], at: 0 };
  const pause = () => new Promise(resolve => { setTimeout(resolve, 150); });
  const drawn = () => { overlay.overlay.step(performance.now(), true); return x(); };
  overlay.receive({ started: [motion], moved: [], ended: [] });
  overlay.receive({ started: [], moved: [], ended: [1], kept: [1] });
  painted = true;
  await pause();
  assert.equal(drawn(), 90, 'l’enregistrement n’est pas arrivé');
  scene = byId([note('a', 100)]);
  assert.equal(x(), 90);
  await pause();
  assert.equal(drawn(), 100);
  // Une fois à sa place, le geste se retire de lui-même.
  await new Promise(resolve => { setTimeout(resolve, 600); });
  assert.equal(overlay.overlay.active, false);
  scene = byId([note('a')]);
  painted = false;
  overlay.receive({ started: [{ ...motion, id: 2 }], moved: [], ended: [] });
  overlay.receive({ started: [], moved: [], ended: [2] });
  await pause();
  assert.equal(drawn(), 90, 'la page n’a pas encore peint');
  painted = true;
  await pause();
  assert.equal(drawn(), 0);
  overlay.clear();
});

test('la fin d’un geste dit si l’objet a gardé sa place, même quand un autre geste suit aussitôt', async () => {
  const sent = [];
  let saving = true;
  const objects = byId([note('a'), note('b', 500)]);
  const shown = byId([note('a', 50), note('b', 500)]);
  const sender = createMotionSender({ ready: () => true, busy: () => false, send: message => sent.push(message), awaits: () => saving, current: id => objects.get(id) });
  sender.follow({}, () => ({ ids: ['a'], from: [0, 0, 100, 100, 0], kind: 'at', values: [50, 0] }), id => shown.get(id));
  sender.finish();
  // Sa réponse tarde : l’écran de l’auteur le montre déjà en place.
  await new Promise(resolve => { setTimeout(resolve, 60); });
  sender.follow({}, () => ({ ids: ['b'], from: [500, 0, 100, 100, 0], kind: 'at', values: [600, 0] }), id => objects.get(id));
  assert.equal(sent.at(-1).kept, true);
  sender.finish();
  saving = false;
  await new Promise(resolve => { setTimeout(resolve, 120); });
  assert.deepEqual(sent.at(-1), {}, 'le second geste est abandonné');
  sender.close();
});

test('un objet lâché rejoint sa place enregistrée dès qu’elle est peinte, avant la fin du geste, et un rappel ne l’en retire pas', async () => {
  const overlay = createMotionOverlay(() => false, 20);
  let scene = byId([note('a')]);
  const x = () => { const positions = new Map(scene); overlay.overlay.apply(positions, none); return positions.get('a').x; };
  const play = async duration => { for (const until = performance.now() + duration; performance.now() < until; await new Promise(resolve => { setTimeout(resolve, 10); })) overlay.overlay.step(performance.now()); };
  overlay.receive({ started: [{ id: 1, key: 1, ids: ['a'], from: [0, 0, 100, 100, 0], kind: 'at', values: [100, 0] }], moved: [], ended: [] });
  // Bouton encore tenu : une modification d’une autre personne ne prend pas l’objet à qui le tient.
  scene = byId([note('a', 5)]);
  await play(100);
  assert.equal(x(), 100);
  scene = byId([note('a')]);
  overlay.receive({ started: [], moved: [[1, [100, 0]]], ended: [], dropped: [1] });
  await play(100);
  assert.equal(x(), 100, 'pas encore enregistré');
  // Rangé ailleurs que là où il a été lâché, comme dans une grille.
  scene = byId([note('a', 40)]);
  x();
  await play(300);
  assert.equal(x(), 40);
  overlay.receive({ started: [], moved: [[1, [100, 0]]], ended: [] });
  await play(100);
  assert.equal(x(), 40);
  await new Promise(resolve => { setTimeout(resolve, 600); });
  assert.equal(overlay.overlay.active, false);
});

test('deux déplacements rapprochés du même objet : le premier, qui se retire, ne le ramène jamais en arrière', async () => {
  let shown = false;
  const overlay = createMotionOverlay(() => false, 20, () => () => shown);
  const [start, middle, end] = [note('a', 0), note('a', 100), note('a', 300)];
  const place = scene => {
    overlay.overlay.step(performance.now(), true);
    const positions = byId([scene]);
    overlay.overlay.apply(positions, none);
    return positions.get('a').x;
  };
  const moved = (id, from, to) => overlay.receive({ started: [wire({ id, key: id, ids: ['a'], from: [from, 0, 100, 100, 0], kind: 'at', values: [to, 0] })], moved: [], ended: [] });
  moved(1, 0, 100);
  overlay.receive({ started: [], moved: [], ended: [1], kept: [1] });
  assert.equal(place(start), 100);
  assert.equal(place(middle), 100);
  // Le second commence avant que le premier se soit retiré, et finit pareil.
  moved(2, 100, 300);
  assert.equal(place(start), 300, 'le second geste se voit aussitôt');
  overlay.receive({ started: [], moved: [], ended: [2], kept: [2] });
  shown = true;
  await new Promise(resolve => { setTimeout(resolve, 60); });
  assert.equal(place(start), 300, 'son enregistrement n’est pas encore peint : il garde l’objet');
  assert.equal(place(middle), 300);
  assert.equal(place(end), 300, 'enregistré, sans repasser par la place du premier');
  await new Promise(resolve => { setTimeout(resolve, 150); });
  assert.equal(place(end), 300);
  assert.equal(overlay.overlay.active, false);
  overlay.clear();
});

test('un geste qui prend un objet lâché et un autre ne décale pas le second', () => {
  const overlay = createMotionOverlay(() => false);
  const scene = byId([note('a', 0), note('b', 500)]);
  const at = (ids, from, to) => ({ ids, from: [from, 0, 100, 100, 0], kind: 'at', values: [to, 0] });
  overlay.receive({ started: [wire({ id: 1, key: 1, ...at(['a'], 0, 100) })], moved: [], ended: [] });
  overlay.receive({ started: [], moved: [], ended: [1], kept: [1] });
  overlay.receive({ started: [wire({ id: 2, key: 2, ...at(['a', 'b'], 100, 110) })], moved: [], ended: [] });
  overlay.overlay.step(performance.now(), true);
  overlay.overlay.apply(scene, none);
  assert.equal(scene.get('b').x, 510);
  overlay.clear();
});
