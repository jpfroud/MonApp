import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachBranch, branchDrag, branchTarget } from '../../src/mind-map-tools/attach-branch.ts';
import { mindMapBranchIds, placeMindMapBranch } from '../../src/mind-map-tools/branch-layout.ts';
import { createMindMapRoot } from '../../src/mind-map.ts';

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const fixed = node => Boolean(node.locked || node.groupId);
const attach = (nodes, id, parentId) => {
  const result = attachBranch(nodes, id, parentId, fixed);
  return result.refusal ? result : { nodes: nodes.map(node => ({ ...node, ...result.moves.get(node.id), ...(node.id === id && { mindMapParentId: parentId }) })), moves: result.moves };
};
const clear = nodes => nodes.every((node, index) => nodes.slice(index + 1).every(other => !overlap(node, other)));

function map(...steps) {
  let nodes = [createMindMapRoot('root', { x: 0, y: 0 })];
  for (const [id, from, side] of steps) {
    const placed = placeMindMapBranch(id, nodes, from, 'child', { side });
    nodes = [...nodes.map(node => ({ ...node, ...placed.moves.get(node.id) })), placed.node];
  }
  return nodes;
}
const find = (nodes, id) => nodes.find(node => node.id === id);

test('an attached branch keeps its shape beside its new neighbours, without covering anything', () => {
  const nodes = map(['a', 'root', 'right'], ['b', 'root', 'right'], ['a1', 'a'], ['b1', 'b'], ['b2', 'b'], ['b11', 'b1']);
  const { nodes: after } = attach(nodes, 'b', 'a');
  assert.ok(clear(after));
  assert.equal(find(after, 'b').x, find(after, 'a1').x);
  assert.ok(find(after, 'b').y > find(after, 'a1').y);
  for (const id of ['b1', 'b2', 'b11']) {
    assert.equal(find(after, id).x - find(after, 'b').x, find(nodes, id).x - find(nodes, 'b').x);
    assert.equal(find(after, id).y - find(after, 'b').y, find(nodes, id).y - find(nodes, 'b').y);
  }
});

test('a branch that changes side turns its own nodes round', () => {
  const nodes = map(['a', 'root', 'right'], ['b', 'root', 'left'], ['b1', 'b']);
  assert.ok(find(nodes, 'b1').x < find(nodes, 'b').x);
  const { nodes: after } = attach(nodes, 'b', 'a');
  assert.ok(clear(after));
  assert.ok(find(after, 'b').x > find(after, 'a').x && find(after, 'b1').x > find(after, 'b').x);
});

test('any branch attaches anywhere outside itself without covering a node', () => {
  let value = 7;
  const next = limit => (value = value * 48271 % 2147483647) % limit;
  let nodes = map(...Array.from({ length: 24 }, (_, index) => [`n${index}`, index ? `n${next(index)}` : 'root', ['right', 'left', 'bottom', 'top'][next(4)]]));
  let done = 0;
  for (let step = 0; step < 150; step++) {
    const [id, parentId] = [`n${next(24)}`, nodes[next(nodes.length)].id];
    if (mindMapBranchIds(nodes, [id]).has(parentId) || find(nodes, id).mindMapParentId === parentId) continue;
    const result = attach(nodes, id, parentId);
    assert.ok(!result.refusal, result.refusal);
    nodes = result.nodes;
    assert.ok(clear(nodes), `${id} sous ${parentId}`);
    done++;
  }
  assert.ok(done > 60);
});

test('a whole other map joins, a locked neighbour stays put, and a loop or a locked member is refused', () => {
  const nodes = map(['a', 'root', 'right'], ['a1', 'a'], ['a2', 'a']);
  const other = [{ ...createMindMapRoot('other', { x: 0, y: 900 }) }];
  const leaf = placeMindMapBranch('leaf', other, 'other', 'child', { side: 'left' }).node;
  const joined = attach([...nodes, ...other, leaf], 'other', 'a');
  assert.ok(clear(joined.nodes));
  assert.equal(find(joined.nodes, 'other').mindMapParentId, 'a');
  const locked = [...nodes.map(node => node.id === 'root' ? node : { ...node, locked: true }), ...other];
  const beside = attach(locked, 'other', 'root');
  assert.deepEqual([...beside.moves.keys()], ['other']);
  assert.ok(clear(beside.nodes));
  assert.match(attach(nodes, 'a', 'a1').refusal, /elle-même/u);
  assert.match(attach(nodes.map(node => node.id === 'a1' ? { ...node, locked: true } : node), 'a', 'root').refusal, /changé/u);
  assert.match(attach([...nodes, ...other, { ...leaf, locked: true }], 'other', 'root').refusal, /ne peut pas/u);
});

test('the target is another free node under the pointer, never the branch itself or its present parent', () => {
  const nodes = map(['a', 'root', 'right'], ['b', 'root', 'right'], ['a1', 'a']);
  const inside = id => ({ x: find(nodes, id).x + 5, y: find(nodes, id).y + 5 });
  const drag = branchDrag(find(nodes, 'a'), [...mindMapBranchIds(nodes, ['a'])]);
  assert.equal(branchTarget(drag, nodes, inside('b')), 'b');
  for (const id of ['a', 'a1', 'root']) assert.equal(branchTarget(drag, nodes, inside(id)), undefined);
  assert.equal(branchTarget(drag, nodes.map(node => ({ ...node, locked: true })), inside('b')), undefined);
  assert.equal(branchDrag({ ...find(nodes, 'a'), locked: true }, ['a']), undefined);
  assert.equal(branchDrag({ ...find(nodes, 'a'), mindMapParentId: undefined }, ['a']), undefined);
});
