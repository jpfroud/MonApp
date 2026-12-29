import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { giveWriting, lostWriting, receiveWriting } from '../../src/unsaved-writing.ts';

const place = { accountId: 'anne', boardId: 'protege' };
const other = { accountId: 'anne', boardId: 'autre' };
/** Ouvre un tableau, et rend ce qu’il reçoit. */
function opened(at) {
  const texts = [];
  const close = receiveWriting(text => texts.push(text), at);
  return { texts, close };
}
beforeEach(() => { lostWriting.close(); lostWriting.open('anne'); });

test('un texte caché ne se lit nulle part, sauf sur son tableau et par son compte', () => {
  lostWriting.hide(place);
  lostWriting.add(['secret']);
  assert.deepEqual(lostWriting.read(), []);
  assert.equal(lostWriting.hidden(), place);
  for (const at of [undefined, other, { ...place, accountId: 'bruno' }]) assert.deepEqual(opened(at).texts, []);
  assert.deepEqual(opened({ ...place }).texts, ['secret']);
  assert.equal(lostWriting.hidden(), undefined);
});

test('le tableau caché ne reçoit plus rien, et ce qui se ferme avec lui se cache', () => {
  const board = opened(place);
  lostWriting.hide(place);
  lostWriting.add(['fermé avec lui']);
  board.close();
  assert.deepEqual(board.texts, []);
  assert.deepEqual(opened(place).texts, ['fermé avec lui']);
});

test('rendu, le texte reste celui d’un tableau protégé tant qu’on ne quitte pas ce tableau', () => {
  lostWriting.hide(place);
  lostWriting.add(['secret']);
  lostWriting.leave();
  opened(place).close();
  assert.equal(lostWriting.guards(place), true);
  lostWriting.leave();
  assert.equal(lostWriting.guards(place), false);
  lostWriting.add(['ailleurs']);
  assert.deepEqual(lostWriting.read(), ['ailleurs']);
});

test('autre compte entré : ce qui se ferme ensuite de ce tableau s’oublie, jusqu’à la prochaine entrée', () => {
  lostWriting.hide(place);
  lostWriting.add(['avant']);
  lostWriting.erase(place);
  lostWriting.add(['après']);
  assert.equal(lostWriting.hidden(), undefined);
  lostWriting.open('anne');
  lostWriting.hide(place);
  lostWriting.add(['nouveau']);
  assert.deepEqual(opened(place).texts, ['nouveau']);
});

test('déconnexion voulue, autre compte et abandon effacent', () => {
  const hide = () => { lostWriting.hide(place); lostWriting.add(['secret']); };
  hide();
  lostWriting.open('anne');
  assert.equal(lostWriting.hidden(), place, 'la même personne le garde');
  lostWriting.open('bruno');
  assert.equal(lostWriting.hidden(), undefined);
  for (const erase of [() => lostWriting.close(), () => lostWriting.keepOnly('bruno'), () => lostWriting.keepOnly(undefined),
    () => lostWriting.drop(), () => lostWriting.drop({ ...place })]) {
    lostWriting.open('anne');
    hide();
    erase();
    lostWriting.open('anne');
    assert.deepEqual(opened(place).texts, []);
  }
  hide();
  lostWriting.drop(other);
  lostWriting.keepOnly('anne');
  assert.deepEqual(opened(place).texts, ['secret']);
});

test('protection levée entre deux comptes : la saisie du second ne se range pas chez le premier', () => {
  lostWriting.guard(place);
  assert.equal(lostWriting.guarded(), place);
  lostWriting.open('bruno');
  assert.equal(lostWriting.guarded(), undefined);
});

test('texte refusé après la fermeture de son champ : il garde le tableau protégé où il est né', () => {
  opened(undefined).close();
  giveWriting('étiquette', place);
  assert.deepEqual(lostWriting.read(), []);
  const elsewhere = opened(other);
  giveWriting('suivante', place);
  assert.deepEqual(elsewhere.texts, []);
  elsewhere.close();
  const back = opened({ ...place });
  giveWriting('dernière', place);
  assert.deepEqual(back.texts, ['étiquette', 'suivante', 'dernière']);
});

test('session d’un tableau ordinaire finie : rien ne se montre avant de savoir qui est là, même une fenêtre fermée après', () => {
  lostWriting.add(['avant']);
  lostWriting.veil(place);
  lostWriting.add(['après']);
  assert.deepEqual(lostWriting.read(), []);
  assert.equal(lostWriting.awaitsOther('bruno'), true);
  assert.equal(lostWriting.awaitsOther('anne'), false);
  lostWriting.reveal();
  assert.deepEqual(lostWriting.read(), ['avant', 'après']);
  lostWriting.add(['ensuite']);
  assert.deepEqual(lostWriting.read(), ['avant', 'après', 'ensuite']);
});

test('rendu à son auteur, le texte d’un tableau ordinaire ne fait pas de ce tableau un tableau protégé', () => {
  lostWriting.add(['à moi']);
  lostWriting.veil(place);
  lostWriting.open('anne');
  assert.deepEqual(opened(place).texts, ['à moi']);
  assert.equal(lostWriting.guards(place), false);
});

test('un autre compte entre dans cette page : il ne reçoit rien', () => {
  lostWriting.add(['à Anne']);
  lostWriting.veil(place);
  lostWriting.open('bruno');
  assert.deepEqual([lostWriting.read(), lostWriting.hidden()], [[], undefined]);
});
