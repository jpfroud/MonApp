import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tagClusterSource } from '../../server/note-partition-clusters.mjs';
import { projectVersionEmbedFrame } from '../../server/version-embed-scene.mjs';
import { copyObjects, detachExternalLinks, readSelection, writeSelection } from '../../src/clipboard.ts';

const frame = (id, frameParentId) => ({ id, type: 'frame', text: id, x: 0, y: 0, w: 600, h: 400,
  ...(frameParentId && { frameParentId }) });
const clickable = (id, frameParentId, fields = {}) => ({
  id, type: 'rect', text: id, x: 40, y: 80, w: 120, h: 55, frameParentId, ...fields,
});

const root = frame('racine');
const from = frame('accueil', root.id);
const switchScreen = frame('options', root.id);
const checked = frame('oui', root.id);
const unchecked = frame('non', root.id);
const checkbox = clickable('case-admissible', switchScreen.id, { prototypeControl: 'checkbox' });
const prototypeBranch = { checkboxId: checkbox.id, checkedTargetId: checked.id, uncheckedTargetId: unchecked.id };
const source = clickable('continuer', from.id, { prototypeBranch });
const scene = [source, checkbox, unchecked, from, checked, switchScreen, root];

function transfer(objects) {
  const content = new Map();
  if (objects) content.set('text/plain', 'Canevif/1\n' + JSON.stringify(objects));
  return { setData: (key, value) => content.set(key, value), getData: key => content.get(key) ?? '' };
}

function decode(data) {
  return readSelection(data, data.getData('text/plain'));
}

test('a complete clipboard selection remaps the cross-screen checkbox and both destinations before its hotspot', () => {
  const contents = transfer();
  writeSelection(contents, scene);
  const selected = decode(contents);
  assert.deepEqual(selected, scene);
  const copies = copyObjects(selected);
  const byName = name => copies.find(object => object.text === name);
  const copy = byName(source.text);
  const dependencies = [byName(checkbox.text), byName(checked.text), byName(unchecked.text)];
  assert.deepEqual(copy.prototypeBranch, { checkboxId: dependencies[0].id,
    checkedTargetId: dependencies[1].id, uncheckedTargetId: dependencies[2].id });
  assert.ok(copies.every(item => !scene.some(original => original.id === item.id)));
  assert.ok(dependencies.every(object => copies.indexOf(object) < copies.indexOf(copy)));
  assert.equal(dependencies[0].frameParentId, byName(switchScreen.text).id);
  assert.equal(copy.frameParentId, byName(from.text).id);
  assert.equal(source.prototypeBranch, prototypeBranch);
  assert.equal(copy.prototypeTargetId == null, true);
});

test('clipboard paths remove the entire condition if any reference is missing, without reviving a direct link', () => {
  const all = new Map(scene.map(object => [object.id, object]));
  for (const hidden of [checkbox, checked, unchecked]) {
    const subset = scene.filter(object => object !== hidden);
    const byId = id => all.get(id);
    const written = transfer();
    writeSelection(written, subset);
    const paths = [detachExternalLinks(subset, byId), decode(written), decode(transfer(subset)), copyObjects(subset)];
    for (const projected of paths) {
      const hotspot = projected.find(object => object.text === source.text);
      assert.equal(Object.hasOwn(hotspot, 'prototypeBranch'), false);
      assert.equal(hotspot.prototypeTargetId == null, true);
    }
    assert.ok(!written.getData('text/plain').includes(hidden.id));
  }
  assert.deepEqual(source.prototypeBranch, prototypeBranch);
});

test('raw clipboard input rejects contradictory conditions even if their references would be removed', () => {
  const contradictory = { ...source, prototypeTargetId: checked.id };
  assert.throws(() => decode(transfer([contradictory, from])));
  assert.throws(() => writeSelection(transfer(), [contradictory, from]));
  assert.throws(() => copyObjects([contradictory, from]));
});

test('a published frame keeps a complete condition and hides all references when the published scene is partial', () => {
  const full = projectVersionEmbedFrame(scene, root.id);
  assert.deepEqual(full.find(object => object.id === source.id).prototypeBranch, prototypeBranch);
  for (const hidden of [checkbox, checked, unchecked]) {
    const partial = scene.map(object => object === hidden ? { ...object, frameParentId: undefined } : object);
    const projection = projectVersionEmbedFrame(partial, root.id);
    const hotspot = projection.find(object => object.id === source.id);
    assert.equal(Object.hasOwn(hotspot, 'prototypeBranch'), false);
    assert.equal(hotspot.prototypeTargetId == null, true);
    assert.ok(!projection.some(object => object.id === hidden.id));
    assert.ok(!JSON.stringify(hotspot).includes(hidden.id));
  }
  const contradictory = scene.map(object => object === source ? { ...object, prototypeTargetId: 'private-frame' } : object);
  const inert = projectVersionEmbedFrame(contradictory, root.id).find(object => object.id === source.id);
  assert.equal(Object.hasOwn(inert, 'prototypeBranch'), false);
  assert.equal(inert.prototypeTargetId == null, true);
  assert.ok(!JSON.stringify(inert).includes('private-frame'));
});

test('a note partition copy omits prototype links and conditional references from its portable content', () => {
  const original = { ...source, type: 'sticky', text: 'Noter', tags: ['Groupe A', 'Groupe B'] };
  const [entry] = tagClusterSource('tableau', [{ anchor: { id: original.id }, object: original }]).evidence;
  assert.equal(entry.content.text, original.text);
  assert.equal(Object.hasOwn(entry.content, 'prototypeBranch'), false);
  assert.deepEqual(original.prototypeBranch, prototypeBranch);
});

test('a compound condition keeps both independent cases in a complete copy and detaches when the second case is missing', () => {
  const second = clickable('deuxieme-case', from.id, { prototypeControl: 'checkbox' });
  const button = { ...source, prototypeBranch: { ...prototypeBranch, andCheckboxId: second.id } };
  const originals = [button, second, ...scene.filter(object => object !== source)];
  const written = transfer();
  writeSelection(written, originals);
  assert.deepEqual(decode(written), originals);
  const copies = copyObjects(decode(written));
  const byName = name => copies.find(object => object.text === name);
  const copy = byName(button.text);
  assert.deepEqual(copy.prototypeBranch, {
    checkboxId: byName(checkbox.text).id,
    checkedTargetId: byName(checked.text).id,
    uncheckedTargetId: byName(unchecked.text).id,
    andCheckboxId: byName(second.text).id,
  });
  assert.ok([checkbox, checked, unchecked, second].every(object => copies.indexOf(byName(object.text)) < copies.indexOf(copy)));
  assert.ok(copies.every(item => !originals.some(original => original.id === item.id)));

  const partial = originals.filter(object => object !== second);
  assert.equal(copyObjects(partial).find(object => object.text === button.text).prototypeBranch, undefined);
  assert.equal(decode(transfer(partial)).find(object => object.id === button.id).prototypeBranch, undefined);

  const completeFrame = projectVersionEmbedFrame(originals, root.id);
  assert.deepEqual(completeFrame.find(object => object.id === button.id).prototypeBranch, button.prototypeBranch);
  const restrictedFrame = projectVersionEmbedFrame(originals.map(object => object === second
    ? { ...object, frameParentId: undefined } : object), root.id);
  const restrictedButton = restrictedFrame.find(object => object.id === button.id);
  assert.equal(Object.hasOwn(restrictedButton, 'prototypeBranch'), false);
  assert.ok(!JSON.stringify(restrictedButton).includes(second.id));
});
