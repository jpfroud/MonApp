import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wireframeKinds, wireframeObjects } from '../../src/wireframe-components.ts';
import { validateFrameHierarchyArchive } from '../../server/frame-hierarchy.mjs';
import { canBePrototypeHotspot, validatePrototypeArchive } from '../../server/prototype-targets.mjs';
import { boardObjectInput } from '../../server/validation.mjs';

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const center = { x: -47.5, y: 113.25 };

function fixtureIds() {
  let count = 0;
  return () => `wireframe-${++count}`;
}

test('every wireframe creates centered native, bounded and deterministic objects', () => {
  const expectedCounts = { desktop: 1, tablet: 1, phone: 1, button: 1, field: 1, checkbox: 2, interactiveCheckbox: 1, radio: 2, tabs: 3, navigation: 3 };
  assert.deepEqual(Object.keys(wireframeKinds), Object.keys(expectedCounts));
  const parent = boardObjectInput({ id: 'parent', type: 'frame', x: -1000, y: -1000, w: 2000, h: 2000 });

  for (const [kind, count] of Object.entries(expectedCounts)) {
    const settings = { parentFrameId: parent.id, id: fixtureIds() };
    const { objects, bounds } = wireframeObjects(kind, center, settings);
    assert.equal(objects.length, count, kind);
    assert.deepEqual(wireframeObjects(kind, center, { ...settings, id: fixtureIds() }), { objects, bounds }, kind);
    assert.deepEqual([bounds.x + bounds.w / 2, bounds.y + bounds.h / 2], [center.x, center.y], kind);
    assert.deepEqual([
      Math.min(...objects.map(object => object.x)), Math.min(...objects.map(object => object.y)),
      Math.max(...objects.map(object => object.x + object.w)), Math.max(...objects.map(object => object.y + object.h)),
    ], [bounds.x, bounds.y, bounds.x + bounds.w, bounds.y + bounds.h], kind);

    const native = JSON.parse(JSON.stringify(objects)).map(boardObjectInput);
    assert.deepEqual(native, objects, kind);
    assert.ok(native.every(object => object.frameParentId === parent.id && !object.linkUrl && !object.fromId && !object.toId), kind);
    assert.doesNotThrow(() => validateFrameHierarchyArchive([parent, ...native]));
    const ids = new Set(native.map(object => object.id));
    assert.equal(ids.size, count);
    if (count === 1) assert.equal(native[0].groupId, undefined, kind);
    else {
      assert.ok(native[0].groupId);
      assert.ok(!ids.has(native[0].groupId));
      assert.ok(native.every(object => object.groupId === native[0].groupId), kind);
    }
  }
});

test('screen frames are empty, controls retain editable labels and the button is a native hotspot', () => {
  const dimensions = { desktop: [1280, 720], tablet: [768, 1024], phone: [390, 844] };
  for (const [kind, expected] of Object.entries(dimensions)) {
    const { objects: [screen] } = wireframeObjects(kind, center);
    assert.equal(screen.type, 'frame');
    assert.deepEqual([screen.w, screen.h], expected);
    assert.ok(screen.text);
    assert.equal(screen.groupId, undefined);
  }
  const { objects: [button] } = wireframeObjects('button', center);
  const { objects: [phone] } = wireframeObjects('phone', center);
  assert.equal(button.type, 'rect');
  assert.equal(button.text, 'Continuer');
  assert.ok(canBePrototypeHotspot(button));
  assert.equal(boardObjectInput({ ...button, text: 'Retour' }).text, 'Retour');
  assert.doesNotThrow(() => validatePrototypeArchive([phone, boardObjectInput({ ...button, prototypeTargetId: phone.id })]));

  const { objects: decorativeCheckbox } = wireframeObjects('checkbox', center);
  assert.equal(decorativeCheckbox[0].type, 'rect');
  assert.ok(decorativeCheckbox.every(object => !Object.hasOwn(object, 'prototypeControl')));
  const { objects: [interactiveCheckbox] } = wireframeObjects('interactiveCheckbox', center);
  assert.equal(interactiveCheckbox.type, 'rect');
  assert.equal(interactiveCheckbox.prototypeControl, 'checkbox');
  assert.equal(boardObjectInput({ ...interactiveCheckbox, text: 'Confirmer' }).text, 'Confirmer');
  assert.equal(wireframeObjects('radio', center).objects[0].type, 'ellipse');
  assert.ok(wireframeObjects('tabs', center).objects.every(object => object.type === 'rect' && object.text));
  assert.ok(wireframeObjects('navigation', center).objects.every(object => object.type === 'rect' && object.text));
});

test('separate insertions do not share groups and placement stays inside the native coordinate bounds', () => {
  const first = wireframeObjects('tabs', center).objects;
  const second = wireframeObjects('tabs', center).objects;
  const identities = [...new Set([...first.map(object => object.groupId), ...second.map(object => object.groupId)]),
    ...first.map(object => object.id), ...second.map(object => object.id)];
  assert.equal(new Set(identities).size, 8);
  assert.ok(identities.every(id => uuidV4.test(id)));

  const { objects, bounds } = wireframeObjects('phone', { x: -1e8, y: 1e8 });
  assert.equal(bounds.x, -1e8);
  assert.equal(bounds.y + bounds.h, 1e8);
  assert.deepEqual(objects.map(boardObjectInput), objects);
  assert.throws(() => wireframeObjects('phone', { x: Number.NaN, y: 0 }), /Position/u);
  assert.throws(() => wireframeObjects('tabs', center, { id: () => 'duplicate' }), /Identifiant/u);
});
