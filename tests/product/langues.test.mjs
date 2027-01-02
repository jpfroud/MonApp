import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { languageFaults, pendingFaults, readTexts } from '../../scripts/texts.mjs';
import { fallbackLanguage, fallbackLanguageCookie } from '../../server/language.mjs';
import { phrase, spoken, spokenReason } from '../../server/phrase.mjs';
import { nameText, RequestError } from '../../server/validation.mjs';
import { french, pickLanguage, readCookie, readsFromRight, regionalLocale } from '../../src/i18n/choose.ts';
import { startServer, request, temporaryDatabase } from './support.mjs';
import { contextKey, installTexts, locale, plural, pluralKey, serverText, t, tc } from '../../src/i18n/text.ts';

const install = (language, ...catalogues) => installTexts({ language, locale: language === 'fr' ? 'fr-FR' : language, catalogues });
afterEach(() => install('fr'));

test('le français s’affiche tel qu’il est écrit, sans catalogue', () => {
  assert.equal(t('Mot de passe oublié\u202f?'), 'Mot de passe oublié\u202f?');
  assert.equal(t('Tableau « {name} »', { name: '{name}' }), 'Tableau « {name} »');
  assert.deepEqual([0, 1, 2].map(count => plural(count, '{count} objet', '{count} objets', { count })), ['0 objet', '1 objet', '2 objets']);
  assert.equal(tc('verbe', 'Copie'), 'Copie');
  assert.equal(locale, 'fr-FR');
});

test('une traduction place les trous où elle veut ; sans traduction, la phrase reste en français', () => {
  install('en', { 'Mot de passe oublié ?': 'Forgot your password?', '{who} suit {what}': '{what} is followed by {who}', [contextKey('verbe', 'Copie')]: 'Copies', Copie: 'Copy' });
  assert.equal(t('Mot de passe oublié\u202f?'), 'Forgot your password?');
  assert.equal(t('{who} suit {what}', { who: 'Ana', what: 'Léo' }), 'Léo is followed by Ana');
  assert.deepEqual([t('Copie'), tc('verbe', 'Copie'), t('Fermer')], ['Copy', 'Copies', 'Fermer']);
});

test('chaque langue choisit parmi ses propres pluriels', () => {
  const key = pluralKey('{count} objet', '{count} objets');
  install('en', { [key]: { one: '{count} object', other: '{count} objects' } });
  assert.deepEqual([0, 1, 2].map(count => plural(count, '{count} objet', '{count} objets', { count })), ['0 objects', '1 object', '2 objects']);
  install('pl', { [key]: { one: '{count} obiekt', few: '{count} obiekty', many: '{count} obiektów', other: '{count} obiektu' } });
  assert.deepEqual([1, 3, 5].map(count => plural(count, '{count} objet', '{count} objets', { count })), ['1 obiekt', '3 obiekty', '5 obiektów']);
});

test('zéro ne prend jamais une phrase qui écrit « 1 » en toutes lettres', () => {
  installTexts({ language: 'fr', locale: 'fr-FR', catalogues: [] });
  assert.equal(plural(0, '1 tableau', '{count} tableaux', { count: 0 }), '0 tableaux');
  assert.equal(plural(0, '{count} membre', '{count} membres', { count: 0 }), '0 membre');
  assert.equal(plural(1, '1 tableau', '{count} tableaux', { count: 1 }), '1 tableau');
});

test('un message du serveur se traduit par son modèle, et une page d’avant lit toujours sa phrase', () => {
  const refusal = (() => { try { nameText('', phrase('Le nom'), 100); } catch (error) { return error; } })();
  const sent = JSON.parse(JSON.stringify({ code: refusal.code, ...spoken(refusal.spoken) }));
  assert.equal(sent.message, 'Le nom doit contenir entre 1 et 100 caractères.');
  assert.equal(refusal.message, sent.message);
  assert.deepEqual(sent.phrase, { template: '{label} doit contenir entre 1 et {max} caractères.', values: { label: { template: 'Le nom', values: {} }, max: 100 } });
  install('en', { '{label} doit contenir entre 1 et {max} caractères.': '{label} must be between 1 and {max} characters long.', 'Le nom': 'The name', 'Ressource introuvable.': 'Not found.' });
  assert.equal(serverText(sent), 'The name must be between 1 and 100 characters long.');
  // Serveur d’avant les langues, ou phrase sans trou.
  assert.deepEqual(spoken(new RequestError(404, 'not_found', 'Ressource introuvable.').spoken), { message: 'Ressource introuvable.' });
  assert.equal(serverText({ message: 'Ressource introuvable.' }), 'Not found.');
  assert.equal(serverText({ message: 'Phrase inconnue.' }), 'Phrase inconnue.');
  assert.equal(serverText({ code: 'x' }), undefined);
});

test('la langue vient du choix, puis du navigateur, puis de l’exploitation', () => {
  const done = { code: 'de', name: 'Deutsch', locale: 'de-DE' };
  const partial = { code: 'en', name: 'English', locale: 'en-GB', unfinished: { label: 'in progress', notice: '…' } };
  const offered = [french, done, partial];
  const code = options => pickLanguage({ preferred: [], offered, ...options }).code;
  assert.equal(code({}), 'en', 'sans langue connue, l’anglais');
  assert.equal(code({ preferred: ['es-ES', 'de-AT', 'fr'] }), 'de');
  assert.equal(code({ preferred: ['fr-CA', 'de'] }), 'fr');
  assert.equal(code({ preferred: ['en-US', 'de'] }), 'de', 'une langue inachevée n’est jamais prise d’office');
  assert.equal(code({ preferred: ['es'] }), 'en');
  assert.equal(code({ preferred: ['es'], offered: [french, done] }), 'fr', 'sans anglais livré');
  assert.equal(code({ preferred: ['de'], chosen: 'en' }), 'en');
  assert.equal(code({ preferred: ['es'], fallback: 'fr' }), 'fr', 'l’exploitation prime');
  assert.equal(code({ preferred: ['es'], chosen: 'fr', fallback: 'en' }), 'fr', 'un choix enregistré aussi');
  assert.equal(code({ chosen: 'xx', fallback: 'yy' }), 'en');
  assert.equal(regionalLocale(partial, ['en-US', 'fr-FR']), 'en-US');
  assert.equal(regionalLocale(partial, ['fr-FR', 'fr', 'en-US', 'en']), 'en-GB');
  assert.equal(regionalLocale(partial, ['en']), 'en-GB');
  assert.equal(regionalLocale(french, ['fr-CA']), 'fr-FR');
  assert.equal(readCookie('a=1; canevif_language=en', 'canevif_language'), 'en');
});

test('le repli de l’exploitation est un code de langue', () => {
  assert.equal(fallbackLanguage({}), undefined);
  assert.equal(fallbackLanguage({ CANEVIF_DEFAULT_LANGUAGE: 'en' }), 'en');
  assert.throws(() => fallbackLanguage({ CANEVIF_DEFAULT_LANGUAGE: 'en; Path=/' }), /CANEVIF_DEFAULT_LANGUAGE/u);
  assert.match(fallbackLanguageCookie(undefined, false), /^canevif_fallback_language=; Path=\/; Max-Age=0;/u);
  assert.match(fallbackLanguageCookie('en', true), /^canevif_fallback_language=en; .*; Secure$/u);
});

test('le contrôle voit un texte écrit en dur, et rien d’autre', () => {
  const found = source => readTexts('src/x.tsx', source).hard.map(({ text }) => text.trim());
  assert.deepEqual(found('const a = <button className="button a b" title="Fermer" type="button">Valider</button>;'), ['Fermer', 'Valider']);
  assert.deepEqual(found('const a = `${count} objets restent`; const b = "l’accès";'), ['{count} objets restent', 'l’accès']);
  assert.deepEqual(found('if (event.key === "Escape" || mode === "Lecture") go("a-b", "content-type");'), []);
  assert.deepEqual(found('const a = <p aria-label={t("Fermer")}>{t("Valider")} · 3 px</p>;'), []);
  assert.deepEqual(found('// hors traduction : nom de police\nconst a = "Écriture ronde";'), []);
  assert.equal(readTexts('src/x.tsx', 'const a = t(name);').faults.length, 1);
  const server = readTexts('server/x.mjs', 'throw new RequestError(400, "a", `Le nom ${name} est pris.`); throw invalid("Refusé."); console.error("Écriture");');
  assert.deepEqual([server.hard.map(({ text }) => text), server.calls.map(({ key }) => key)], [['Le nom {name} est pris.'], ['Refusé.']]);
});

test('le contrôle voit un fragment de deux mots et un refus porté par une fonction', () => {
  const found = source => readTexts('src/x.tsx', source).hard.map(({ text }) => text.trim());
  assert.deepEqual(found('const a = { target: "ce tableau" }; const b = `de ${email}`; const c = x.replace(", ", " à "); const d = "board-card open";'),
    ['ce tableau', 'de {email}', 'à']);
  const server = readTexts('server/x.mjs', `const refused = (code, text) => new RequestError(409, code, text); refused('a', 'Trop tard.');
    const reason = owner ? 'Vous êtes propriétaire.' : null; const state = { reason: 'policy' }; const other = { reason: 'Fermé ici.' };`);
  assert.deepEqual(server.calls.map(({ key }) => key), ['Trop tard.', 'Vous êtes propriétaire.', 'Fermé ici.']);
});

test('le contrôle voit le français sans accent, et laisse les noms techniques', () => {
  const found = source => readTexts('src/x.tsx', source).hard.map(({ text }) => text.trim());
  assert.deepEqual(found('const a = `${done} sur ${total}`; const b = `verrou ${level}`; const c = names.join(" et ");'), ['{done} sur {total}', 'verrou {level}', 'et']);
  assert.deepEqual(found('const a = <Tile name="Salons" href="/salons"/>; const b = <button name="Salons" data-tooltip="Cliquer pour renommer"/>;'), ['Salons', 'Cliquer pour renommer']);
  assert.deepEqual(found('const a = count(total, "objet", "objets"); const b = `${n} ${n < 2 ? "point" : "points"}`; const c = open ? "tous" : "fermés";'),
    ['objet', 'objets', 'point', 'points', 'tous', 'fermés']);
  assert.deepEqual(found('const a = <Section title="IA"/>; const b = `<text x="${x}">Bloc de code</text>`;'), ['IA', '<text x="{x}">Bloc de code</text>']);
  assert.deepEqual(found('const a = "12px system-ui, sans-serif"; const b = open ? "largeur" : "x"; const c = "tete|visage de profil"; const d = /le la les/u; go("espace");'), []);
});

test('une raison garde sa phrase française et son modèle', () => {
  assert.deepEqual(spokenReason('Fermé.'), { reason: 'Fermé.' });
  assert.deepEqual(spokenReason(phrase('Attend {name}.', { name: 'A' })), { reason: 'Attend A.', reasonPhrase: { template: 'Attend {name}.', values: { name: 'A' } } });
});

test('le contrôle refuse un manque, un trou différent, une forme absente et une phrase qui ne sert plus', () => {
  const calls = readTexts('src/x.ts', 't("Bonjour {name}", { name }); plural(n, "{n} objet", "{n} objets", { n });').calls.map(call => ({ ...call, path: 'src/x.ts' }));
  const faults = (texts, required = true) => languageFaults('en', [{ name: 'a.json', texts }], calls, { required });
  const objects = { '{n} objet | {n} objets': { one: 'One object', other: '{n} objects' } };
  assert.deepEqual(faults({ 'Bonjour {name}': 'Hello {name}', ...objects }), []);
  assert.match(faults(objects).join(), /manquante.*Bonjour/u);
  assert.deepEqual(faults(objects, false), []);
  assert.match(faults({ 'Bonjour {name}': 'Hello {nom}', ...objects }).join(), /mêmes trous/u);
  assert.match(faults({ 'Bonjour {name}': 'Hello {name}', '{n} objet | {n} objets': { other: '{n} objects' } }).join(), /forme « one »/u);
  assert.match(faults({ 'Bonjour {name}': 'Hello {name}', ...objects, Vieux: 'Old' }).join(), /ne sert plus/u);
});

test('la liste des fichiers pas encore traduits ne peut que rétrécir', () => {
  const history = [{ a: 3, b: 5 }, { a: 4, b: 5 }];
  assert.deepEqual(pendingFaults({ a: 3, b: 5 }, history), []);
  assert.deepEqual(pendingFaults({ b: 1 }, history), []);
  assert.deepEqual(pendingFaults({ a: 3, renamed: 5 }, history), [], 'un fichier renommé garde sa place');
  assert.ok(pendingFaults({ a: 4, b: 1 }, history).length);
  assert.ok(pendingFaults({ a: 1, b: 1, c: 1 }, history).length);
});

test('le serveur donne le repli avec la page, et une phrase à trous avec sa réponse', async context => {
  const database = await temporaryDatabase();
  const staticDir = await mkdtemp(join(tmpdir(), 'canevif-page-'));
  await writeFile(join(staticDir, 'index.html'), '<!doctype html>');
  await writeFile(join(staticDir, 'page.css'), '');
  context.after(async () => { await database.close(); await rm(staticDir, { recursive: true, force: true }); });
  const before = process.env.CANEVIF_DEFAULT_LANGUAGE;
  const setting = value => { if (value === undefined) delete process.env.CANEVIF_DEFAULT_LANGUAGE; else process.env.CANEVIF_DEFAULT_LANGUAGE = value; };
  context.after(() => setting(before));
  const given = async language => {
    setting(language);
    const app = await startServer(database.path, { staticDir });
    try {
      const cookies = await Promise.all(['/', '/page.css'].map(async path => (await fetch(`${app.url}${path}`)).headers.get('set-cookie')));
      const refusal = await request(app.url, '/api/auth/register', { method: 'POST', body: { name: ' ', email: 'a@example.test', password: `Qa-${randomUUID()}` } });
      return { cookies, refusal };
    } finally { await app.close(); }
  };
  const chosen = await given('en');
  assert.match(chosen.cookies[0], /^canevif_fallback_language=en; Path=\/;/u);
  assert.equal(chosen.cookies[1], null);
  assert.equal(chosen.refusal.status, 400);
  assert.equal(chosen.refusal.data.error?.message ?? chosen.refusal.data.message, 'Le nom doit contenir entre 1 et 100 caractères.');
  install('en', { 'Le nom': 'The name', '{label} doit contenir entre 1 et {max} caractères.': '{label} must be between 1 and {max} characters long.' });
  assert.equal(serverText(chosen.refusal.data.error ?? chosen.refusal.data), 'The name must be between 1 and 100 characters long.');
  assert.deepEqual((await given()).cookies, [null, null]);
  await assert.rejects(given('../en'), /CANEVIF_DEFAULT_LANGUAGE/u);
});

test('a language with regions or scripts goes to the people who read it', () => {
  const offered = ['fr', 'en', 'pt', 'pt-BR', 'zh-Hans', 'zh-Hant', 'ar'].map(code => code === 'fr' ? french : { code, name: code, locale: code });
  const pick = (...preferred) => pickLanguage({ preferred, offered }).code;
  for (const [preferred, code] of [['pt-BR', 'pt-BR'], ['pt-PT', 'pt'], ['pt', 'pt'], ['zh-TW', 'zh-Hant'], ['zh-Hant-HK', 'zh-Hant'], ['zh-CN', 'zh-Hans'], ['zh', 'zh-Hans'], ['ar-EG', 'ar'], ['ja', 'en']]) assert.equal(pick(preferred), code, preferred);
  const only = [french, { code: 'pt-BR', name: '', locale: 'pt-BR' }];
  assert.equal(pickLanguage({ preferred: ['pt-PT'], offered: only }).code, 'pt-BR', 'close enough is better than English');
  assert.equal(regionalLocale({ code: 'zh-Hant', name: '', locale: 'zh-TW' }, ['zh-HK']), 'zh-HK');
  assert.deepEqual(['ar', 'he', 'fa', 'ur', 'en', 'zh-Hant'].map(readsFromRight), [true, true, true, true, false, false]);
});
