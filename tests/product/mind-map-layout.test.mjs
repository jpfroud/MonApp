import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrangeMindMap, createMindMapBranch, mindMapBranchIds, mindMapDirection, mindMapNeighbour, nextMindMapSide, placeMindMapBranch,
  pullBackMindMap, resizeMindMapNode, sizedByText } from '../../src/mind-map-tools/branch-layout.ts';
import { createMindMapRoot } from '../../src/mind-map.ts';

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function assertClear(nodes) {
  for (const [index, node] of nodes.entries()) for (const other of nodes.slice(index + 1)) {
    assert.ok(!overlap(node, other), `${node.id} recouvre ${other.id}`);
  }
}
const moved = (nodes, moves) => nodes.map(node => ({ ...node, ...moves.get(node.id) }));

/** Une carte en cours de construction, comme la page l’enregistre. */
function builder() {
  let nodes = [createMindMapRoot('root', { x: 0, y: 0 })];
  let count = 0;
  return {
    get nodes() { return nodes; },
    set nodes(next) { nodes = next; },
    at: id => nodes.find(node => node.id === id),
    add(from, relation, side) {
      const id = `n${++count}`;
      const placed = placeMindMapBranch(id, nodes, from, relation, { side });
      nodes = [...moved(nodes, placed.moves), placed.node];
      return id;
    },
  };
}

test('forty nodes added in a fixed pseudo-random order never cover one another, whatever the side', () => {
  for (const sides of [[undefined], ['right', 'left', 'bottom', 'top']]) {
    for (let seed = 1; seed <= 12; seed++) {
      const map = builder();
      let value = seed;
      const next = limit => (value = value * 48271 % 2147483647) % limit;
      for (let step = 0; step < 40; step++) {
        const from = map.nodes[next(map.nodes.length)];
        const relation = from.mindMapParentId !== null && next(2) ? 'sibling' : 'child';
        map.add(from.id, relation, relation === 'child' ? sides[next(sides.length)] : undefined);
      }
      assert.equal(map.nodes.length, 41);
      assertClear(map.nodes);
    }
  }
});

test('a child joins the side of the last one, and a sibling lands right after the chosen node', () => {
  const map = builder();
  const first = map.add('root', 'child');
  const last = map.add('root', 'child');
  assert.ok(map.at(first).x > map.at('root').x + map.at('root').w);
  assert.equal(map.at(first).x, map.at(last).x);
  const between = map.add(first, 'sibling');
  assert.equal(map.at(between).y, map.at(first).y + 80);
  assert.equal(map.at(last).y, map.at(between).y + 80);

  const left = map.add('root', 'child', 'left');
  assert.ok(map.at(left).x + map.at(left).w < map.at('root').x);
  assert.equal(nextMindMapSide(map.nodes, 'root'), 'left');
  const further = map.add(left, 'child');
  assert.ok(map.at(further).x + map.at(further).w < map.at(left).x);
  const below = map.add('root', 'child', 'bottom');
  assert.ok(map.at(below).y > map.at('root').y + map.at('root').h);
});

test('following branches move apart as a whole, and the parents of the new node stay in place', () => {
  const map = builder();
  const first = map.add('root', 'child');
  const second = map.add('root', 'child');
  const leaf = map.add(second, 'child');
  const before = new Map(map.nodes.map(node => [node.id, node]));
  map.add(first, 'child');
  map.add(first, 'child');
  const by = map.at(second).y - before.get(second).y;
  assert.ok(by > 0);
  assert.equal(map.at(leaf).y - before.get(leaf).y, by);
  assert.deepEqual(map.at('root'), before.get('root'));
  assert.deepEqual(map.at(first), before.get(first));
  assertClear(map.nodes);
});

test('locked neighbours, and a caller that may move nothing, get the first free place instead', () => {
  const map = builder();
  const first = map.add('root', 'child');
  map.add('root', 'child');
  map.nodes = map.nodes.map(node => node.id === 'root' || node.id === first ? node : { ...node, locked: true });
  const placed = placeMindMapBranch('new', map.nodes, first, 'sibling');
  assert.equal(placed.moves.size, 0);
  assertClear([...map.nodes, placed.node]);
  assertClear([...map.nodes, createMindMapBranch('visitor', map.nodes, first, 'sibling')]);
});

test('a growing node keeps its edge towards the parent, its gap to its children and clears its neighbours', () => {
  const map = builder();
  const first = map.add('root', 'child');
  const second = map.add('root', 'child');
  const leaf = map.add(first, 'child');
  const { box, moves } = resizeMindMapNode(map.nodes, first, { w: 320, h: 150 });
  assert.equal(box.x, map.at(first).x);
  assert.equal(box.y, map.at(first).y);
  const grown = moved(map.nodes, moves).map(node => node.id === first ? { ...node, ...box } : node);
  assertClear(grown);
  const at = id => grown.find(node => node.id === id);
  assert.equal(at(leaf).x - (box.x + box.w), 68);
  assert.equal(at(second).y, box.y + box.h + 24);
});

test('both arrangements keep the main node in place, are recognised, and leave locked data to the caller', () => {
  const map = builder();
  const first = map.add('root', 'child');
  for (let index = 0; index < 4; index++) map.add(first, 'child');
  map.add('root', 'child');
  const left = map.add('root', 'child', 'left');
  map.add(left, 'child');
  for (const direction of ['vertical', 'horizontal', 'vertical']) {
    const moves = arrangeMindMap(map.nodes, 'root', direction);
    assert.equal(moves.has('root'), false);
    map.nodes = moved(map.nodes, moves);
    assertClear(map.nodes);
    assert.equal(mindMapDirection(map.nodes, 'root'), direction);
    assert.equal(arrangeMindMap(map.nodes, 'root', direction).size, 0);
    // Une branche ajoutée ensuite garde la disposition.
    map.add(first, 'child');
    assertClear(map.nodes);
    assert.equal(mindMapDirection(map.nodes, 'root'), direction);
  }
  assert.equal(mindMapDirection([map.at('root')], 'root'), undefined);
});

test('arrows follow the branches, and a branch gathers every descendant once', () => {
  const map = builder();
  const first = map.add('root', 'child');
  const second = map.add('root', 'child');
  const leaf = map.add(first, 'child');
  const go = (id, side) => mindMapNeighbour(map.nodes, id, side)?.id;
  assert.equal(go('root', 'right'), first);
  assert.equal(go(first, 'right'), leaf);
  assert.equal(go(leaf, 'left'), first);
  assert.equal(go(first, 'bottom'), second);
  assert.equal(go(second, 'top'), first);
  assert.equal(go(first, 'left'), 'root');
  assert.equal(go('root', 'left'), undefined);
  assert.deepEqual([...mindMapBranchIds(map.nodes, [first, leaf, 'elsewhere'])], ['elsewhere', first, leaf]);
  assert.equal(mindMapBranchIds(map.nodes, ['root']).size, 4);
});

test('children keep their side when two sides line up by chance', () => {
  let nodes = [{ id: 'centre', type: 'rect', mindMapParentId: null, x: -88, y: -28, w: 176, h: 56 }];
  const add = (id, selected, relation, side) => {
    const placed = placeMindMapBranch(id, nodes, selected, relation, { side });
    nodes = [...nodes.map(node => ({ ...node, ...placed.moves.get(node.id) })), placed.node];
  };
  const sides = ['top', 'right', 'bottom', 'left'];
  for (const side of sides) for (const rank of [1, 2, 3]) {
    if (rank === 1) add(`${side}1`, 'centre', 'child', side);
    else add(`${side}${rank}`, `${side}${rank - 1}`, 'sibling');
    add(`${side}${rank}.1`, `${side}${rank}`, 'child', side);
    add(`${side}${rank}.2`, `${side}${rank}.1`, 'sibling');
  }
  const by = id => nodes.find(node => node.id === id);
  for (const rank of [1, 2, 3]) {
    assert.equal(by(`right${rank}`).x, 156);
    assert.equal(by(`left${rank}`).x, -332);
    assert.equal(by(`top${rank}`).y, -152);
    assert.equal(by(`bottom${rank}`).y, 96);
  }
  for (const [index, a] of nodes.entries()) for (const b of nodes.slice(index + 1)) {
    assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, `${a.id} × ${b.id}`);
  }
});

test('a node back to its size calls back the branches it pushed, not those moved since', () => {
  const map = builder();
  const [first, second, third] = [map.add('root', 'child', 'right'), map.add('root', 'child', 'right'), map.add('root', 'child', 'right')];
  const leaf = map.add(second, 'child', 'right');
  const before = map.nodes, { w, h } = map.at(first);
  const grown = resizeMindMapNode(before, first, { w: 300, h: 260 });
  assert.ok(grown.moves.size, 'le texte long écarte ses voisins');
  const pushed = new Map([...grown.moves].map(([id, to]) => { const { x, y } = map.at(id); return [id, { from: { x, y }, to }]; }));
  const large = moved(before, grown.moves).map(node => node.id === first ? { ...node, ...grown.box } : node);
  assertClear(large);
  const back = nodes => {
    const next = resizeMindMapNode(nodes, first, { w, h });
    const moves = pullBackMindMap(nodes, first, next.box, next.moves, pushed);
    return moved(nodes, moves).map(node => node.id === first ? { ...node, ...next.box } : node);
  };
  assert.deepEqual(back(large).map(({ id, x, y }) => [id, x, y]), before.map(({ id, x, y }) => [id, x, y]));
  const taken = [...pushed.keys()].find(id => id === third) ?? [...pushed.keys()].find(id => id !== leaf);
  const elsewhere = large.map(node => node.id === taken ? { ...node, x: node.x + 900, y: node.y + 900 } : node);
  const after = back(elsewhere);
  assertClear(after);
  assert.equal(after.find(({ id }) => id === taken).x, elsewhere.find(({ id }) => id === taken).x);
  assert.equal(sizedByText({ w: 176.4, h: 56 }, { w: 176, h: 56 }), true);
  assert.equal(sizedByText({ w: 240, h: 56 }, { w: 176, h: 56 }), false);
});

test('a node that outgrows the next one keeps its place in the row', () => {
  const map = builder();
  const [first, second, third] = [map.add('root', 'child'), map.add('root', 'child'), map.add('root', 'child')];
  const { box, moves } = resizeMindMapNode(map.nodes, second, { w: 320, h: 500 });
  const grown = moved(map.nodes, moves).map(node => node.id === second ? { ...node, ...box } : node);
  const at = id => grown.find(node => node.id === id);
  assert.deepEqual(at(first).y, map.at(first).y);
  assert.equal(at(third).y, box.y + box.h + 24);
});
