import assert from 'node:assert/strict';
import test from 'node:test';
import { browsesByKey, holdsGesture, isTypedKey, startsComposition, typedAhead } from '../../src/typing/typed-keys.ts';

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

/** Frappe gardée après ces touches, l’une après l’autre. */
const typed = (keys, requested) => keys.reduce((text, key) => typedAhead(text, typeof key === 'string' ? press(key) : key, requested, false), undefined);
const ahead = (...keys) => typed(keys, false);

test('la frappe gardée commence par un caractère écrit, puis prend aussi l’espace et les signes du zoom', () => {
  assert.equal(ahead('n', 'o', ' ', '+', 'É'), 'no +É');
  for (const key of [' ', '+', 'Enter', 'Tab', 'Backspace', 'Escape', 'ArrowLeft']) assert.equal(ahead(key), undefined, key);
  assert.equal(ahead('a', 'Enter', 'b'), 'a\nb');
  // Une lettre maintenue n’est comptée qu’une fois ; une flèche ne sort pas de la frappe gardée.
  assert.equal(ahead('a', press('a', { repeat: true }), 'ArrowLeft', 'b'), 'ab');
  assert.equal(ahead('a', 'b', '😀', 'Backspace', 'Backspace'), 'a');
});

test('après Tab, l’espace et les signes du zoom commencent aussi le texte de la note suivante', () => {
  assert.equal(typed(['-', '1', '0'], true), '-10');
  assert.equal(typed(['+', ' ', 'a'], true), '+ a');
  assert.equal(typed([' ', ' ', 'a'], true), '  a');
  assert.equal(typed(['a', 'Backspace', '-', 'b'], true), '-b');
  // Ctrl et « - » restent au navigateur ; une touche sans caractère ne commence rien.
  for (const key of [press('-', { ctrlKey: true }), 'Enter', 'Tab', 'Escape', 'Backspace', 'ArrowLeft', 'F5']) assert.equal(typed([key], true), undefined);
});

test('Tab et Échap restent des touches à rejouer, Annuler efface tout, une autre commande n’est pas prise', () => {
  assert.equal(ahead('a', 'Tab', 'b', 'Escape'), 'a\tb\x1b');
  assert.equal(ahead('a', 'Tab', 'Tab', 'Backspace', 'Escape'), 'a\t');
  assert.equal(ahead('a', 'b', press('z', { ctrlKey: true })), '');
  assert.equal(ahead('a', press('z', { ctrlKey: true }), 'Escape'), undefined);
  assert.equal(ahead('a', press('c', { ctrlKey: true })), undefined);
  // « ^ » n’est pas une lettre.
  assert.equal(ahead('a', press('Dead', { code: 'BracketLeft' })), undefined);
});

test('Maj+Tab quitte le champ si rien n’est tapé ; sinon il est rejoué, autant de fois que pressé', () => {
  const back = press('Tab', { shiftKey: true });
  assert.equal(ahead(back), undefined);
  assert.equal(typed([back], true), undefined);
  assert.equal(ahead('a', 'Tab', 'b', back, back, 'c'), 'a\tb\v\vc');
  // Le texte est refermé : il n’y a plus de niveau à changer.
  assert.equal(ahead('a', 'Escape', back), 'a\x1b');
});

test('parcourir les objets au clavier se reconnaît à Tab, ou à Alt avec une flèche, Début, Fin ou H', () => {
  const code = key => /^[a-z]$/u.test(key) ? `Key${key.toUpperCase()}` : key;
  const browses = (key, altKey) => browsesByKey({ key, code: code(key), altKey });
  for (const [key, altKey] of [['Tab', false], ['ArrowLeft', true], ['Home', true], ['End', true], ['h', true]]) assert.equal(browses(key, altKey), true, key);
  for (const [key, altKey] of [['ArrowLeft', false], ['n', true], ['Home', false], ['Enter', true], ['h', false]]) assert.equal(browses(key, altKey), false, key);
});
