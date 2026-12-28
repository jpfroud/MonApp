/** Passage des versions `aa058e7` et `4b48470` au nouveau nom : ce qu’elles ont écrit se lit encore, et rien ne s’ignore en silence. */
import { createVisitorLinkKey } from '../../server/visitor-link-key.mjs';
import { audienceSessionHash } from '../../server/activity-audience.mjs';
import { createProcessKeys } from '../../server/process-keys.mjs';
import { connectorStepDigest } from '../../server/connector-step-receipts.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';
import { refuseFormerInstallation } from '../../server/former-installation.mjs';
import { invitationId } from '../../server/board-invitees.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { decodeBoardChart, encodeBoardChart } from '../../server/board-chart.mjs';
import { decodeBoardDocument, encodeBoardDocument } from '../../server/board-document.mjs';
import { formerCookies, formerSettingRefusal, sealedName } from '../../server/former-name.mjs';
import { validateSyncedTableEditText } from '../../server/board-synced-copies.mjs';
import { isLargeTableText, isPortableTableText, lacksLargeSpaces, parseTableText, serializeTableText, validateTableEditText } from '../../server/table-text.mjs';
import { validateTableFieldCells } from '../../server/table-field-data.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const root = new URL('../../', import.meta.url);
const chart = { kind: 'bar', title: 'Ventes', series: '', unit: '', rows: [{ label: 'Nord', value: 2 }] };
const documentOf = text => ({ title: 'Compte rendu', blocks: [{ id: 'a', kind: 'paragraph', text }] });
/** Le même contenu, tel que l’ancienne version l’écrivait. */
const former = text => text.replace(/^canevif\/(table|chart|document)\n/u, 'monapp-$1/1\n');
const cells = [['Nom', 'Port'], ['Amarre', 'Brest']];

test('un tableau, un graphique et un document au nouveau nom s’écrivent, et l’ancien se lit', () => {
  const [table, graph, page] = [serializeTableText(cells), encodeBoardChart(chart), encodeBoardDocument(documentOf('Bonjour'))];
  for (const text of [table, graph, page]) assert.match(text, /^canevif\//u);
  assert.deepEqual(parseTableText(former(table)), cells);
  assert.deepEqual(decodeBoardChart(former(graph)), chart);
  assert.deepEqual(decodeBoardDocument(former(page)), documentOf('Bonjour'));
  // Un nom n’en vaut pas un autre, et une forme inconnue reste refusée.
  assert.equal(decodeBoardChart(former(page)), null);
  for (const text of ['monapp-chart/1', 'monapp-chart/2\n', 'monapp/chart\n', 'monapp-chart/1\n ', 'canevif/chart/1\n']) assert.equal(decodeBoardChart(text + graph.slice(graph.indexOf('\n') + 1)), null, text);
});

test('un document plein à l’ancien nom se lit, et se récrit sans dépasser', () => {
  const blocks = Array.from({ length: 5 }, (_, index) => ({ id: `b${index}`, kind: 'paragraph', text: 'x'.repeat(1500) }));
  const full = { title: '', blocks };
  blocks[4].text += 'x'.repeat(8192 - former(encodeBoardDocument(full)).length);
  const text = former(encodeBoardDocument(full));
  assert.equal(text.length, 8192);
  assert.deepEqual(decodeBoardDocument(text), full);
});

test('les contrôles des tableaux valent pour les deux noms, grands tableaux compris', () => {
  const small = former(serializeTableText(cells));
  assert.ok(isPortableTableText(small));
  validateTableEditText(small);
  validateSyncedTableEditText(small, small);
  validateTableFieldCells(small, [{ kind: 'text' }, { kind: 'text' }]);
  const big = Array.from({ length: 40 }, () => ['a', 'b']);
  const spaced = serializeTableText(big, small);
  assert.ok(spaced.startsWith('monapp-table/1\n') && spaced.length === 8193, spaced.slice(0, 20));
  assert.ok(isLargeTableText(spaced) && isPortableTableText(spaced) && !lacksLargeSpaces(spaced));
  assert.ok(lacksLargeSpaces(spaced.trimEnd()));
  assert.deepEqual(parseTableText(spaced), big);
  assert.throws(() => validateTableEditText(spaced.trimEnd()), /recharger/u);
  assert.throws(() => validateTableEditText('monapp-table/1\n[['), /invalide/u);
});

test('sur un serveur, un tableau laissé par la dixième se lit, se cherche, se modifie, et ses jetons servent encore', { timeout: 30_000 }, async t => {
  const database = await temporaryDatabase();
  const previous = process.env.CANEVIF_BOARD_NOTE_API;
  process.env.CANEVIF_BOARD_NOTE_API = '1';
  let app;
  try { app = await startServer(database.path, { staticDir: null, secureCookies: false }); }
  finally { if (previous === undefined) delete process.env.CANEVIF_BOARD_NOTE_API; else process.env.CANEVIF_BOARD_NOTE_API = previous; }
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const owner = await account(app.url, 'Nour');
  const call = (path, options = {}) => request(app.url, path, { cookie: owner.cookie, ...options, headers: { 'X-Canevif-Account': owner.id, Origin: app.url, ...options.headers } });
  const place = { x: 0, y: 0, w: 400, h: 300 };
  const objects = [
    { id: 'grille', type: 'table', text: former(serializeTableText(cells)), ...place },
    { id: 'courbe', type: 'chart', text: former(encodeBoardChart(chart)), ...place },
    { id: 'page', type: 'document', text: former(encodeBoardDocument(documentOf('Phare allumé'))), ...place },
  ];
  // Un export de la dixième s’importe aussi : c’est le même contenu.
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

  // Un onglet de la dixième resté ouvert nomme son compte autrement : rien ne se fait au nom de la personne connectée depuis.
  for (const [path, method, body] of [[`/api/boards/${id}`, 'PATCH', { name: 'Pris' }], [`/api/boards/${id}`, 'DELETE'], ['/api/boards', 'GET']]) {
    const refused = await request(app.url, path, { cookie: owner.cookie, method, body, headers: { Origin: app.url, 'X-MonApp-Account': randomUUID() } });
    assert.deepEqual([refused.status, refused.data.code], [409, 'page_outdated'], `${method} ${path}`);
  }
  assert.equal((await call(`/api/boards/${id}`)).data.board.name, 'Revenu');

  // La base ne garde que l’empreinte d’un jeton : celle d’un jeton à l’ancien nom remplace ici celle d’un nouveau.
  const swap = (table, token) => {
    const sql = new DatabaseSync(database.path);
    const digest = text => createHash('sha256').update(text).digest('hex');
    const next = token.replace(/^canevif_/u, 'monapp_');
    try { assert.equal(sql.prepare(`UPDATE ${table} SET digest = ? WHERE digest = ?`).run(digest(next), digest(token)).changes, 1); } finally { sql.close(); }
    return next;
  };
  const reading = await call(`/api/boards/${id}/read-grants`, { method: 'POST', body: { label: 'Suivi', lifetime: '1h' } });
  const read = token => fetch(`${app.url}/api/v1/boards/${id}`, { headers: { Authorization: `Bearer ${token}` } }).then(({ status }) => status);
  const readToken = swap('board_read_grants', reading.data.token);
  assert.deepEqual([await read(readToken), await read(reading.data.token), await read(`monapp_read_${randomBytes(32).toString('base64url')}`)], [200, 401, 401]);
  for (const scope of [undefined, 'manage-created']) {
    const writing = await call(`/api/boards/${id}/note-grants`, { method: 'POST', body: { label: 'Relevé', lifetime: '1h', ...(scope && { scope }) } });
    assert.match(writing.data.token, scope ? /^canevif_note_manage_/u : /^canevif_note_/u);
    const write = token => fetch(`${app.url}/api/v1/boards/${id}/sticky-notes`, { method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify({ text: 'Relevé', x: 0, y: 0 }) }).then(({ status }) => status);
    const token = swap('board_note_grants', writing.data.token);
    assert.deepEqual([await write(token), await write(writing.data.token), await write(readToken)], [201, 401, 401]);
  }
});

test('une ancienne page est refusée en direct, et ses témoins changent de nom sans rouvrir une session', { timeout: 30_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: false });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const owner = await account(app.url, 'Nour');
  const { data } = await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Quai' }, headers: { 'X-Canevif-Account': owner.id, Origin: app.url } });
  const old = connectBoard(app.url, data.board.id, owner.cookie, [['account', owner.id], ['tab', randomUUID()]]);
  await assert.rejects(old.open, /409/u);
  const current = connectBoard(app.url, data.board.id, owner.cookie, [['account', owner.id], ['tab', randomUUID()], ['page', 'canevif']]);
  t.after(() => current.close());
  await current.open;

  // Le même témoin sous l’ancien nom n’ouvre rien : on se reconnecte.
  const session = owner.cookie.replace(/^canevif_session=/u, 'monapp_session=');
  assert.notEqual(session, owner.cookie);
  const guest = randomBytes(32).toString('base64url');
  const seen = await fetch(`${app.url}/api/boards`, { headers: { Cookie: `${session}; __Host-monapp_visitor=${guest}` } });
  assert.equal(seen.status, 401);
  const given = seen.headers.getSetCookie();
  assert.ok(given.some(line => line.startsWith(`__Host-canevif_visitor=${guest}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=`)), given.join('\n'));
  for (const name of ['__Host-monapp_visitor', 'monapp_session']) assert.ok(given.some(line => line.startsWith(`${name}=; Path=/`) && line.endsWith('Max-Age=0')), name);
  // Jamais sur un fichier : un cache partagé donnerait le témoin d’une personne à une autre.
  assert.deepEqual((await fetch(`${app.url}/`, { headers: { Cookie: `__Host-monapp_visitor=${guest}` } })).headers.getSetCookie(), []);
});

test('un ancien témoin en double, mal formé ou à côté du nouveau ne donne rien', () => {
  const token = 'a'.repeat(43);
  assert.equal(formerCookies(undefined), undefined);
  assert.equal(formerCookies(`canevif_session=x; __Host-canevif_visitor=${token}; xmonapp_session=1`), undefined);
  assert.equal(formerCookies(`theme=x; __Host-monapp_activity=${token}`).cookie, `theme=x; __Host-monapp_activity=${token}; __Host-canevif_activity=${token}`);
  for (const header of [`__Host-monapp_visitor=${token}; __Host-monapp_visitor=${token}`, `__Host-monapp_visitor=${token}; __Host-canevif_visitor=${'b'.repeat(43)}`,
    '__Host-monapp_visitor=court', `__Host-monapp_visitor=${token}%0d%0a`]) {
    const { cookie, answers } = formerCookies(header);
    assert.equal(cookie, header);
    assert.deepEqual(answers, ['__Host-monapp_visitor=; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=0'], header);
  }
});

test('les empreintes et les clés dérivées sont celles d’avant : liens, invitations et rattachements restent valables', () => {
  // Valeurs calculées avec le code de la dixième préversion, sur des données inventées.
  const issuer = 'https://issuer.example.test', secret = { current: Buffer.alloc(32, 7), accepted: [], shared: true };
  assert.equal(sealedName, 'monapp');
  assert.deepEqual({
    invitation: invitationId('a'.repeat(64)),
    profil: organizationSsoProfileFingerprint({ publicOrigin: 'https://canevif.example.test', issuer, clientId: 'c' }),
    sujet: organizationSsoSubjectFingerprint(issuer, 'sujet'),
    etape: connectorStepDigest({ a: 1 }),
    participation: audienceSessionHash('x'.repeat(43)),
    commune: createProcessKeys(secret)('essai').toString('hex'),
    lien: createVisitorLinkKey(':memory:', secret).issue('11111111-2222-4333-8444-555555555555'),
  }, {
    invitation: 'dbfde14cd0e145ed35c46e6957dd3fe2',
    profil: '0fbea3e28ce2c95b82c21bdf874d9dff9ae162740e83be060b4b6097d8d6c0f9',
    sujet: 'fd93b926fa29abe5fe4efb985677f7a5f106beb69902b8897829dbf97fe3334b',
    etape: 'ceacad73dc1476737d002115037655dbe5de48915b7b2030db7b0c7d7ad2819d',
    participation: '56fdf8db4f9f70e511d1bb19611df48572628a53b311973d71c3bcb344e5077b',
    commune: 'ae671cc63413986de2977965b7aedaa9e02e5ede218e46cf70f7053df929543a',
    lien: 'c3S_ia-I8ZXsILoWk8PuAwYTIIyoxRp6sqk-8UZVBZc',
  });
});

test('un réglage à l’ancien nom arrête chaque programme, avec le nom attendu et sans sa valeur', () => {
  const secret = randomUUID();
  const refusal = formerSettingRefusal({ MONAPP_PASSWORD_REGISTRATION: '0', MONAPP_OIDC_CLIENT_SECRET: secret, CANEVIF_ANCIENS_IA: '  MONAPP_AI_LABEL AUTRE ' });
  for (const name of ['PASSWORD_REGISTRATION', 'OIDC_CLIENT_SECRET', 'AI_LABEL']) assert.ok(refusal.includes(`MONAPP_${name} → CANEVIF_${name}`), name);
  assert.ok(!refusal.includes(secret) && !refusal.includes('AUTRE'));
  // Ceux que Kubernetes donne pour l’ancien service, pendant le passage, ne gênent pas.
  assert.equal(formerSettingRefusal({ CANEVIF_DB: 'x', MONAPP_PORT: 'tcp://192.0.2.1:4173', MONAPP_SERVICE_HOST: '192.0.2.1', CANEVIF_ANCIENS: ' ' }), undefined);

  for (const args of [['server/index.mjs'], ['--import', './scripts/container-storage.mjs', 'server/index.mjs'], ['server/postgres/manage.mjs', 'migrate'], ['server/manage-accounts.mjs'],
    ['server/ai/check.mjs'], ['scripts/prepare-organization-sso.mjs'], ['scripts/canevif-mcp.mjs']]) {
    const run = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 20_000, input: '', env: { PATH: process.env.PATH, MONAPP_POSTGRES_OWNER: secret } });
    assert.equal(run.status, 1, `${args.join(' ')} ${run.stderr}`);
    assert.match(run.stderr, /MONAPP_POSTGRES_OWNER → CANEVIF_POSTGRES_OWNER/u, args.join(' '));
    assert.ok(!(run.stdout + run.stderr).includes(secret));
  }
});

test('Compose signale les anciens réglages qu’il ne transmet pas, et PowerShell connaît les mêmes noms', () => {
  const files = execFileSync('git', ['ls-files', 'compose*.yaml'], { cwd: root, encoding: 'utf8' }).trim().split('\n');
  let known = 0;
  for (const path of files) {
    const text = readFileSync(new URL(path, root), 'utf8');
    for (const [, name] of text.matchAll(/\$\{CANEVIF_([A-Z0-9_]+)(?=[:}?-])/gu)) {
      if (!formerSettingRefusal({ [`MONAPP_${name}`]: '' })) continue; // Un réglage qui a toujours porté ce nom.
      known += 1;
      assert.ok(text.includes(`\${MONAPP_${name}+MONAPP_${name}}`), `${path} : ${name}`);
    }
  }
  assert.ok(known > 10, String(known));
  const windows = readFileSync(new URL('scripts/windows/ancien-nom.ps1', root), 'utf8');
  for (const line of [`$ancienNom = '${sealedName}'`, "$ancienDossier = '/var/lib/monapp'", "'^(MONAPP|CANEVIF)_(.+)$'"]) assert.ok(windows.includes(line), line);
});

test('un pod refuse de servir à côté d’une installation à l’ancien nom, et une panne de noms ne passe pas pour une absence', async () => {
  const asked = [];
  const missing = async name => { asked.push(name); throw Object.assign(new Error('absent'), { code: 'ENOTFOUND' }); };
  await refuseFormerInstallation('projet', missing);
  assert.deepEqual(asked, ['monapp.projet.svc', 'monapp-postgres.projet.svc']);
  await assert.rejects(refuseFormerInstallation('projet', async name => name.startsWith('monapp-postgres') || missing(name)), /passage-ancien-nom\.sh/u);
  const muted = async () => { throw Object.assign(new Error('panne'), { code: 'EAI_AGAIN' }); };
  await assert.rejects(refuseFormerInstallation('projet', muted), /panne/u);
  // Le DNS extérieur ne répond pas, celui du cluster si : rien à craindre. Un service présent se voit toujours.
  await refuseFormerInstallation('projet', async name => name === 'kubernetes.default.svc' ? {} : muted());
  await assert.rejects(refuseFormerInstallation('projet', async name => name.endsWith('.projet.svc') || name === 'kubernetes.default.svc' ? {} : muted()), /encore dans ce projet/u);
  await refuseFormerInstallation('', () => assert.fail('hors d’un cluster, rien ne se demande'));
  // Le serveur aussi, pas seulement la préparation du schéma : à plusieurs pods, aucun pod n’attend son Job.
  assert.match(readFileSync(new URL('server/index.mjs', root), 'utf8'), /stopOnFormerSettings\(\);\s+try \{ await refuseFormerInstallation\(\)/u);
});

test('le passage garde le cluster choisi au départ, et lit les dossiers que la surcouche reprend', t => {
  const folder = mkdtempSync(join(tmpdir(), 'passage-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const name of ['surcouche', 'commun', 'bin']) mkdirSync(join(folder, name));
  writeFileSync(join(folder, 'surcouche/kustomization.yaml'), 'resources: [../commun]\n');
  writeFileSync(join(folder, 'commun/kustomization.yaml'), 'patches: [{ path: ferme.yaml }]\n');
  // Un kubectl imité : le contexte courant change après la première question.
  writeFileSync(join(folder, 'bin/kubectl'), `#!/bin/bash
echo "$*" >> ${folder}/appels
case "$*" in
  'config current-context') [ -e ${folder}/change ] && echo autre || echo choisi; touch ${folder}/change ;;
  kustomize*) printf 'metadata:\\n  namespace: projet\\n' ;;
  *--dry-run=client*) echo '{"kind":"List","items":[]}' ;;
esac
`, { mode: 0o755 });
  const play = () => spawnSync('bash', ['scripts/passage-ancien-nom.sh', 'verifier', join(folder, 'surcouche')], { cwd: root, encoding: 'utf8', env: { PATH: `${folder}/bin:${process.env.PATH}` } });
  writeFileSync(join(folder, 'commun/ferme.yaml'), 'metadata: { name: monapp }\n');
  const refused = play();
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /commun\/ferme\.yaml:1/u, refused.stdout + refused.stderr);
  for (const name of ['appels', 'change']) rmSync(join(folder, name));
  writeFileSync(join(folder, 'commun/ferme.yaml'), 'metadata: { name: canevif }\n');
  const seen = play();
  assert.match(seen.stdout, /Cluster : choisi/u);
  assert.match(seen.stderr, /aucune ancienne installation dans « projet »/u);
  const calls = readFileSync(join(folder, 'appels'), 'utf8').trim().split('\n').filter(line => !/^(config current-context|kustomize )/u.test(line));
  assert.ok(calls.length >= 3, calls.join('\n'));
  for (const line of calls) assert.ok(line.startsWith('--context choisi -n projet '), line);
});
