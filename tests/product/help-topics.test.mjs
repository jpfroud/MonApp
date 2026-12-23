import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';

registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('.') && !/\.[a-z]+$/u.test(specifier) ? `${specifier}.ts` : specifier, context);
} });
const { helpSections, helpTopics } = await import('../../src/help/topics.ts');
const { findTopics, highlighted, searchWords } = await import('../../src/help/find-topics.ts');
const { localImageFileLimit } = await import('../../src/board-files.ts');
const { timerMaximumSeconds } = await import('../../src/facilitation/clock.ts');
const { attachmentLimits } = await import('../../server/board-attachments.mjs');
const { archiveRecoveryWindow } = await import('../../server/board-archive.mjs');
const { deletedObjectRecoveryWindowMs } = await import('../../server/deleted-objects.mjs');

const textOf = topic => [topic.summary, ...topic.parts.flatMap(part => part.lines), topic.who ?? ''];
const found = query => findTopics(helpTopics, query).map(({ topic }) => topic.id);

/** Textes entiers écrits dans le code de l’application : ni les commentaires, ni un morceau de phrase. */
function writtenTexts() {
  const source = fileURLToPath(new URL('../../src/', import.meta.url));
  const written = new Set();
  const keep = text => written.add(text.replace(/\s+/gu, ' ').trim());
  const read = node => {
    if (node.type === 'JSXText' || node.type === 'Literal' && typeof node.value === 'string') keep(node.value);
    else if (node.type === 'TemplateElement') keep(node.value.cooked);
    for (const child of Object.values(node)) if (child && typeof child === 'object') read(child);
  };
  for (const file of readdirSync(source, { recursive: true }).map(file => file.replaceAll('\\', '/'))) {
    if (!/\.tsx?$/u.test(file) || file.startsWith('help/')) continue;
    const { program, errors } = parseSync(file, readFileSync(source + file, 'utf8'));
    assert.deepEqual(errors, [], file);
    read(program);
  }
  return written;
}

test('each name quoted by the help is the whole text of a control or a title of the application', () => {
  const written = writtenTexts();
  const quoted = new Map();
  for (const topic of helpTopics) {
    for (const [, name] of textOf(topic).join('\n').matchAll(/«\s*([^»]+?)\s*»/gu)) quoted.set(name, [...quoted.get(name) ?? [], topic.id]);
  }
  assert.ok(quoted.size > 100, `noms cités : ${quoted.size}`);
  // Un bouton renommé se corrige dans src/help/topics.ts, dans la rubrique nommée ici.
  const lost = [...quoted].filter(([name]) => !written.has(name)).map(([name, topics]) => `« ${name} » (${topics.join(', ')})`);
  assert.deepEqual(lost, []);
});

test('the limits given by the help are those of the application', () => {
  const says = (id, words) => assert.ok(textOf(helpTopics.find(topic => topic.id === id)).join('\n').includes(words), `${id} doit dire « ${words} »`);
  const megabytes = bytes => `${bytes / 1024 / 1024} Mo`;
  says('images', `${megabytes(attachmentLimits.fileBytes)} au plus chacun`);
  says('images', `Une image pèse ${megabytes(localImageFileLimit)} au plus`);
  says('tableaux', `attend ${archiveRecoveryWindow / 86_400_000} jours`);
  says('historique', `depuis moins de ${deletedObjectRecoveryWindowMs / 60_000} minutes`);
  assert.equal(timerMaximumSeconds, 2 * 3600);
  says('minuteur', 'Deux heures au plus');
  // Un test ne peut pas importer les limites suivantes : leur déclaration fait foi.
  const declared = (file, declaration) => assert.ok(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8').includes(declaration), `${file} : ${declaration}`);
  declared('src/facilitation/private-mode-api.ts', 'perPerson: 20,');
  says('mode-prive', '20 au plus');
  declared('server/versions.mjs', 'const maxVersions = 20;');
  says('historique', 'sous un nom, 20 au plus');
  declared('server/versions.mjs', 'const automaticLifetime = 90 * 24 * automaticInterval;');
  declared('server/versions.mjs', 'const automaticLimits = { perBoardCount: 90,');
  says('historique', 'Les 90 plus récentes restent, 90 jours au plus');
  declared('server/deleted-objects.mjs', 'const retention = { boardCount: 100,');
  says('historique', 'les 100 derniers objets supprimés');
  declared('server/index.mjs', 'const inviteLifetime = 24 * 60 * 60 * 1000;');
  says('partage', 'dans les 24 heures');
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
  assert.deepEqual(searchWords('Comment faire des Post-its ?'), ['post-its']);
  assert.deepEqual(searchWords('comment'), ['comment']);
  assert.deepEqual(searchWords('Ctrl+Maj+Z'), ['ctrl', 'maj', 'z']);
  assert.deepEqual(searchWords('l\'accès'), ['acces']);
  assert.deepEqual(searchWords('  '), []);
  for (const [query, first] of Object.entries({
    'post-it': 'post-it', 'relier deux post-it': 'fleches', 'comment voter ?': 'vote', 'commentaire': 'commentaires', 'Étiquettes': 'etiquettes', 'etiquette': 'etiquettes',
    'zoom': 'vue', 'mini-carte': 'vue', 'inviter quelqu’un': 'partage', 'gomme': 'dessin', 'organigramme': 'formes', 'lecteur d’écran': 'accessibilite',
    'annuler': 'historique', 'photo': 'images', 'mobile': 'telephone', 'minuteur': 'minuteur', 'sondage': 'activites', 'son': 'minuteur', 'réutiliser un modèle': 'bibliotheque', 'cadenas': 'verrou',
    'comment supprimer un objet ?': 'selection', 'je suis perdu': 'vue', 'postit': 'post-it', 'sauvegarder': 'historique', 'déverrouiller': 'verrou', 'chat': 'commentaires',
    'noeud': 'carte-mentale', 'coeur': 'reactions', 'cœur': 'reactions', 'voix': 'vote', 'choix': 'vote', 'où sont mes tableaux ?': 'tableaux', 'supprimer un tableau': 'tableaux',
    'quitter un tableau': 'tableaux', 'se déconnecter': 'tableaux', 'envoyer un lien': 'partage', 'par e-mail': 'partage', 'changer de propriétaire': 'partage', 'qui peut animer ?': 'atelier',
    'loupe': 'vue', 'je ne peux rien modifier': 'ecran', 'ctrl+z': 'clavier', 'ctrl + maj + z': 'historique', 'ctrl+g': 'selection', '?': 'clavier',
    'copier-coller': 'selection', 'glisser-déposer': 'images', 'sous-idées': 'carte-mentale', 'post-its': 'post-it', 'images': 'images', 'zones': 'zones', 'accès': 'partage', 'gras': 'texte',
  })) assert.equal(found(query)[0], first, `${query} : ${found(query).slice(0, 4).join(', ')}`);
  // Un format de fichier s’importe et s’exporte : les deux réponses arrivent en tête.
  assert.deepEqual(new Set(found('pdf').slice(0, 3)), new Set(['images', 'importer', 'exporter']));
  assert.deepEqual(new Set(found('powerpoint').slice(0, 2)), new Set(['importer', 'exporter']));
  assert.deepEqual(new Set(found('excel').slice(0, 2)), new Set(['importer', 'lignes-colonnes']));
  assert.deepEqual(found('xylophone'), []);
  assert.deepEqual(found(''), []);
  // « it » ne se cherche pas au milieu d’un mot, « gras » ne trouve pas « graphique », et une lettre est une touche.
  assert.equal(found('oter').includes('vote'), false);
  assert.deepEqual(found('gras'), ['texte']);
  assert.equal(found('ctrl+k').includes('contenus'), false, '« Vue Kanban » commence par un k');
  assert.match(findTopics(helpTopics, 'copier-coller')[0].excerpt, /^Pour copier et coller : (?:Ctrl|⌘) \+ C/u);
  assert.deepEqual(findTopics(helpTopics, 'copier-coller')[0].words, ['copier', 'coller']);
});

test('a result shows the words found, accents and plural included', () => {
  assert.deepEqual(highlighted('Des étiquettes, une étiquette', searchWords('etiquettes')), [
    { text: 'Des ', hit: false }, { text: 'étiquettes', hit: true }, { text: ', une ', hit: false }, { text: 'étiquette', hit: true }]);
  // Le pluriel tapé ne vaut pas pour le début d’un autre mot.
  assert.deepEqual(highlighted('Une note à noter', searchWords('notes')), [{ text: 'Une ', hit: false }, { text: 'note', hit: true }, { text: ' à noter', hit: false }]);
  assert.deepEqual(highlighted('Le trait suit', ['it']), [{ text: 'Le trait suit', hit: false }]);
  assert.deepEqual(highlighted('Rien', []), [{ text: 'Rien', hit: false }]);
  // « œ » compte pour deux lettres : la suite du texte ne se décale pas.
  assert.deepEqual(highlighted('Un cœur, un pouce', searchWords('coeur pouce')), [
    { text: 'Un ', hit: false }, { text: 'cœur', hit: true }, { text: ', un ', hit: false }, { text: 'pouce', hit: true }]);
  assert.match(findTopics(helpTopics, 'loupe')[0].excerpt, /^Maintenez X et survolez/u);
  assert.match(findTopics(helpTopics, 'rétablit un geste')[0].excerpt, /^(?:Ctrl|⌘) \+ Z annule/u);
  for (const { title } of helpTopics) for (const { excerpt } of findTopics(helpTopics, title)) assert.doesNotMatch(excerpt, /`|\bMod\b/u);
});
