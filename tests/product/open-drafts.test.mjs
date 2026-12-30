import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carriesDraft, createOpenDrafts, sendWriting } from '../../src/typing/open-drafts.ts';

test('un texte écrit reprend une saisie, telle quelle, par ligne ou rangée dans un tableau', () => {
  for (const [written, draft] of [[' secret ', 'secret'], ['b', 'a\nb'], ['secret', 'secret\tautre'], ['dit "oui"', '"dit ""oui"""\tb'], ['é', 'e\u0301'], ['a\nb', 'a\r\nb'], ['canevif/table\n[["ab","c"]]', 'ab'], ['avant mon texte après', 'mon texte']]) {
    assert.equal(carriesDraft(written, draft), true, JSON.stringify([written, draft]));
  }
  for (const [written, draft] of [['', 'secret'], ['secret', ' '], ['table', 'ab'], ['canevif/table\n[["abc"]]', 'ab'], ['autre', 'mon texte']]) {
    assert.equal(carriesDraft(written, draft), false, JSON.stringify([written, draft]));
  }
});

function book(t) {
  class Field { isConnected = true; contains(node) { return node === this; } closest(names) { return names.includes('dialog') ? this.dialog ?? null : null; } }
  Object.assign(globalThis, { Node: Object, HTMLElement: Field, HTMLInputElement: class extends Field {}, HTMLTextAreaElement: class extends Field {} });
  const heard = {}, drafts = createOpenDrafts();
  t.after(drafts.watch({ addEventListener: (name, listen) => { heard[name] = listen; }, removeEventListener() {} }));
  const field = (value = '', dialog) => Object.assign(new HTMLTextAreaElement(), { value, dialog });
  const type = (target, value) => { heard.beforeinput({ target }); target.value = value; heard.input({ target }); };
  /** Une fenêtre et ce qu’elle contient. */
  const place = () => { const inside = new Set(), box = { isConnected: true, contains: node => inside.has(node) }; return { box, hold: node => { inside.add(node); return node; } }; };
  return { drafts, field, type, place, act: target => heard.pointerdown({ target }), leave: target => heard.focusout({ target }) };
}
const update = (text, more) => ({ kind: 'update', objectId: 'a', patch: { text, ...more } });

test('une saisie enregistrée n’est plus retenue ; un autre refus n’avertit pas son auteur', async t => {
  const { drafts, field, type } = book(t), first = field(), second = field();
  type(first, 'Bonjour');
  drafts.saved(update('Bonjour'));
  type(second, 'secret');
  // Enregistré ailleurs, un texte plus long n’oublie pas celui qu’il contient.
  const elsewhere = field();
  type(elsewhere, 'un secret de cuisine');
  drafts.saved(update('un secret de cuisine'));
  const lines = field();
  type(lines, 'Accord\nConfidence');
  type(elsewhere, 'Accord');
  drafts.saved(update('Accord'));
  drafts.miss();
  assert.deepEqual([drafts.carries(update('Bonjour à tous')), drafts.carries(update('secret')), drafts.carries({ kind: 'update', patch: { fill: 'secret' } })], [false, true, false]);
  assert.equal(drafts.carries(update('Confidence')), true, 'une ligne enregistrée ailleurs n’enregistre pas les autres');
  for (const code of ['object_locked', 'rate_limited', undefined]) drafts.returned(update('secret'), code);
  assert.equal(drafts.carries(update('secret')), true);
  drafts.returned([update('secret')], 'text_private_workshop');
  assert.equal(drafts.carries(update('secret')), false);
  // Une écriture hors de la file suit la même règle, et ne part pas.
  type(second, 'secret encore');
  drafts.miss();
  let sent = 0;
  await assert.rejects(sendWriting(['secret encore'], async () => { sent += 1; }), /écrit avant sa fin/u);
  await sendWriting(['secret encore'], async () => { sent += 1; });
  assert.equal(sent, 1);
});

test('complété par la page, un champ garde sa marque ; vidé, il commence une autre saisie', t => {
  const { drafts, field, type } = book(t), one = field();
  type(one, 'abc');
  drafts.miss();
  one.value = 'abc, complété';
  type(one, 'abc, complété !');
  assert.equal(drafts.carries(update('abc, complété !')), true);
  one.value = '';
  type(one, 'neuf');
  assert.equal(drafts.carries(update('neuf')), false);
});

test('une écriture se rattache à la fenêtre d’où elle part', t => {
  const { drafts, field, type, place, act } = book(t), one = place(), other = place();
  const [short, save, elsewhere] = [one.hold(field('', one.box)), one.hold({}), other.hold({})];
  type(short, 'Oui');
  drafts.miss();
  act(elsewhere);
  assert.equal(drafts.carries({ id: 'a', ...update('Un texte d’une autre fenêtre') }), false);
  act(save);
  assert.equal(drafts.carries({ id: 'b', kind: 'update', patch: { fill: '#fff' } }), false);
  assert.equal(drafts.carries({ id: 'c', ...update('RÉPONSE : OUI') }), true);
  // Un texte tapé depuis dans la même fenêtre part ; celui d’avant reste marqué.
  const fresh = one.hold(field('', one.box));
  type(fresh, 'tapé après la manche');
  assert.equal(drafts.carries({ id: 'd', ...update('tapé après la manche') }), false);
  assert.equal(drafts.carries({ id: 'f', ...update('RÉPONSE : OUI, tapé après la manche') }), true, 'un texte neuf n’explique pas le reste');
  // Un champ d’ailleurs, une recherche par exemple, n’explique rien.
  type(field(), 'RÉPONSE : OUI');
  act(save);
  assert.equal(drafts.carries({ id: 'g', ...update('RÉPONSE : OUI') }), true);
  // Le refus d’une écriture désigne ce qu’elle emportait, même si l’on agit ailleurs entre-temps.
  act(elsewhere);
  drafts.returned({ id: 'c', ...update('RÉPONSE : OUI') }, 'text_private_workshop');
  act(save);
  assert.equal(drafts.carries({ id: 'e', ...update('RÉPONSE : OUI') }), false);
});

test('le refus d’une écriture sans rapport laisse sa marque à la saisie d’à côté ; enregistrée, une saisie la perd', t => {
  const { drafts, field, type, place, act } = book(t), one = place(), short = one.hold(field('', one.box));
  type(short, 'Oui');
  drafts.miss();
  act(short);
  drafts.returned({ id: 'collé', ...update('Un objet collé avant') }, 'text_private_workshop');
  assert.equal(drafts.carries({ id: 'a', ...update('RÉPONSE : OUI') }), true);
  drafts.saved({ id: 'b', ...update('Oui') });
  type(short, 'Oui, et la suite');
  assert.equal(drafts.carries({ id: 'c', ...update('Oui, et la suite') }), false);
});

test('un champ que l’on vient de quitter emporte sa saisie ; une fenêtre déjà fermée ne garde que le même texte', t => {
  const { drafts, field, type, place, leave } = book(t), one = field(), shut = place(), old = field('', shut.box);
  type(one, 'ab');
  type(old, 'abandonné');
  shut.box.isConnected = false;
  drafts.miss();
  assert.equal(drafts.carries(update('Un texte abandonné repris')), false);
  assert.equal(drafts.carries(update('abandonné')), true);
  assert.equal(drafts.carries(update('AB, transformé')), false);
  leave(one);
  assert.equal(drafts.carries(update('AB, transformé')), true);
});
