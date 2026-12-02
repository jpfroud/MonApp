import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connectorStepAnchor, connectorStepPlan, connectorStepReason } from '../../server/connector-step-layout.mjs';
import { connectorStepInput } from '../../server/connector-step-receipts.mjs';

const left = { id: 'left', type: 'rect', x: 0, y: 0, w: 80, h: 60 };
const right = { id: 'right', type: 'ellipse', x: 160, y: 10, w: 110, h: 40 };
const top = { id: 'top', type: 'rect', shape: 'rounded-rectangle', x: 30, y: -160, w: 20, h: 100 };
const edge = (from, to, fields = {}) => ({ id: 'connector', type: 'connector', fromId: from.id, toId: to.id,
  x: 20, y: 0, w: 190, h: 30, ...fields });

test('step fits the minimum horizontal and vertical gap and preserves the connector payload on reverse', () => {
  for (const [from, to, position] of [[left, right, [88, 8]], [right, left, [88, 8]], [left, top, [8, -52]], [top, left, [8, -52]]]) {
    const connector = edge(from, to, { lineStartArrow: 'arrow', lineEndArrow: 'arrow', stroke: '#234567',
      strokeWidth: 3, linePattern: 'dashed', points: [{ x: 10, y: 0 }, { x: 140, y: 0 }] });
    const { step, upstream, redirect, restore } = connectorStepPlan(connector, from, to, 'stage', 'upstream');
    assert.deepEqual([step.x, step.y, step.w, step.h], [...position, 64, 44]);
    assert.deepEqual([upstream.fromId, upstream.toId, upstream.lineStartArrow, upstream.lineEndArrow], [from.id, step.id, 'arrow', 'none']);
    assert.equal(upstream.stroke, connector.stroke);
    assert.equal(upstream.linePattern, connector.linePattern);
    assert.equal(redirect.fromId, step.id);
    assert.equal(redirect.lineStartArrow, 'none');
    assert.deepEqual({ ...connector, ...redirect, ...restore }, connector);
  }
  const connector = edge(left, right);
  const { redirect, restore } = connectorStepPlan(connector, left, right, 'stage', 'upstream');
  for (const key of ['points', 'lineStartArrow', 'lineEndArrow']) {
    assert.equal(Object.hasOwn(redirect, key), false);
    assert.equal(Object.hasOwn(restore, key), false);
  }
});

test('labels, missing endpoints, curves, elbows, rotations and close geometry refuse the plan', () => {
  for (const [connector, from, to] of [
    [edge(left, right, { text: ' ' }), left, right],
    [edge(left, right, { lineRoute: 'elbow' }), left, right],
    [edge(left, right, { lineRoute: 'curve' }), left, right],
    [edge(left, right), left, undefined],
    [edge(left, left), left, left],
    [edge(left, right), left, { ...right, x: 159.99 }],
    [edge(left, right), left, { ...right, y: 11 }],
    [edge(left, right), left, { ...right, rotation: Math.PI }],
    [edge(left, right), { ...left, locked: true }, right],
  ]) {
    assert.ok(connectorStepReason(connector, from, to));
    assert.throws(() => connectorStepPlan(connector, from, to, 'step', 'upstream'));
  }
  assert.notEqual(connectorStepAnchor(edge(left, right), left, right),
    connectorStepAnchor(edge(left, right), { ...left, x: 1 }, right));
  assert.equal(connectorStepAnchor(edge(left, right), left, right),
    connectorStepAnchor(edge(left, right), { ...left, text: 'Titre différent' }, right));
});

test('only a bounded insertion anchor or one previous receipt crosses the command seam', () => {
  const request = { requestId: 'request', draftScope: 'scope' };
  const insert = { ...request, action: 'insert', connectorId: 'connector', observedRevision: 3, anchor: '[]' };
  assert.deepEqual(connectorStepInput(insert), insert);
  const restore = { ...request, action: 'undo', previousRequestId: 'previous' };
  assert.deepEqual(connectorStepInput(restore), restore);
  for (const invalid of [{ ...insert, operation: [] }, { ...insert, anchor: 'x'.repeat(4097) },
    { ...insert, observedRevision: -1 }, { ...restore, previousRequestId: undefined }, { ...restore, action: 'apply' }]) {
    assert.throws(() => connectorStepInput(invalid));
  }
});
