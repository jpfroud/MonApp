import assert from 'node:assert/strict';
import { createNoteKeywordExecutor } from '../../server/note-keyword-executor.mjs';
import { randomUUID } from 'node:crypto';
import { afterEach, test } from 'node:test';
import { readTexts } from '../../scripts/texts.mjs';
import { boardNumber, boardWord, pageLanguage, withPageLanguage } from '../../server/board-words.mjs';
import { convertMural, muralReportText } from '../../server/mural/convert.mjs';
import { heard, named, phrase, say, speakWith, spoken, spokenError } from '../../server/phrase.mjs';
import { RequestError } from '../../server/validation.mjs';
import { installTexts, languageHeader, serverText } from '../../src/i18n/text.ts';
import { pseudonymText } from '../../src/audience-pseudonym.ts';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const english = catalogue => {
  installTexts({ language: 'en', locale: 'en-GB', catalogues: [catalogue] });
  speakWith(message => serverText(typeof message === 'string' ? { message } : { phrase: message }) ?? String(message));
};
afterEach(() => { installTexts({ language: 'fr', locale: 'fr-FR', catalogues: [] }); speakWith(String); });

test('un module partagé parle français au serveur et la langue de la page chez la personne', () => {
  const refusal = phrase('{label} accepte jusqu’à {max} caractères.', { label: named('Le titre'), max: 12 });
  const error = spokenError(refusal, RangeError);
  assert.ok(error instanceof RangeError);
  assert.equal(error.message, 'Le titre accepte jusqu’à 12 caractères.');
  english({ 'Le titre': 'The title', '{label} accepte jusqu’à {max} caractères.': '{label} can have up to {max} characters.' });
  assert.equal(spokenError(refusal).message, 'The title can have up to 12 characters.');
  assert.equal(say('Sans traduction.'), 'Sans traduction.');
});

test('une phrase survit au passage par le réseau, et une page d’avant n’y lit que du français', () => {
  const refusal = new RequestError(409, 'code', phrase('{name} : {reason}', { name: 'A', reason: phrase('fermé depuis {days} jours', { days: 3 }) }));
  const sent = JSON.parse(JSON.stringify({ code: refusal.code, ...spoken(refusal.spoken) }));
  assert.equal(sent.message, 'A : fermé depuis 3 jours');
  assert.deepEqual(spoken(heard(sent)), spoken(refusal.spoken));
  assert.equal(heard({ message: 'Sans trou.' }), 'Sans trou.');
  // Oubliée telle quelle dans une réponse, une phrase reste du texte.
  assert.equal(JSON.stringify({ reason: phrase('Reste {n}', { n: 2 }) }), '{"reason":"Reste 2"}');
  assert.equal(serverText(sent), 'A : fermé depuis 3 jours');
  english({ '{name} : {reason}': '{name}: {reason}', 'fermé depuis {days} jours': 'closed for {days} days' });
  assert.equal(serverText(sent), 'A: closed for 3 days');
  assert.equal(serverText({ message: sent.message }), sent.message);
});

test('les mots écrits sur un tableau suivent la page qui les demande, et le français sinon', async () => {
  const written = language => withPageLanguage(language, async () => { await null; return [pageLanguage(), boardWord('groupTitle', { number: 2 }), boardNumber(1234.5)]; });
  assert.deepEqual(await Promise.all(['en', 'fr'].map(written)), [['en', 'Group 2', '1,234.5'], ['fr', 'Groupe 2', '1\u202f234,5']]);
  for (const language of [undefined, '', 'xx', 'EN', 'constructor', '__proto__', '../en']) assert.equal((await written(language))[1], 'Groupe 2', String(language));
  assert.equal(boardWord('step'), 'Étape');
});

test('la page n’annonce sa langue que si ce n’est pas le français', () => {
  assert.deepEqual(languageHeader(), {});
  english({ 'Invité {code}': 'Guest {code}' });
  assert.deepEqual(languageHeader(), { 'X-Canevif-Language': 'en' });
  assert.deepEqual(['Invité 0123456789abcdef', 'Invité Paul'].map(pseudonymText), ['Guest 0123456789abcdef', 'Invité Paul']);
});

test('le compte rendu d’un import Mural suit la langue de la page, sans changer un mot en français', () => {
  const mural = { mural: { title: '' }, widgets: [{ id: 'f', type: 'file', title: '', x: 1, y: 2, width: 30, height: 40 }] };
  const report = () => { const converted = convertMural(mural); return { name: converted.name, text: converted.scene.objects[0]?.text, report: muralReportText(converted) }; };
  const french = report();
  assert.equal(french.name, 'Tableau sans titre');
  assert.equal(french.text, 'Fichier : sans nom');
  assert.match(french.report, /^Tableau sans titre\n0 importés, 1 simplifiés, 0 perdus\n/u);
  assert.match(french.report, /\nSimplifié\n• Fichier \(x 1, y 2\) : Fichier non repris : un cadre porte son nom\.$/u);
  english({ 'Fichier : {name}': 'File: {name}', 'sans nom': 'unnamed', Fichier: 'File', '{type} (x {x}, y {y}) : {reason}': '{type} (x {x}, y {y}): {reason}',
    'Fichier non repris : un cadre porte son nom.': 'File not imported.' });
  assert.equal(report().text, 'File: unnamed');
  assert.match(report().report, /• File \(x 1, y 2\): File not imported\.$/u);
});

test('le contrôle voit ce que porte une fonction du serveur, jusqu’à sa valeur par défaut', () => {
  const keys = source => readTexts('server/x.mjs', source).calls.map(({ key }) => key).sort();
  assert.deepEqual(keys(`function pick(values, item, bounds, twice = 'Deux fois le même.') { if (!values) throw invalid(bounds); if (values.x) throw invalid(twice); return plainText(values, 80, item); }
    pick(a, 'Chaque choix', 'Donnez deux choix.'); throw spokenError('Trop long.');`),
  ['Chaque choix', 'Deux fois le même.', 'Donnez deux choix.', 'Trop long.']);
});

test('un regroupement par couleur nomme ses zones dans la langue de la page', async context => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: false, staticDir: null });
  context.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Noa Responsable');
  const objects = ['#aabbcc', '#aabbcc', '#ffe39b', '#ffe39b'].map((color, index) => ({ id: randomUUID(), type: 'sticky', x: index * 200, y: 0, w: 150, h: 100, text: 'Idée', color }));
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Idées', objects } });
  const path = `/api/boards/${imported.data.board.id}`;
  const { draftScope } = (await request(app.url, path, { cookie: owner.cookie })).data;
  const titles = async (language, noteIds = objects.map(({ id }) => id)) => {
    const { data } = await request(app.url, `${path}/note-color-clusters/preview`, { cookie: owner.cookie, method: 'POST', body: { draftScope, requestId: randomUUID(), noteIds, titles: null },
      headers: { Origin: app.url, 'X-Canevif-Account': owner.id, ...(language && { 'X-Canevif-Language': language }) } });
    return data.groups?.map(({ frame }) => frame.text) ?? data.preview?.groups.map(({ frame }) => frame.text) ?? data;
  };
  assert.deepEqual(await titles(), ['Groupe 1', 'Groupe 2']);
  assert.deepEqual(await titles('en'), ['Group 1', 'Group 2']);
});

test('un regroupement par mots-clés, joué dans un autre fil, garde la langue de chaque demande', async t => {
  const executor = createNoteKeywordExecutor();
  t.after(() => executor.close());
  const notes = ['Prix', 'Livraison'].map((text, index) => ({ id: `n${index}`, type: 'sticky', x: 0, y: 0, w: 110, h: 80, text }));
  const titles = language => withPageLanguage(language, () => executor.plan(notes, { requestId: `langue-${language}` }))
    .then(plan => plan.groups.map(({ frame }) => frame.text));
  const [english, french, unknown] = await Promise.all(['en', 'fr', '__proto__'].map(titles));
  assert.deepEqual([english, french, unknown], [['No shared keyword'], ['Aucun mot-clé commun'], ['Aucun mot-clé commun']]);
});
