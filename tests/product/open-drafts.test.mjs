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
  class Field {}
  Object.assign(globalThis, { HTMLElement: Field, HTMLInputElement: class extends Field {}, HTMLTextAreaElement: class extends Field {} });
  const heard = {}, drafts = createOpenDrafts();
  t.after(drafts.watch({ addEventListener: (name, listen) => { heard[name] = listen; }, removeEventListener() {} }));
  const field = (value = '') => Object.assign(new HTMLTextAreaElement(), { value });
  const type = (target, value) => { heard.beforeinput({ target }); target.value = value; heard.input({ target }); };
  return { drafts, field, type };
}
const update = (text, more) => ({ kind: 'update', objectId: 'a', patch: { text, ...more } });

test('une saisie enregistrée n’est plus retenue ; un autre refus n’avertit pas son auteur', async t => {
  const { drafts, field, type } = book(t), first = field(), second = field();
  type(first, 'Bonjour');
  drafts.saved(update('Bonjour'));
  type(second, 'secret');
  drafts.miss();
  assert.deepEqual([drafts.carries(update('Bonjour à tous')), drafts.carries(update('secret')), drafts.carries({ kind: 'update', patch: { fill: 'secret' } })], [false, true, false]);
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
