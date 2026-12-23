import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaContents, parentAreaRoots, frameMoveSelection, sameAreaMembers } from '../../src/frame-layout.ts';

function member(id, type = 'frame', parent) {
  return { id: String(id), type, x: 0, y: 0, w: 200, h: 150, ...(parent !== undefined && { frameParentId: String(parent) }) };
}
const frame = member(0);
const free = member(1, 'sticky');
const contents = [member(2, 'frame', 0), member(3, 'rect', 2)];

test('la sélection d’une zone retient seulement les racines, y compris si un enfant est aussi sélectionné', () => {
  const members = [frame, free, ...contents];
  for (const ids of [['0', '1'], ['3', '1', '0']]) {
    const branch = frameMoveSelection(members, ids);
    assert.ok(branch.ok);
    assert.deepEqual(parentAreaRoots(branch.objects), [frame, free]);
  }
  assert.equal(parentAreaRoots([frame, ...contents]), undefined);
  const held = [free, contents[1], member(4, 'text')];
  assert.deepEqual(parentAreaRoots(held), held, 'un objet garde sa place de racine quand sa zone n’est pas choisie');
});

test('la zone réserve une place et un niveau pour sa zone', () => {
  const children = Array.from({ length: 198 }, (_, i) => member(2 + i, 'sticky', 0));
  assert.deepEqual(parentAreaRoots([frame, free, ...children.slice(1)]), [frame, free]);
  assert.equal(parentAreaRoots([frame, free, ...children]), undefined);
  const chain = Array.from({ length: 13 }, (_, i) => member(10 + i, 'frame', i ? i + 9 : undefined));
  assert.deepEqual(parentAreaRoots([free, ...chain.slice(0, 12)]), [free, chain[0]]);
  assert.equal(parentAreaRoots([free, ...chain]), undefined);
});

test('ne pas proposer de détacher une racine d’un groupe ou de modifier une branche protégée', () => {
  for (const field of [{ locked: true }, { rotationActive: true }, { gridArea: {} }]) {
    assert.equal(parentAreaRoots([frame, free, { ...contents[0], ...field }]), undefined);
  }
  for (const field of [{ opacity: 0 }, { groupId: 'g' }, { mindMapParentId: null }, { fromId: 'a' }, { type: 'connector' }, { h: 0 }]) {
    assert.equal(parentAreaRoots([frame, { ...free, ...field }]), undefined);
  }
  assert.equal(parentAreaRoots([frame, free, free]), undefined);
});

test('un service qui l’annonce réunit un groupe entier et tout objet posé, sans les liaisons qui les suivent', () => {
  const group = ['card', 'table'].map((type, index) => ({ ...member(20 + index, type), groupId: 'g' }));
  const others = ['pen', 'code', 'document', 'chart', 'video'].map((type, index) => member(30 + index, type));
  assert.equal(parentAreaRoots(group), undefined);
  for (const other of others) assert.equal(parentAreaRoots([free, other]), undefined);
  assert.deepEqual(parentAreaRoots(group, true), group);
  assert.deepEqual(parentAreaRoots([free, ...group, ...others], true), [free, ...group, ...others]);
  for (const field of [{ locked: true }, { rotationActive: true }, { gridArea: {} }, { opacity: 0 }, { mindMapParentId: null }, { fromId: 'a' },
    { type: 'connector' }, { type: 'line' }, { h: 0 }]) {
    assert.equal(parentAreaRoots([frame, { ...group[0], ...field }], true), undefined);
  }
  const [tied, loose] = [{ ...member(40, 'connector'), fromId: '20', toId: '21' }, { ...member(41, 'connector'), fromId: '20' }];
  assert.deepEqual(areaContents([...group, tied, loose]), [...group, loose]);
});

test('l’aperçu porte sur la même branche même quand le service réordonne les descendants', () => {
  const members = [frame, free, ...contents];
  assert.ok(sameAreaMembers(members, members.toReversed()));
  assert.ok(sameAreaMembers(members, members.map(object => ({ ...object, frameParentId: object.frameParentId ?? null }))));
  for (const changed of [undefined, [...members, member(5, 'sticky', 0)], members.slice(0, -1), [frame, free, frame, free],
    [frame, free, contents[0], { ...contents[1], frameParentId: frame.id }],
    [frame, free, contents[0], { ...contents[1], x: 8 }]]) {
    assert.equal(sameAreaMembers(members, changed), false);
  }
});
