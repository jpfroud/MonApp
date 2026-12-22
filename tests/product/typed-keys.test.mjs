import assert from 'node:assert/strict';
import test from 'node:test';
import { holdsGesture, isTypedKey, startsComposition } from '../../src/typing/typed-keys.ts';

const press = (key, { code = '', altGraph = false, ...modifiers } = {}) => ({
  key, code, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false,
  getModifierState: name => name === 'AltGraph' && altGraph, ...modifiers,
});

test('un caractère écrit, une commande ne s’écrit pas', () => {
  for (const key of ['n', 'N', 'é', 'Ê', '1', '?', '=', '😀', 'क्ष']) assert.equal(isTypedKey(press(key), false), true, key);
  // « + » et « - » règlent le zoom, même avec un objet sélectionné.
  for (const key of [' ', '+', '-', 'Enter', 'Escape', 'ArrowLeft', 'F5', 'Delete', 'Tab', 'Dead', 'Process', 'Unidentified', 'Shift', '']) {
    assert.equal(isTypedKey(press(key), false), false, key);
  }
  assert.equal(isTypedKey(press('n', { isComposing: true }), false), false);
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) assert.equal(isTypedKey(press('n', { [modifier]: true }), false), false, modifier);
});

test('AltGr écrit sous Windows et Linux, Option sous macOS, sans prendre une commande du tableau', () => {
  // Windows signale AltGr comme Ctrl+Alt ; Ctrl+Alt seul reste une commande.
  assert.equal(isTypedKey(press('@', { ctrlKey: true, altKey: true, altGraph: true }), false), true);
  assert.equal(isTypedKey(press('@', { ctrlKey: true, altKey: true }), false), false);
  assert.equal(isTypedKey(press('œ', { code: 'KeyO', altKey: true }), true), true);
  assert.equal(isTypedKey(press('–', { code: 'Minus', altKey: true }), true), true);
  assert.equal(isTypedKey(press('œ', { code: 'KeyO', altKey: true }), false), false);
  for (const code of ['KeyC', 'KeyN', 'Digit1', 'Equal']) assert.equal(isTypedKey(press('©', { code, altKey: true }), true), false, code);
  assert.equal(isTypedKey(press('ø', { code: 'KeyO', altKey: true, metaKey: true }), true), false);
});

test('une touche morte attend la suite, sauf si Option en fait une commande', () => {
  assert.equal(startsComposition(press('Dead', { code: 'BracketLeft' })), true);
  assert.equal(startsComposition(press('Process')), true);
  assert.equal(startsComposition(press('Dead', { code: 'KeyN', altKey: true })), false);
  assert.equal(startsComposition(press('n')), false);
});

test('seules les lettres des gestes maintenus peuvent redevenir un geste', () => {
  assert.deepEqual([...'achnxz'].filter(key => holdsGesture(press(key))), ['c', 'h', 'x', 'z']);
  assert.equal(holdsGesture(press('C')), true);
  assert.equal(holdsGesture(press('c', { shiftKey: true })), false);
});
