import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeTextEdits, objectTextLimit } from '../../src/text-edit-merge.ts';

const merges = [
  ['note vide : une ligne chacun', '', 'Idée B', 'Idée A', 'Idée A\nIdée B'],
  ['ajouts à la fin', 'Titre', 'Titre bleu', 'Titre rouge', 'Titre rouge bleu'],
  ['ajouts aux deux bouts', 'milieu', 'début milieu', 'milieu fin', 'début milieu fin'],
  ['lignes différentes', 'un\ndeux\ntrois', 'un\ndeux\ntrente', 'une\ndeux\ntrois', 'une\ndeux\ntrente'],
  ['même texte tapé deux fois', 'a', 'a b', 'a b', 'a b'],
  ['mon début déjà enregistré, puis ma suite', 'Idées', 'Idées de juin 2025', 'Idées de juin', 'Idées de juin 2025'],
  ['rien d’écrit ici', 'a', 'a', 'z', 'z'],
  ['rien d’écrit ailleurs', 'a', 'z', 'a', 'z'],
  ['texte réécrit, l’autre ajoute à la fin', 'un deux', 'quatre cinq', 'un deux trois', 'quatre cinq trois'],
  ['mots distincts d’une même ligne', 'le chat dort', 'le chat mange', 'un chat dort', 'un chat mange'],
];
for (const [name, base, local, confirmed, expected] of merges) {
  test(`réunit sans ambiguïté : ${name}`, () => assert.equal(mergeTextEdits(base, local, confirmed), expected));
}

const refusals = [
  ['même mot changé par les deux', 'le chat', 'le chien', 'le cheval'],
  ['deux fins collées au même mot', 'chat', 'chats', 'chaton'],
  ['accent composé sur le même mot', 'e', 'e\u0301', 'es'],
  ['l’autre a tout effacé', 'texte', 'texte et suite', ''],
  ['cette personne a tout effacé', 'texte', '', 'texte et suite'],
  ['texte réécrit en entier par les deux', 'un deux trois', 'quatre cinq six', 'sept huit neuf'],
  ['son ajout est déjà enregistré, suivi de celui d’un autre', 'Idées du jour', 'Idées du jour de juin', 'Nos Idées du jour de juin'],
  ['son ajout suit déjà un mot changé par l’autre', 'a b', 'a b X', 'a c X'],
  ['résultat trop long', '', 'a'.repeat(objectTextLimit), 'b'],
];
for (const [name, base, local, confirmed] of refusals) {
  test(`laisse la personne choisir : ${name}`, () => assert.equal(mergeTextEdits(base, local, confirmed), null));
}

test('aucun mot ajouté ne disparaît, au hasard des modifications', () => {
  let seed = 42;
  const random = limit => (seed = (seed * 1103515245 + 12345) % 2147483648) % limit;
  let merged = 0;
  const words = (prefix, count) => Array.from({ length: count }, (_, index) => prefix + index);
  const edit = (base, prefix) => {
    const next = [...base];
    const at = random(next.length + 1);
    next.splice(at, random(2), ...words(prefix, 1 + random(3)));
    return next;
  };
  for (let round = 0; round < 5000; round++) {
    const base = words('b', random(6));
    const [mine, theirs] = [edit(base, 'm'), edit(base, 't')];
    const result = mergeTextEdits(base.join(' '), mine.join(' '), theirs.join(' '));
    if (result === null) continue;
    merged++;
    const kept = result.split(/\s+/u);
    for (const word of [...mine, ...theirs]) if (!word.startsWith('b')) assert.ok(kept.includes(word), `${word} perdu dans « ${result} »`);
    for (const word of base) if (mine.includes(word) && theirs.includes(word)) assert.ok(kept.includes(word), `${word} perdu dans « ${result} »`);
  }
  assert.ok(merged > 2500);
});

test('un ajout déjà enregistré par un autre onglet de la même personne ne se répète pas', () => {
  assert.equal(mergeTextEdits('', 'Hors ligne', 'En ligne\nHors ligne'), null);
  assert.equal(mergeTextEdits('Idées', 'Idées neuves', 'Idées belles neuves'), null);
  assert.equal(mergeTextEdits('', 'an', 'Jean'), 'Jean\nan');
});

test('la fin d’une ligne se complète avant la ligne que l’autre ajoute dessous', () => {
  assert.equal(mergeTextEdits('Courses', 'Courses samedi', 'Courses\nlait'), 'Courses samedi\nlait');
  assert.equal(mergeTextEdits('Courses', 'Courses\nlait', 'Courses samedi'), 'Courses samedi\nlait');
  assert.equal(mergeTextEdits('Courses', 'Courses\npain', 'Courses\nlait'), 'Courses\nlait\npain');
});
