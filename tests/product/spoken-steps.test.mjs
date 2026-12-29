import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { optionShortcut } from '../../src/keyboard/latin-shortcuts.ts';

// Node ne devine pas l’extension que Vite ajoute aux imports de la page.
const hook = registerHooks({ resolve: (specifier, context, next) => next(/^\.\.?\//u.test(specifier) && !/\.\w+$/u.test(specifier) ? `${specifier}.ts` : specifier, context) });
const { sayHistory } = await import('../../src/keyboard/say-history.ts');
hook.deregister();

const note = (id, extra) => ({ id, type: 'sticky', x: 10, y: 20, w: 160, h: 160, text: id, ...extra });
const projected = id => note(id);
const created = (order, id) => ({ order, undo: [{ kind: 'delete', objectId: id }], redo: [{ kind: 'create', object: note(id) }] });
const moved = (order, id, x) => ({ order, undo: [{ kind: 'update', objectId: id, patch: { x: 10, y: 20 } }], redo: [{ kind: 'update', objectId: id, patch: { x, y: 20 } }] });
const say = (before, after) => sayHistory({ undo: [], redo: [], ...before }, { undo: [], redo: [], ...after }, projected);

test('une étape neuve dit son effet, une étape annulée ou rétablie le dit aussi', () => {
  const first = created(1, 'a');
  assert.equal(say({}, { undo: [first] }), '1 objet ajouté : Post-it (1).');
  assert.equal(say({ undo: [first] }, { redo: [first] }), 'Action annulée. 1 objet supprimé : Post-it (1).');
  // Rétablie, une étape peut recevoir un nouveau numéro.
  assert.equal(say({ redo: [first] }, { undo: [{ ...first, order: 7 }] }), 'Action rétablie. 1 objet ajouté : Post-it (1).');
});

test('un geste neuf après une annulation n’est pas dit rétabli ; une saisie ou une suite automatique ne se dit pas', () => {
  assert.equal(say({ redo: [moved(1, 'a', 50)] }, { undo: [moved(2, 'a', 90)] }), 'Objet déplacé. Position 90, 20.');
  const typed = { order: 3, undo: [{ kind: 'update', objectId: 'a', patch: { text: '' } }], redo: [{ kind: 'update', objectId: 'a', patch: { text: 'Mot' } }] };
  assert.equal(say({}, { undo: [typed] }), undefined);
  assert.equal(say({ undo: [created(1, 'a')] }, { undo: [created(1, 'a'), { ...moved(2, 'a', 30), follows: 1 }] }), undefined);
});

test('une flèche tenue garde son étape : sa dernière place se dit', () => {
  assert.equal(say({ undo: [moved(1, 'a', 11)] }, { undo: [moved(1, 'a', 19)] }), 'Objet déplacé. Position 19, 20.');
});

test('Mac : Option rend la lettre du raccourci, selon la touche déjà tapée ; seule, elle écrit', () => {
  const press = (key, code, extra) => ({ key, code, altKey: true, ctrlKey: true, metaKey: false, ...extra });
  assert.deepEqual(optionShortcut(press('Dead', 'KeyN')), { key: 'n', code: 'KeyN' });
  assert.deepEqual(optionShortcut(press('µ', 'Semicolon')), { key: 'm', code: 'Semicolon' });
  assert.deepEqual(optionShortcut(press('≈', 'KeyX'), new Map([['KeyX', 'x']])), { key: 'x', code: 'KeyX' });
  assert.equal(optionShortcut(press('n', 'KeyN')), undefined);
  assert.equal(optionShortcut(press('≈', 'KeyX', { ctrlKey: false })), undefined);
  assert.deepEqual(optionShortcut(press('µ', 'Semicolon', { ctrlKey: false })), { key: 'm', code: 'KeyM' });
  assert.equal(optionShortcut(press('µ', 'KeyM', { altKey: false })), undefined);
});
