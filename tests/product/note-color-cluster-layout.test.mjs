import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colorClusterGroups, planNoteColorClusters } from '../../server/note-color-cluster-layout.mjs';

const sticky = (id, fields = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 110, h: 80, ...fields });
const requestId = 'color-recipe-01';
const titlesFor = notes => colorClusterGroups(notes).map(({ color }, index) => ({ color, title: `Groupe ${index + 1}` }));
const invalid = { status: 400, code: 'invalid_request' };

test('groups the effective note fill with canonical hex and opaque imported fill keys', () => {
  const rawFill = 'rgb(11 22 33 / 50%)';
  const notes = [sticky('first', { fill: '#AbC', color: '#fefefe' }), sticky('second', { color: '#AAbbCCFF' }),
    sticky('default'), sticky('yellow', { fill: '#FFF1A5' }), sticky('alpha-short', { fill: '#abcd' }),
    sticky('alpha-long', { fill: '#aabbccDD' }), sticky('imported-a', { color: rawFill }),
    sticky('imported-b', { fill: ` ${rawFill} ` })];
  const groups = colorClusterGroups(notes);
  assert.deepEqual(groups.slice(0, 3), [{ color: '#aabbcc', noteCount: 2 }, { color: '#aabbccdd', noteCount: 2 },
    { color: '#fff1a5', noteCount: 2 }]);
  assert.match(groups[3].color, /^imported-[a-f0-9]{64}$/u);
  assert.equal(groups[3].noteCount, 2);
  assert.equal(JSON.stringify(groups).includes(rawFill), false);
  assert.deepEqual(colorClusterGroups([...notes].reverse()), groups);
  assert.notEqual(colorClusterGroups([sticky('default'), sticky('other', { fill: 'rgb(1 2 3)' })])[1].color, groups[3].color);
});

test('plans disjoint frames and note positions deterministically without changing the sources', () => {
  const notes = [sticky('note-d', { x: -70.5, y: 20.25, h: 140, fill: '#fed' }),
    sticky('note-b', { x: 400, y: 10, w: 125, fill: '#fed', text: 'Cette note conserve son texte.' }),
    sticky('note-c', { x: 396, y: 290, w: 230, fill: '#bed' }),
    sticky('note-a', { x: 396, y: -120, fill: '#bed', tags: ['Idée'] }),
    sticky('note-e', { x: 980, y: -70, w: 35, h: 250, fill: '#bed' }), sticky('note-f', { x: 820, y: 60 })];
  const oldNotes = structuredClone(notes);
  const titles = titlesFor(notes);
  titles[0].title = '  Première couleur  ';
  const result = planNoteColorClusters(notes, { requestId, titles });
  assert.deepEqual(notes, oldNotes);
  assert.deepEqual(result, planNoteColorClusters([...notes].reverse(), { requestId, titles: [...titles].reverse() }));
  assert.equal(result.groups[0].frame.text, 'Première couleur');
  assert.deepEqual(result.notes.map(note => note.id).sort(), notes.map(note => note.id).sort());
  assert.ok(result.notes.some(note => note.x !== note.before.x || note.y !== note.before.y));

  const frames = result.groups.map(group => group.frame);
  for (const [index, frame] of frames.entries()) {
    assert.match(frame.id, /^color-cluster-[a-f0-9]{64}$/u);
    assert.equal(frame.type, 'frame');
    assert.equal(frame.frameParentId, undefined);
    for (const peer of frames.slice(index + 1)) {
      assert.ok(frame.x + frame.w < peer.x || peer.x + peer.w < frame.x || frame.y + frame.h < peer.y || peer.y + peer.h < frame.y);
    }
    const members = result.notes.filter(note => note.parentId === frame.id);
    assert.equal(members.length, result.groups[index].noteCount);
    for (const entry of members) {
      const note = notes.find(item => item.id === entry.id);
      assert.deepEqual(entry.before, { x: note.x, y: note.y, parentId: null });
      assert.equal(entry.color, result.groups[index].color);
      assert.ok(entry.x > frame.x && entry.y > frame.y && entry.x + note.w < frame.x + frame.w && entry.y + note.h < frame.y + frame.h);
    }
  }
  const extrema = objects => [Math.min(...objects.map(object => object.x)), Math.min(...objects.map(object => object.y)),
    Math.max(...objects.map(object => object.x + object.w)), Math.max(...objects.map(object => object.y + object.h))];
  const center = ([left, top, right, bottom]) => [(left + right) / 2, (top + bottom) / 2];
  assert.deepEqual(center(extrema(frames)), center(extrema(notes)));
  const retry = planNoteColorClusters(notes, { requestId: 'color-recipe-02', titles });
  assert.equal(retry.groups.some(({ frame }) => frames.some(other => other.id === frame.id)), false);
});

test('requires one valid user-supplied title for each known canonical color', () => {
  const notes = [sticky('red', { fill: '#f00' }), sticky('green', { fill: '#0f0' })];
  const [first, second] = titlesFor(notes);
  for (const titles of [[], [first], [first, first], [first, { ...second, color: '#f00' }],
    [first, { ...second, extra: true }], [first, { ...second, title: '   ' }], [first, { ...second, title: 'x'.repeat(121) }]]) {
    assert.throws(() => planNoteColorClusters(notes, { requestId, titles }), invalid);
  }
  const { groups } = planNoteColorClusters(notes, { requestId, titles: [first, second] });
  const collision = [notes[0], { ...notes[1], id: groups[0].frame.id }];
  assert.throws(() => planNoteColorClusters(collision, { requestId, titles: [first, second] }), invalid);
});

test('checks eligibility, the number of colors and the combined 200-operation limit', () => {
  const blue = sticky('blue', { fill: '#00f' });
  const other = sticky('other');
  for (const note of [{ ...other, type: 'rect' }, { ...other, frameParentId: 'other-frame' }, { ...other, groupId: 'other-group' },
    { ...other, id: blue.id }, { ...other, fill: 'url(https://example.invalid/image)' }]) {
    assert.throws(() => colorClusterGroups([blue, note]), invalid);
  }
  assert.throws(() => colorClusterGroups([blue, { ...other, locked: true }]), { status: 409, code: 'object_locked' });
  assert.throws(() => colorClusterGroups([blue, { ...other, fill: blue.fill }]), /2 à 8 couleurs/u);
  const selection = (count, colors) => Array.from({ length: count }, (_, index) =>
    sticky(`note-${index}`, { fill: `#00000${index % colors}`, x: index * 3, y: index }));
  assert.throws(() => colorClusterGroups(selection(9, 9)), /2 à 8 couleurs/u);
  const largest = selection(192, 8);
  const plan = planNoteColorClusters(largest, { requestId, titles: titlesFor(largest) });
  assert.equal(plan.groups.length, 8);
  assert.equal(plan.groups.length + plan.notes.length, 200);
  assert.throws(() => colorClusterGroups(selection(193, 8)), /200 opérations/u);
});

test('refuses a layout with a frame outside board limits or beyond valid dimensions', () => {
  const overflow = [sticky('wide', { fill: '#111', w: 1e6 }), sticky('normal')];
  const edge = [sticky('rightmost', { x: 1e8 - 10, fill: '#111' }), sticky('right', { x: 1e8 - 100 })];
  for (const notes of [overflow, edge]) {
    assert.throws(() => planNoteColorClusters(notes, { requestId, titles: titlesFor(notes) }), /dépasse les limites du tableau/u);
  }
});
