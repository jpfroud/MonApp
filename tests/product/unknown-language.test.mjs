// Une demande dont la langue est inconnue reçoit de l’anglais ; une page garde la phrase qu’elle traduit elle-même.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { answered, inEnglish } from '../../server/english.mjs';
import { askedLanguage } from '../../server/language.mjs';
import { named, phrase } from '../../server/phrase.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('la langue d’une demande : la page, puis le cookie, le navigateur, l’exploitation, et enfin l’anglais', () => {
  const asked = (headers, fallback) => askedLanguage({ headers }, fallback);
  assert.deepEqual(asked({ 'x-canevif-language': 'fr', 'accept-language': 'en' }), { language: 'fr', page: true });
  // Une page d’avant la 1.0.12, ou une demande qui omet sa langue : la page garde sa clé.
  for (const name of ['x-canevif-account', 'x-canevif-visit', 'sec-fetch-site']) assert.deepEqual(asked({ [name]: 'x', 'accept-language': 'de' }), { language: 'en', page: true });
  for (const [headers, fallback, language] of [[{}, undefined, 'en'], [{ 'accept-language': '*' }, undefined, 'en'], [{ 'accept-language': 'de-DE,de;q=0.9' }, undefined, 'en'],
    [{ 'accept-language': 'de-DE,de;q=0.9' }, 'fr', 'fr'], [{ 'accept-language': 'fr-CH, en;q=0.8' }, 'en', 'fr'], [{ 'accept-language': 'en;q=0.3, fr;q=0.7' }, undefined, 'fr'],
    [{ 'accept-language': 'en-US', cookie: 'a=1; canevif_language=fr' }, undefined, 'fr'], [{ cookie: 'canevif_language=xx' }, undefined, 'en'], [{}, 'de', 'en']]) {
    assert.deepEqual(asked(headers, fallback), { language, page: false }, JSON.stringify(headers));
  }
});

test('une phrase du serveur se dit en anglais, trous compris ; une page reçoit toujours sa clé', () => {
  const refusal = phrase('{label} doit contenir entre 1 et {max} caractères.', { label: named('Le nom'), max: 100 });
  assert.doesNotMatch(inEnglish(refusal), /doit|Le nom|\{/u);
  assert.match(inEnglish(refusal), /100/u);
  assert.equal(inEnglish('Une phrase sans traduction.'), 'Une phrase sans traduction.');
  assert.equal(answered('Ressource introuvable.', { language: 'en', page: true }).message, 'Ressource introuvable.');
  assert.equal(answered('Ressource introuvable.', { language: 'fr', page: false }).message, 'Ressource introuvable.');
  assert.notEqual(answered('Ressource introuvable.', { language: 'en', page: false }).message, 'Ressource introuvable.');
});

test('un programme qui appelle l’API sans dire sa langue lit de l’anglais, et un tableau créé ainsi aussi', async context => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: false, staticDir: null });
  context.after(async () => { await app.close(); await database.close(); });
  const said = async headers => (await (await fetch(`${app.url}/api/boards/${randomUUID()}`, { headers })).json()).message;
  const [unknown, french, page] = [await said({}), await said({ 'Accept-Language': 'fr-FR' }), await said({ 'X-Canevif-Language': 'en' })];
  assert.match(french, /[éèà’]|Connectez/u);
  assert.equal(page, french, 'la page traduit elle-même');
  assert.equal(unknown, inEnglish(french));
  assert.notEqual(unknown, french);

  const owner = await account(app.url, 'Noa Responsable');
  const { templates } = (await request(app.url, '/api/templates', { cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id } })).data;
  const list = async headers => (await (await fetch(`${app.url}/api/templates`, { headers: { Cookie: owner.cookie, 'X-Canevif-Account': owner.id, ...headers } })).json()).templates.map(({ name }) => name);
  assert.deepEqual(await list({ 'Accept-Language': 'fr' }), templates.map(({ name }) => name));
  assert.deepEqual(await list({}), await list({ 'X-Canevif-Language': 'en' }));
  assert.notDeepEqual(await list({}), templates.map(({ name }) => name));
});

test('les catalogues anglais partent avec le serveur', () => {
  const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  assert.match(read('Dockerfile'), /^COPY src\/i18n\/en \.\/src\/i18n\/en$/mu);
  assert.ok(readdirSync(new URL('../../src/i18n/en/', import.meta.url)).includes('server.json'));
  assert.match(read('.github/workflows/product.yml'), /^ +src\/i18n\/en\/\r?$/mu);
});

test('ce qui s’affiche avant la langue est en anglais, ou dans les deux langues', () => {
  const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  for (const path of ['index.html', 'embed.html', 'public/offline.html']) {
    const page = read(path), accents = /[àâçéèêîôûœ’]/iu;
    assert.match(page, /<html lang="en">/u, path);
    assert.doesNotMatch(/<title>(.*)<\/title>/u.exec(page)[1], accents, path);
    // Le français est marqué comme tel.
    assert.doesNotMatch(page.replace(/<!--[^]*?-->/gu, '').replace(/<(\w+) lang="fr">[^]*?<\/\1>/gu, '').replace(/content="[^"]*Le tableau blanc[^"]*"/u, ''), accents, path);
  }
  const manifest = JSON.parse(read('public/manifest.webmanifest'));
  assert.deepEqual([manifest.lang, manifest.description], ['en', 'A collaborative whiteboard for your workshops and projects.']);
});
