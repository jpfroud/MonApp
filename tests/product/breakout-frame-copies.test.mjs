import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBreakoutFrameCopies } from '../../src/breakout-frame-copies.ts';

const root = { id: 'source', type: 'frame', x: 12, y: 24, w: 400, h: 300, text: 'Zone de travail' };
const nested = { id: 'nested', type: 'frame', x: 30, y: 70, w: 200, h: 180, text: 'Sous-zone', frameParentId: root.id };
const left = { id: 'left', type: 'sticky', x: 50, y: 100, w: 50, h: 45, text: 'Début', frameParentId: nested.id, groupId: 'shared' };
const right = { ...left, id: 'right', x: 190, text: 'Fin', locked: true };
const outside = { ...left, id: 'outside', x: 1300, text: 'Reste ici', frameParentId: null };
const wire = { id: 'wire', type: 'connector', x: 70, y: 123, w: 100, h: 0, text: 'Lien interne',
  fromId: left.id, toId: right.id, lineAnchors: 'outline', frameParentId: nested.id };
const crossing = { ...wire, id: 'crossing', text: 'Lien détaché', toId: outside.id };
const film = { id: 'film', type: 'video', x: 200, y: 220, w: 80, h: 50, text: 'Vidéo',
  frameParentId: root.id, attachmentId: '43bbf393-3e7c-4c01-962f-c248baf075e2' };

test('copies each explicit branch with independent identities and existing native links', () => {
  const board = [left, wire, crossing, film, right, outside, nested, root];
  const before = structuredClone(board);
  const { objects, frameIds } = buildBreakoutFrameCopies(board, root.id, 2);
  assert.deepEqual(board, before);
  assert.equal(objects.length, 14);
  assert.equal(new Set(objects.map(object => object.id)).size, objects.length);
  assert.ok(objects.every(object => !board.some(original => original.id === object.id)));
  assert.ok(!objects.some(object => object.text === outside.text));

  for (const [index, frameId] of frameIds.entries()) {
    const copy = objects.find(object => object.id === frameId);
    assert.equal(copy.text, `${root.text} · Groupe ${index + 1}`);
    assert.equal(copy.type, 'frame');
    assert.ok(copy.x > outside.x + outside.w);
    const subframe = objects.find(object => object.frameParentId === frameId && object.type === 'frame');
    const members = objects.filter(object => object.frameParentId === subframe.id);
    const find = name => members.find(object => object.text === name);
    const [start, stop, link, detached] = [find(left.text), find(right.text), find(wire.text), find(crossing.text)];
    assert.equal(start.x - copy.x, left.x - root.x);
    assert.equal(stop.y - subframe.y, right.y - nested.y);
    assert.equal(start.groupId, stop.groupId);
    assert.notEqual(start.groupId, left.groupId);
    assert.equal(stop.locked, false);
    assert.equal(link.fromId, start.id);
    assert.equal(link.toId, stop.id);
    assert.equal(detached.fromId, start.id);
    assert.equal(detached.toId, undefined);
    assert.equal(detached.points.length, 2);
    assert.equal(objects.find(object => object.type === 'video' && object.frameParentId === frameId).attachmentId, film.attachmentId);
    assert.ok(objects.indexOf(copy) < objects.indexOf(subframe) && objects.indexOf(subframe) < objects.indexOf(start));
  }
  const starts = objects.filter(object => object.text === left.text);
  assert.notEqual(starts[0].groupId, starts[1].groupId);
  const groups = frameIds.map(id => objects.find(object => object.id === id));
  assert.ok(groups[1].x > groups[0].x + root.w);
});

test('workshop copies remap rich shape labels to each group without copying the outside scene', () => {
  const shape = { id: '35736a88-548f-43bf-8eb9-2fd823d0ac72', type: 'ellipse', x: 65, y: 112, w: 105, h: 64,
    text: 'Repère', frameParentId: nested.id };
  const format = { version: 1, label: { basis: shape.text,
    runs: [{ start: 0, end: 6, underline: true, link: 'https://example.test/repere' }] } };
  const textFormats = [{ objectId: shape.id, format }];
  const { objects, frameIds, textFormats: copied } = buildBreakoutFrameCopies([root, nested, shape, outside], root.id, 2,
    { textFormats, shapeLabels: true });

  assert.equal(objects.length, 6);
  assert.equal(copied.length, 2);
  assert.ok(copied.every(entry => entry.objectId !== shape.id && entry.format.label.basis === shape.text));
  for (const [index, frameId] of frameIds.entries()) {
    const subframe = objects.find(object => object.frameParentId === frameId);
    const label = objects.find(object => object.frameParentId === subframe.id);
    assert.deepEqual(copied[index], { objectId: label.id, format });
  }
});

test('placement is deterministic and switches to available space at the world boundary', () => {
  const nearEdge = { ...root, x: 99_999_600, text: `\u202e${'Équipe 🙂 '.repeat(40)}` };
  const scene = [nearEdge];
  const summary = result => result.objects.map(({ x, y, w, h, text }) => ({ x, y, w, h, text }));
  const copy = buildBreakoutFrameCopies(scene, nearEdge.id, 3);
  assert.deepEqual(summary(copy), summary(buildBreakoutFrameCopies(scene, nearEdge.id, 3)));
  assert.equal(copy.frameIds.length, 3);
  for (const [index, object] of copy.objects.entries()) {
    assert.ok(object.y > nearEdge.y + nearEdge.h);
    assert.ok(object.x > -1e8 && object.x + object.w < 1e8);
    assert.ok(object.text.length <= 80 && !object.text.includes('\u202e') && object.text.isWellFormed());
    assert.ok(object.text.endsWith(` · Groupe ${index + 1}`));
  }
});

test('rejects missing and nested sources and bounds the complete atomic object count', () => {
  assert.throws(() => buildBreakoutFrameCopies([root, nested], 'missing', 2), /zone principale/u);
  assert.throws(() => buildBreakoutFrameCopies([root, nested], nested.id, 2), /zone principale/u);
  for (const count of [0, 1, 2.5, 101, Infinity]) {
    assert.throws(() => buildBreakoutFrameCopies([root], root.id, count), /entre 2 et 100/u);
  }
  const child = { ...left, frameParentId: root.id };
  assert.equal(buildBreakoutFrameCopies([root, child], root.id, 100).objects.length, 200);
  assert.throws(() => buildBreakoutFrameCopies([root, nested, left], root.id, 67), /200 objets.*66 groupes/u);
  const crowd = length => Array.from({ length }, (_, index) => ({ ...child, id: `note-${index}` }));
  // 101 objets n’admettent qu’un groupe, 201 aucun : le conseil est le même.
  for (const size of [100, 200]) assert.throws(() => buildBreakoutFrameCopies([root, ...crowd(size)], root.id, 2), /Allégez le contenu/u);
});

test('refuses when the board leaves no clear grid or a crossing connection is too long', () => {
  const corners = [[-1e8, -1e8], [1e8, 1e8]].map(([x, y], index) => ({ ...outside, id: `corner-${index}`, x, y }));
  assert.throws(() => buildBreakoutFrameCopies([root, ...corners], root.id, 2), /limites du tableau/u);
  const far = { ...outside, x: 2_000_000 };
  assert.throws(() => buildBreakoutFrameCopies([root, nested, left, crossing, far], root.id, 2), /connexions longues/u);
});
