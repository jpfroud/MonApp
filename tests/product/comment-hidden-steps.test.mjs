import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { newFrameStyle } from '../../server/frame-appearance.mjs';
import { at, commentedBoard, placeOf } from './comment-support.mjs';
import { commentCurtain, curtainHolds } from '../../server/comment-curtains.mjs';

const area = (x, y, w, h, fields) => ({ id: randomUUID(), type: 'frame', text: 'Zone', x, y, w, h, ...fields });
const note = (x, y, w, h, fields) => ({ id: randomUUID(), type: 'sticky', text: 'Note', x, y, w, h, ...fields });
/** La page juge avec la même règle. */
const isHidden = (steps, { position }) => steps.some(step => curtainHolds(commentCurtain(step), position));
const negotiated = Object.fromEntries(['Paragraphs', 'Frames', 'Nesting', 'Objects'].map(kind => [`X-Canevif-Outline-${kind}`, '1']));

/** Tableau dont ces objets sont des étapes masquées du plan. */
async function hidden(t, objects, steps) {
  const f = await commentedBoard(t, objects);
  const outline = `${f.path}/presentation-outline`;
  const get = async path => (await f.call(f.owner, path, 'GET', undefined, negotiated)).data;
  const change = async (path, body) => {
    const { status, data } = await f.call(f.owner, path, 'PATCH', body, negotiated);
    assert.equal(status, 200, data.message);
  };
  const generations = new Map();
  const cover = async (action, { id }) => change(`${outline}/covers`,
    { action, objectId: id, generation: generations.get(id), draftScope: (await get(f.path)).draftScope });
  for (const step of steps) {
    const [{ outline: { version } }, { revision, draftScope }] = [await get(outline), await get(f.path)];
    await change(outline, { action: 'add', objectId: step.id, kind: step.type, observedRevision: revision, expectedVersion: version, draftScope });
    generations.set(step.id, (await get(outline)).outline.steps.find(({ id }) => id === step.id).generation);
    await cover('hide', step);
  }
  const layout = ({ x, y, frameParentId = null }) => ({ expectedFrameLayout: { x, y, parentId: frameParentId } });
  const shift = (dx, dy, moved = objects) => f.batch(moved.map(object => {
    const expected = layout(object);
    object.x += dx;
    object.y += dy;
    return { kind: 'update', objectId: object.id, patch: { x: object.x, y: object.y }, ...expected };
  }), 'op-batch');
  /** Range une étape dans une zone : le plan ne prend une zone qu’avant. */
  async function attach(step, { id: frameParentId }) {
    assert.equal((await f.operation({ kind: 'update', objectId: step.id, patch: { frameParentId }, ...layout(step) })).type, 'op');
    step.frameParentId = frameParentId;
  }
  return { ...f, shift, attach, cover };
}

test('une étape masquée emporte ses fils quand sa zone bouge, et rien d’autre', { timeout: 20_000 }, async t => {
  const outer = area(0, 0, 1200, 800);
  const step = area(100, 100, 400, 300);
  const inside = note(140, 140, 100, 100, { frameParentId: step.id });
  const f = await hidden(t, [outer, step, inside], [step]);
  await f.attach(step, outer);
  const under = await f.post(f.owner, 'Sous le rideau', { position: { x: 300, y: 200 } });
  const reply = await f.post(f.member, 'Une réponse', { parentId: under.id });
  const beside = await f.post(f.owner, 'À côté', { position: { x: 700, y: 500 } });
  const crossed = await f.post(f.owner, 'Sur le passage', { position: { x: 600, y: 300 } });
  const attached = await f.post(f.owner, 'Sur le post-it', { objectId: inside.id });
  const places = async () => {
    const comments = await f.comments();
    return [under, reply, beside, crossed, attached].map(({ id }) => placeOf(comments.get(id)));
  };

  f.reader.seen.length = 0;
  assert.equal((await f.shift(200, 50)).type, 'op');
  assert.deepEqual(await places(), [at(500, 250), at(500, 250), at(700, 500), at(600, 300), { objectId: inside.id }]);
  // Les autres apprennent la nouvelle place du fil et de sa réponse, une fois.
  const announced = f.reader.seen.filter(({ type }) => type === 'comment').map(({ comment }) => [comment.text, comment.position]);
  assert.deepEqual(announced.sort(), [['Sous le rideau', { x: 500, y: 250 }], ['Une réponse', { x: 500, y: 250 }]]);

  // Un fil visible sur lequel le rideau n’a fait que passer reparaît à sa place, même après plusieurs déplacements.
  assert.ok(isHidden([step], crossed));
  assert.equal((await f.shift(10, 10)).type, 'op');
  assert.equal((await f.shift(-210, -60)).type, 'op');
  assert.deepEqual(await places(), [at(300, 200), at(300, 200), at(700, 500), at(600, 300), { objectId: inside.id }]);
  assert.ok(!isHidden([step], crossed));

  // Révélée puis masquée de nouveau, l’étape cache tout ce qui est alors sous elle.
  assert.equal((await f.shift(200, 50)).type, 'op');
  await f.cover('reveal', step);
  await f.cover('hide', step);
  assert.equal((await f.shift(-200, -50)).type, 'op');
  assert.deepEqual((await places())[3], at(400, 250));
});

test('sous plusieurs étapes masquées, un fil tient à la plus petite', { timeout: 20_000 }, async t => {
  const [large, small, near] = [area(0, 0, 1000, 600), area(700, 100, 200, 200), area(1020, 0, 400, 400)];
  const sticking = note(930, 200, 180, 100, { frameParentId: large.id });
  const f = await hidden(t, [large, small, near, sticking], [large, small, near]);
  const deep = await f.post(f.owner, 'Dans la petite', { position: { x: 800, y: 200 } });
  const attached = await f.post(f.owner, 'Sur le post-it', { objectId: sticking.id });
  // Le post-it dépasse sur l’étape voisine : son fil reste sous celle qui le cachait.
  await f.remove(sticking.id);
  assert.deepEqual(placeOf((await f.comments()).get(attached.id)), at(999, 248));
  // La grande se referme, la petite ne bouge pas : ce qu’elle cache non plus.
  assert.equal((await f.operation({ kind: 'update', objectId: large.id, patch: { w: 600 } })).type, 'op');
  const comments = await f.comments();
  assert.deepEqual([deep, attached].map(({ id }) => placeOf(comments.get(id))), [at(800, 200), at(599, 248)]);
});

test('une étape masquée dans une autre emporte ses fils une seule fois', { timeout: 20_000 }, async t => {
  const outer = area(0, 0, 1200, 800);
  const step = area(100, 100, 400, 300);
  const f = await hidden(t, [outer, step], [outer, step]);
  await f.attach(step, outer);
  const [deep, shallow] = [await f.post(f.owner, 'Dans les deux', { position: { x: 300, y: 200 } }), await f.post(f.owner, 'Dans la grande', { position: { x: 700, y: 500 } })];
  assert.equal((await f.shift(-40, 60)).type, 'op');
  assert.equal((await f.shift(100, 0, [step])).type, 'op');
  const comments = await f.comments();
  assert.deepEqual([deep, shallow].map(({ id }) => placeOf(comments.get(id))), [at(360, 260), at(660, 560)]);
});

test('réduite, une étape masquée garde ses fils sous son rideau', { timeout: 20_000 }, async t => {
  const steps = [area(100.4, 100.6, 400, 300), note(900, 100, 200, 200)];
  const f = await hidden(t, steps, steps);
  const threads = await Promise.all([[480, 380], [130, 390], [1080, 280]].map(([x, y]) => f.post(f.owner, 'Près du bord', { position: { x, y } })));
  assert.ok(threads.every(thread => isHidden(steps, thread)));
  for (const step of steps) {
    [step.w, step.h] = [step.w / 2 + .6, step.h / 2 + .6];
    assert.equal((await f.operation({ kind: 'update', objectId: step.id, patch: { w: step.w, h: step.h } })).type, 'op');
  }
  const comments = await f.comments();
  assert.deepEqual(threads.map(({ id }) => placeOf(comments.get(id))), [at(300, 250), at(130, 250), at(1000, 200)]);
  assert.ok(threads.every(({ id }) => isHidden(steps, comments.get(id))));
});

test('une zone masquée devenue grille garde les fils posés sur son titre', { timeout: 20_000 }, async t => {
  const zone = area(100, 36, 400, 264, newFrameStyle);
  const f = await hidden(t, [zone], [zone]);
  const threads = [await f.post(f.owner, 'Sur le titre', { position: { x: 200, y: 60 } }), await f.post(f.owner, 'Au-dessus', { position: { x: 200, y: 20 } })];
  const places = async () => {
    const comments = await f.comments();
    return threads.map(({ id }) => placeOf(comments.get(id)));
  };
  const organize = async (path, change) => {
    const { data: { revision: observedRevision, draftScope } } = await f.call(f.owner, f.path);
    const { status, data } = await f.call(f.owner, `${f.path}/${path}`, 'POST', { id: randomUUID(), draftScope, observedRevision, ...change });
    assert.equal(status, 200, data.message);
  };
  // La grille commence à ses post-it, 64 plus bas ; la zone que l’on voit garde son bord haut.
  const free = { x: 100, y: 36, w: 400, h: 264, parentId: null, noteIds: null, notes: [] };
  await organize('area-layouts', { areaId: zone.id, expected: free, next: { ...free, y: 100, h: 80, noteIds: [] } });
  assert.deepEqual(await places(), [at(200, 60), at(200, 20)]);
  const grid = { x: 100, y: 100, w: 400, h: 80, text: 'Zone', noteIds: [] };
  const { h: _h, ...next } = { ...grid, x: 600, y: 300 };
  await organize('grid-areas', { areas: [{ id: zone.id, expected: grid, next }], notes: [] });
  assert.deepEqual(await places(), [at(700, 260), at(200, 20)]);
  // Un titre plus petit remonte moins haut : le fil reste sous le rideau.
  assert.equal((await f.operation({ kind: 'update', objectId: zone.id, patch: { fontSize: 14 } })).type, 'op');
  assert.deepEqual(await places(), [at(700, 266), at(200, 20)]);
});

test('supprimé sous une étape masquée, ce qui en dépasse y laisse ses fils', { timeout: 20_000 }, async t => {
  const step = area(100, 100, 400, 300);
  const sticking = note(450, 150, 200, 100, { frameParentId: step.id });
  const far = note(1500, 150, 100, 100);
  const link = { id: randomUUID(), type: 'connector', x: 550, y: 200, w: 1000, h: 0, fromId: sticking.id, toId: far.id };
  const f = await hidden(t, [step, sticking, far, link], [step]);
  const threads = await Promise.all([sticking, link, far].map(({ id }) => f.post(f.owner, 'À sa place', { objectId: id })));
  for (const { id } of [link, sticking, far]) await f.remove(id);
  const comments = await f.comments();
  assert.deepEqual(threads.map(({ id }) => placeOf(comments.get(id))), [at(499, 198), at(499, 200), at(1588, 198)]);
  assert.deepEqual(threads.map(({ id }) => isHidden([step], comments.get(id))), [true, true, false]);
  await f.restore(sticking);
  assert.deepEqual(placeOf((await f.comments()).get(threads[0].id)), { objectId: sticking.id });
});

test('un déplacement refusé ne bouge ni n’annonce aucun fil d’une étape masquée', { timeout: 20_000 }, async t => {
  const step = area(100, 100, 400, 300);
  const f = await hidden(t, [step], [step]);
  const thread = await f.post(f.owner, 'Sous le rideau', { position: { x: 300, y: 200 } });
  await f.reader.live.next(message => message.type === 'comment' && message.comment.id === thread.id);
  f.reader.seen.length = 0;
  const refused = await f.shift(200, 0, [step, note(0, 0, 100, 100)]);
  assert.deepEqual([refused.type, refused.code], ['batch-error', 'object_not_found']);
  assert.deepEqual((await f.comments()).get(thread.id), thread);
  await f.post(f.owner, 'Repère de fin');
  await f.reader.live.next(message => message.type === 'comment' && message.comment.text === 'Repère de fin');
  assert.deepEqual(f.reader.seen.map(({ comment }) => comment?.text), ['Repère de fin']);
});
