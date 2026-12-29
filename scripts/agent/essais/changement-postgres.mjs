// Changement d'image de PostgreSQL, puis retour, sur une installation jetable : rien ne se perd et chaque index de texte reste juste.
//   SITE=http://127.0.0.1:4173 SQL='docker compose -p essai exec -T postgres' MONTER='…' REVENIR='…' node scripts/agent/essais/changement-postgres.mjs
// SQL ouvre un terminal dans le conteneur de PostgreSQL ; MONTER et REVENIR changent de version et attendent qu'elle serve. Jamais sur de vraies données.
// MEME_POSTGRES=1 : l'image de PostgreSQL ne change pas entre les deux versions, seul Canevif change ; tout le reste est comparé de la même façon.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { request } from '../../../tests/product/support.mjs';

const { SITE: site, SQL: container, MONTER: forward, REVENIR: back, MEME_POSTGRES: same } = process.env;
const shell = (command, input = '') => execFileSync('bash', ['-c', command], { input, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const sql = (text, base = 'canevif') => shell(`${container} psql --no-psqlrc -v ON_ERROR_STOP=1 -qAt ${base}`, text);
const say = text => console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);
const ask = async (path, { account, ...options } = {}, status = 200) => {
  for (let turn = 0; ; turn++) {
    const answer = await request(site, path, { ...options, headers: { Origin: site, ...(account && { 'X-Canevif-Account': account }) } }).catch(error => ({ status: 0, data: error.message }));
    if (answer.status === status) return answer;
    if (turn === 60 || ![0, 429, 502, 503].includes(answer.status)) throw new Error(`${path} : ${answer.status} ${JSON.stringify(answer.data)}`);
    await pause(1000);
  }
};

// Des mots que les bibliothèques de tri rangent chacune à leur façon, et un caractère ajouté à Unicode après la version d'ICU de CentOS 9.
const words = ['zebre', 'Zèbre', 'éclair', 'Eclair', 'côte', 'coté', 'cote-part', 'cote part', 'œuvre', 'Ångström', 'straße', 'STRASSE', 'İstanbul', 'ışık', '東京', 'かな', 'Ελλάδα', 'Жук', 'שלום', 'سلام', '한국어', 'a_b', 'a-b', 'ab', 'A.B', '𞤀𞤁', '🙂 rire', '𑼄𑼅', 'mot­coupé'];
const marker = `repère${randomUUID().slice(0, 8)}`;
const notes = rank => Array.from({ length: 200 }, (_, index) => ({ id: randomUUID(), type: 'sticky', x: (index % 20) * 220, y: Math.floor(index / 20) * 220, w: 200, h: 200,
  text: `${words[index % words.length]} ${words[(index * 7 + rank) % words.length]} ${index === 0 ? marker : randomUUID().slice(0, 6)}` }));
const people = [], boards = [];
async function fill(count) {
  for (let index = 0; index < count; index++) {
    const credentials = { email: `${words[(people.length + index) % 6].normalize('NFD').replace(/[^a-z]/giu, '').toLowerCase()}-${randomUUID()}@example.test`, password: randomUUID() };
    const { data, cookie } = await ask('/api/auth/register', { method: 'POST', body: { name: words[people.length % words.length], ...credentials } }, 201);
    people.push({ ...credentials, id: data.user.id, cookie });
    const objects = notes(people.length);
    const { data: { board } } = await ask('/api/boards/import', { cookie, method: 'POST', body: { name: `${words[people.length % words.length]} ${people.length}`, objects } }, 201);
    boards.push({ id: board.id, owner: people.at(-1), texts: objects.map(({ text }) => text).sort() });
  }
}

/** Ce que Canevif dit : connexion, tableaux entiers, recherche. */
async function readable() {
  // Le témoin de session a changé de nom en 1.0.4 : chacun se reconnecte, comme une personne le ferait depuis une version plus ancienne.
  for (const person of people) person.cookie = (await ask('/api/auth/login', { method: 'POST', body: { email: person.email, password: person.password } })).cookie;
  for (const { id, owner: { cookie }, texts } of boards) assert.deepEqual((await ask(`/api/boards/${id}`, { cookie })).data.objects.map(({ text }) => text).sort(), texts);
  for (const { owner: { cookie } } of boards.slice(0, 3)) for (const query of [marker, 'zèbre', '東京', 'Straße']) {
    assert.ok((await ask('/api/search', { cookie, method: 'POST', body: { query } })).data.results.length > 0, query);
  }
  return `${people.length} connexions, ${boards.length} tableaux de 200 notes relus, recherche juste`;
}

/** Une empreinte par table, sans celles que le service tient à jour tout seul. */
const own = /^(?:cv_|sessions$)/u;
const print = () => Object.fromEntries(sql(sql(`SELECT format('SELECT %L, count(*), md5(coalesce(string_agg(t::text, E''\\n'' ORDER BY t::text COLLATE "C"), '''')) FROM public.%I t;', tablename, tablename) FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`))
  .split('\n').map(line => { const [name, count, digest] = line.split('|'); return [name, `${count} ${digest}`]; }).filter(([name]) => !own.test(name)));

/** Chaque index B-tree est relu en entier : ordre des clés sous la bibliothèque de tri en service, et chaque ligne de la table retrouvée. */
function indexes() {
  sql('CREATE EXTENSION IF NOT EXISTS amcheck');
  const checked = sql(`SELECT count(bt_index_parent_check(c.oid, true, true)), count(*) FILTER (WHERE EXISTS (SELECT 1 FROM unnest(i.indcollation::oid[]) o WHERE o <> 0))
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_am a ON a.oid = c.relam WHERE a.amname = 'btree' AND c.relpersistence <> 't' AND i.indisvalid`);
  sql('DROP EXTENSION amcheck');
  const orders = sql(`SELECT DISTINCT CASE WHEN l.collname = 'default' THEN (SELECT 'base ' || datcollate FROM pg_database WHERE datname = current_database()) ELSE l.collname END
    FROM pg_index i, unnest(i.indcollation::oid[]) o JOIN pg_collation l ON l.oid = o`).split('\n').sort();
  assert.deepEqual(orders, ['C', 'base C'].filter(order => orders.includes(order)), `classement d'index inattendu : ${orders}`);
  const [all, texts] = checked.split('|');
  assert.ok(Number(all) > 100 && Number(texts) > 50, checked);
  return `${all} index relus, dont ${texts} de texte, tous triés selon « C »`;
}
async function state(label) {
  const version = sql('SHOW server_version');
  say(`${label} — PostgreSQL ${version} : ${await readable()} ; ${indexes()}`);
  return version;
}
/** Aucun geste entre la photographie et le changement, sinon une écriture normale passerait pour une perte. */
async function change(label, command) {
  await pause(3000);
  const before = print(), began = Date.now();
  shell(command);
  await ask('/api/ready');
  const after = print();
  // Une étape de schéma peut ajouter des tables : neuves, elles sont vides, et aucune autre ne change.
  const added = Object.keys(after).filter(name => !(name in before));
  for (const name of added) assert.match(after[name], /^0 /u, name);
  assert.deepEqual(Object.fromEntries(Object.entries(after).filter(([name]) => !added.includes(name))), before);
  say(`${label} : ${Object.keys(after).length} tables identiques, ${Object.values(after).reduce((sum, line) => sum + Number(line.split(' ')[0]), 0)} lignes, en ${Math.round((Date.now() - began) / 1000)} s${added.length ? ` ; ajoutées, vides : ${added.join(', ')}` : ''}`);
}

await fill(6);
const former = await state('Avant');
await change('Mise à jour', forward);
const current = await state('Après');
(same ? assert.equal : assert.notEqual)(current, former);
assert.equal(sql(`SELECT count(*) FROM pg_collation WHERE collname = 'und-x-icu' AND collversion IS DISTINCT FROM pg_collation_actual_version(oid)`), '0');
await fill(3);
/** Un réglage que l’ancienne version ne connaît pas : il se retrouve tel quel après le retour et la remontée. */
const [keeperPerson] = people, { id: keeperId } = keeperPerson;
const { data: { organization } } = await ask('/api/organizations', { cookie: keeperPerson.cookie, method: 'POST', body: { name: 'Règles' } }, 201);
const rules = `/api/organizations/${organization.id}/member-rules`;
const readRules = () => ask(rules, { cookie: keeperPerson.cookie, account: keeperId }).then(({ data }) => data);
const chosen = { editorsInvite: false, membersCreateRooms: false };
/** À plusieurs pods, l’ancienne version s’éteint après l’arrivée de la nouvelle : elle répond 404 jusque-là. */
async function rulesServed() {
  for (let turn = 0; turn < 60 && (await request(site, rules, { cookie: keeperPerson.cookie, headers: { Origin: site, 'X-Canevif-Account': keeperId } }).catch(() => ({}))).status !== 200; turn++) await pause(1000);
}
await rulesServed();
await ask(rules, { cookie: keeperPerson.cookie, account: keeperId, method: 'PUT', body: { ...chosen, expectedRevision: 0 } });
await state('Écrit par la nouvelle');
await change('Retour', back);
assert.equal(await state('Revenu'), former);
await fill(1);
await state('Écrit après le retour');
await change('Nouvelle mise à jour', forward);
assert.equal(await state('Remonté'), current);
await rulesServed();
assert.partialDeepStrictEqual(JSON.parse(JSON.stringify(await readRules())), { rules: chosen });
say('Le réglage fait avant le retour est toujours là.');
