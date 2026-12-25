/** Retour de la onzième préversion à celle-ci (lot 80) : ce qu’elle aura écrit sous le nouveau nom se lit encore, et rien ne s’ignore en silence. */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { decodeBoardChart, encodeBoardChart } from '../../server/board-chart.mjs';
import { decodeBoardDocument, encodeBoardDocument } from '../../server/board-document.mjs';
import { nextSettingRefusal } from '../../server/former-name.mjs';
import { validateSyncedTableEditText } from '../../server/board-synced-copies.mjs';
import { isLargeTableText, isPortableTableText, lacksLargeSpaces, parseTableText, serializeTableText, validateTableEditText } from '../../server/table-text.mjs';
import { validateTableFieldCells } from '../../server/table-field-data.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const root = new URL('../../', import.meta.url);
const chart = { kind: 'bar', title: 'Ventes', series: '', unit: '', rows: [{ label: 'Nord', value: 2 }] };
const documentOf = text => ({ title: 'Compte rendu', blocks: [{ id: 'a', kind: 'paragraph', text }] });
/** Le même contenu, tel que la onzième préversion l’écrira. */
const renamed = text => text.replace(/^monapp-(table|chart|document)\/1\n/u, 'canevif/$1\n');
const cells = [['Nom', 'Port'], ['Amarre', 'Brest']];

test('un tableau, un graphique et un document au nouveau nom se lisent, et ce qui s’écrit garde l’ancien', () => {
  const [table, graph, page] = [serializeTableText(cells), encodeBoardChart(chart), encodeBoardDocument(documentOf('Bonjour'))];
  for (const text of [table, graph, page]) assert.match(text, /^monapp-/u);
  assert.deepEqual(parseTableText(renamed(table)), cells);
  assert.deepEqual(decodeBoardChart(renamed(graph)), chart);
  assert.deepEqual(decodeBoardDocument(renamed(page)), documentOf('Bonjour'));
  // Un nom n’en vaut pas un autre, et une forme inconnue reste refusée.
  assert.equal(decodeBoardChart(renamed(page)), null);
  for (const text of ['canevif/chart', 'canevif/chart/1\n', 'canevif-chart/1\n', 'canevif/chart\n ']) assert.equal(decodeBoardChart(text + graph.slice(graph.indexOf('\n') + 1)), null, text);
});

test('un document plein au nouveau nom se lit, alors que l’ancien début le ferait dépasser d’un caractère', () => {
  const blocks = Array.from({ length: 5 }, (_, index) => ({ id: `b${index}`, kind: 'paragraph', text: 'x'.repeat(1500) }));
  const full = { title: '', blocks };
  blocks[4].text += 'x'.repeat(8192 - renamed(encodeBoardDocument(full)).length);
  const text = `canevif/document\n${JSON.stringify(full)}`;
  assert.equal(text.length, 8192);
  assert.throws(() => encodeBoardDocument(full), /dépasse/u);
  assert.deepEqual(decodeBoardDocument(text), full);
});

test('les contrôles des tableaux valent pour les deux noms, grands tableaux compris', () => {
  const small = renamed(serializeTableText(cells));
  assert.ok(isPortableTableText(small));
  validateTableEditText(small);
  validateSyncedTableEditText(small, small);
  validateTableFieldCells(small, [{ kind: 'text' }, { kind: 'text' }]);
  const big = Array.from({ length: 40 }, () => ['a', 'b']);
  const spaced = serializeTableText(big, small);
  assert.ok(spaced.startsWith('canevif/table\n') && spaced.length === 8193);
  assert.ok(isLargeTableText(spaced) && isPortableTableText(spaced) && !lacksLargeSpaces(spaced));
  assert.ok(lacksLargeSpaces(spaced.trimEnd()));
  assert.deepEqual(parseTableText(spaced), big);
  assert.throws(() => validateTableEditText(spaced.trimEnd()), /recharger/u);
  assert.throws(() => validateTableEditText('canevif/table\n[['), /invalide/u);
});

test('sur un serveur, un tableau laissé par la onzième se lit, se cherche, se modifie, et ses jetons servent encore', { timeout: 30_000 }, async t => {
  const database = await temporaryDatabase();
  const previous = process.env.MONAPP_BOARD_NOTE_API;
  process.env.MONAPP_BOARD_NOTE_API = '1';
  let app;
  try { app = await startServer(database.path, { staticDir: null, secureCookies: false }); }
  finally { if (previous === undefined) delete process.env.MONAPP_BOARD_NOTE_API; else process.env.MONAPP_BOARD_NOTE_API = previous; }
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const owner = await account(app.url, 'Nour');
  const call = (path, options = {}) => request(app.url, path, { cookie: owner.cookie, ...options, headers: { 'X-MonApp-Account': owner.id, Origin: app.url, ...options.headers } });
  const place = { x: 0, y: 0, w: 400, h: 300 };
  const objects = [
    { id: 'grille', type: 'table', text: renamed(serializeTableText(cells)), ...place },
    { id: 'courbe', type: 'chart', text: renamed(encodeBoardChart(chart)), ...place },
    { id: 'page', type: 'document', text: renamed(encodeBoardDocument(documentOf('Phare allumé'))), ...place },
  ];
  // Un export de la onzième s’importe aussi : c’est le même contenu.
  const imported = await call('/api/boards/import', { method: 'POST', body: { name: 'Revenu', objects } });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  for (const [word, sourceId] of [['Brest', 'grille'], ['Nord', 'courbe'], ['Phare', 'page']]) {
    const { data } = await call('/api/search', { method: 'POST', body: { query: word } });
    assert.deepEqual(data.results.map(hit => [hit.sourceId, /canevif\/|\[\[|\{/u.test(hit.excerpt)]), [[sourceId, false]], word);
  }

  const live = connectBoard(app.url, id, owner.cookie);
  t.after(() => live.close());
  await live.open;
  const snapshot = await live.next(event => event.type === 'snapshot');
  const op = { id: randomUUID(), kind: 'update', objectId: 'grille', patch: { text: serializeTableText([cells[0], ['Amarre', 'Lorient']]) }, expectedText: objects[0].text };
  live.send({ type: 'op', draftScope: snapshot.draftScope, op });
  const answer = await live.next(event => ['ack', 'error', 'rejected'].includes(event.type) || event.op?.id === op.id);
  assert.notEqual(answer.type, 'error', JSON.stringify(answer));
  const { data } = await call('/api/search', { method: 'POST', body: { query: 'Lorient' } });
  assert.deepEqual(data.results.map(hit => hit.sourceId), ['grille']);

  // Un onglet de la onzième resté ouvert nomme son compte autrement : rien ne se fait au nom de la personne connectée depuis.
  for (const [path, method, body] of [[`/api/boards/${id}`, 'PATCH', { name: 'Pris' }], [`/api/boards/${id}`, 'DELETE'], ['/api/boards', 'GET']]) {
    const refused = await request(app.url, path, { cookie: owner.cookie, method, body, headers: { Origin: app.url, 'X-Canevif-Account': randomUUID() } });
    assert.deepEqual([refused.status, refused.data.code], [409, 'page_outdated'], `${method} ${path}`);
  }
  assert.equal((await call(`/api/boards/${id}`)).data.board.name, 'Revenu');

  // La base ne garde que l’empreinte d’un jeton : celle d’un jeton au nouveau nom remplace ici celle d’un ancien.
  const swap = (table, token) => {
    const sql = new DatabaseSync(database.path);
    const digest = text => createHash('sha256').update(text).digest('hex');
    const next = token.replace(/^monapp_/u, 'canevif_');
    try { assert.equal(sql.prepare(`UPDATE ${table} SET digest = ? WHERE digest = ?`).run(digest(next), digest(token)).changes, 1); } finally { sql.close(); }
    return next;
  };
  const reading = await call(`/api/boards/${id}/read-grants`, { method: 'POST', body: { label: 'Suivi', lifetime: '1h' } });
  const read = token => fetch(`${app.url}/api/v1/boards/${id}`, { headers: { Authorization: `Bearer ${token}` } }).then(({ status }) => status);
  const readToken = swap('board_read_grants', reading.data.token);
  assert.deepEqual([await read(readToken), await read(reading.data.token), await read(`canevif_read_${randomBytes(32).toString('base64url')}`)], [200, 401, 401]);
  for (const scope of [undefined, 'manage-created']) {
    const writing = await call(`/api/boards/${id}/note-grants`, { method: 'POST', body: { label: 'Relevé', lifetime: '1h', ...(scope && { scope }) } });
    assert.match(writing.data.token, scope ? /^monapp_note_manage_/u : /^monapp_note_/u);
    const write = token => fetch(`${app.url}/api/v1/boards/${id}/sticky-notes`, { method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify({ text: 'Relevé', x: 0, y: 0 }) }).then(({ status }) => status);
    const token = swap('board_note_grants', writing.data.token);
    assert.deepEqual([await write(token), await write(writing.data.token), await write(readToken)], [201, 401, 401]);
  }
});

test('un réglage au nouveau nom arrête chaque programme, avec le nom attendu et sans sa valeur', () => {
  const secret = randomUUID();
  const refusal = nextSettingRefusal({ CANEVIF_PASSWORD_REGISTRATION: '0', CANEVIF_OIDC_CLIENT_SECRET: secret, CANEVIF_NON_LUS_IA: '  CANEVIF_AI_LABEL AUTRE ' });
  for (const name of ['PASSWORD_REGISTRATION', 'OIDC_CLIENT_SECRET', 'AI_LABEL']) assert.ok(refusal.includes(`CANEVIF_${name} → MONAPP_${name}`), name);
  assert.ok(!refusal.includes(secret) && !refusal.includes('AUTRE'));
  // Les noms déjà à Canevif, et ceux que Kubernetes donne pour son service, ne gênent pas.
  assert.equal(nextSettingRefusal({ MONAPP_DB: 'x', CANEVIF_PORT: 'tcp://192.0.2.1:4173', CANEVIF_SERVICE_HOST: '192.0.2.1', CANEVIF_IMAGE: 'x', CANEVIF_PROJET: 'x', CANEVIF_NON_LUS: ' ' }), undefined);

  for (const args of [['server/index.mjs'], ['--import', './scripts/container-storage.mjs', 'server/index.mjs'], ['server/postgres/manage.mjs', 'migrate'], ['server/manage-accounts.mjs'],
    ['server/ai/check.mjs'], ['scripts/prepare-organization-sso.mjs'], ['scripts/monapp-mcp.mjs']]) {
    const run = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 20_000, input: '', env: { PATH: process.env.PATH, CANEVIF_POSTGRES_OWNER: secret } });
    assert.equal(run.status, 1, `${args.join(' ')} ${run.stderr}`);
    assert.match(run.stderr, /CANEVIF_POSTGRES_OWNER → MONAPP_POSTGRES_OWNER/u, args.join(' '));
    assert.ok(!(run.stdout + run.stderr).includes(secret));
  }
});

test('aucun réglage de l’exploitation ne manque à la liste, et Compose signale ceux qu’il ne transmet pas', () => {
  const files = execFileSync('git', ['ls-files', 'server', 'kubernetes', 'compose*.yaml', 'scripts/container-*.mjs', 'scripts/monapp-mcp*.mjs', 'scripts/board-call-relay*.mjs', 'scripts/prepare-organization-sso.mjs'],
    { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(path => path !== 'server/former-name.mjs' && /\.(?:mjs|ya?ml|sh)$/u.test(path));
  const names = new Set(files.flatMap(path => readFileSync(new URL(path, root), 'utf8').match(/(?<![A-Z_])MONAPP_[A-Z0-9_]*[A-Z0-9]\b(?!_)/gu) ?? []));
  names.delete('MONAPP_AI');
  assert.ok(names.size > 60, String(names.size));
  for (const name of names) assert.ok(nextSettingRefusal({ [name.replace('MONAPP', 'CANEVIF')]: '' }), name);
  for (const path of files.filter(name => name.startsWith('compose'))) {
    const text = readFileSync(new URL(path, root), 'utf8');
    for (const [, name] of text.matchAll(/\$\{MONAPP_([A-Z0-9_]+)/gu)) assert.ok(text.includes(`\${CANEVIF_${name}+CANEVIF_${name}}`), `${path} : ${name}`);
  }
});
