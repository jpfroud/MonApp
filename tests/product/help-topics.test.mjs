import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('.') && !/\.[a-z]+$/u.test(specifier) ? `${specifier}.ts` : specifier, context);
} });
const { helpSections, helpTopics } = await import('../../src/help/topics.ts');
const { findTopics, highlighted, searchWords } = await import('../../src/help/find-topics.ts');

const textOf = topic => [topic.summary, ...topic.parts.flatMap(part => part.lines), topic.who ?? ''];
const found = query => findTopics(helpTopics, query).map(({ topic }) => topic.id);

test('each name quoted by the help is written somewhere in the application', () => {
  const source = fileURLToPath(new URL('../../src/', import.meta.url));
  const written = readdirSync(source, { recursive: true }).map(file => file.replaceAll('\\', '/'))
    .filter(file => /\.tsx?$/u.test(file) && !file.startsWith('help/')).map(file => readFileSync(source + file, 'utf8')).join('\n');
  const quoted = new Map();
  for (const topic of helpTopics) {
    for (const [, name] of textOf(topic).join('\n').matchAll(/«\s*([^»]+?)\s*»/gu)) quoted.set(name, [...quoted.get(name) ?? [], topic.id]);
  }
  assert.ok(quoted.size > 100, `noms cités : ${quoted.size}`);
  // Un bouton renommé se corrige dans src/help/topics.ts, dans la rubrique nommée ici.
  const lost = [...quoted].filter(([name]) => !written.includes(name)).map(([name, topics]) => `« ${name} » (${topics.join(', ')})`);
  assert.deepEqual(lost, []);
});

test('each topic has its own address, a text, and neighbours that exist', () => {
  const ids = helpTopics.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(helpTopics.map(({ title }) => title)).size, ids.length);
  assert.equal(helpSections.reduce((count, { topics }) => count + topics.length, 0), ids.length);
  for (const topic of helpTopics) {
    assert.match(topic.id, /^[a-z]+(?:-[a-z]+)*$/u);
    assert.ok(topic.parts.length > 0 && topic.parts.every(({ title, lines }) => title && lines.length > 0), topic.id);
    for (const line of textOf(topic)) {
      assert.equal(line.split('`').length % 2, 1, `accent grave seul : ${line}`);
      assert.equal(line.split('«').length, line.split('»').length, `guillemet seul : ${line}`);
    }
    for (const other of topic.see ?? []) assert.ok(ids.includes(other) && other !== topic.id, `${topic.id} renvoie à ${other}`);
  }
});

test('the search answers a question, whatever its accents, plurals and small words', () => {
  assert.deepEqual(searchWords('Comment faire des Post-its ?'), ['post-it']);
  assert.deepEqual(searchWords('comment'), ['comment']);
  assert.deepEqual(searchWords('  '), []);
  for (const [query, first] of Object.entries({
    'post-it': 'post-it', 'relier deux post-it': 'fleches', 'comment voter ?': 'vote', 'commentaire': 'commentaires', 'Étiquettes': 'etiquettes', 'etiquette': 'etiquettes',
    'zoom': 'vue', 'mini-carte': 'vue', 'inviter quelqu’un': 'partage', 'gomme': 'dessin', 'organigramme': 'formes', 'lecteur d’écran': 'accessibilite',
    'annuler': 'historique', 'photo': 'images', 'mobile': 'telephone', 'minuteur': 'minuteur', 'sondage': 'activites', 'son': 'minuteur', 'réutiliser un modèle': 'bibliotheque', 'cadenas': 'verrou',
    'comment supprimer un objet ?': 'selection', 'je suis perdu': 'vue',
  })) assert.equal(found(query)[0], first, `${query} : ${found(query).slice(0, 4).join(', ')}`);
  // Un format de fichier s’importe et s’exporte : les deux réponses arrivent en tête.
  assert.deepEqual(new Set(found('pdf').slice(0, 3)), new Set(['images', 'importer', 'exporter']));
  assert.deepEqual(new Set(found('powerpoint').slice(0, 2)), new Set(['importer', 'exporter']));
  assert.deepEqual(new Set(found('excel').slice(0, 2)), new Set(['importer', 'lignes-colonnes']));
  assert.deepEqual(found('xylophone'), []);
  assert.deepEqual(found(''), []);
  // « it » ne se cherche pas au milieu d’un mot.
  assert.equal(found('oter').includes('vote'), false);
});

test('a result shows the words found, accents and plural included', () => {
  assert.deepEqual(highlighted('Des étiquettes, une étiquette', searchWords('etiquettes')), [
    { text: 'Des ', hit: false }, { text: 'étiquettes', hit: true }, { text: ', une ', hit: false }, { text: 'étiquette', hit: true }]);
  assert.deepEqual(highlighted('Le trait suit', ['it']), [{ text: 'Le trait suit', hit: false }]);
  assert.deepEqual(highlighted('Rien', []), [{ text: 'Rien', hit: false }]);
  const { excerpt } = findTopics(helpTopics, 'main ouverte')[0];
  assert.match(excerpt, /main ouverte/u);
  assert.doesNotMatch(excerpt, /`/u);
});
