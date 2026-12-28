/**
 * Mesure des lectures d’une grande organisation sur une base produite par organization-fixture.mjs.
 *
 *   node scripts/load-organization.mjs --database /tmp/organisation [--only accueil,recherche] [--output rapport.json]
 *
 * Pour chaque lecture : sa durée, et le retard subi au même moment par une autre personne qui demande une réponse triviale
 * toutes les cinq millisecondes. La base reçoit des sessions d’essai : ne jamais viser une base réelle.
 */
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { Agent, request as httpRequest } from 'node:http';
import { availableParallelism, cpus, totalmem } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { beginTransaction, commitTransaction, openDatabase } from '../server/database.mjs';
import { fixtureDirectory, fixtureEmail, fixtureId } from './organization-fixture.mjs';

export const publicOrigin = 'https://127.0.0.1:4595';
export const scimToken = Buffer.alloc(32, 7).toString('base64url');
const sha256 = value => createHash('sha256').update(value).digest('hex');
export const machine = () => ({ node: process.version, cpu: cpus()[0]?.model, processeurs: availableParallelism(), memoireGio: Math.round(totalmem() / 1024 ** 3) });
export const percentile = (values, point) => {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted.length ? Math.round(sorted[Math.max(0, Math.ceil(sorted.length * point) - 1)] * 10) / 10 : null;
};

export async function startOrganizationServer(database, { authRateLimit = false, env = {}, podEnv } = {}) {
  const child = fork(fileURLToPath(new URL('./load-organization-server.mjs', import.meta.url)), { env: { ...process.env, NODE_NO_WARNINGS: '1' } });
  child.send({ database, authRateLimit, podEnv, env: {
    CANEVIF_PUBLIC_ORIGIN: publicOrigin, CANEVIF_OIDC_ISSUER: fixtureDirectory.oidcIssuer,
    CANEVIF_OIDC_CLIENT_ID: 'charge', CANEVIF_OIDC_CLIENT_SECRET: 'secret-de-charge-invente', CANEVIF_OIDC_AUTO_LOGIN: '1',
    CANEVIF_SCIM_DIRECTORY_ID: fixtureDirectory.id, CANEVIF_SCIM_ORGANIZATION_ID: fixtureId('espace', 0), CANEVIF_SCIM_TOKEN_SHA256: sha256(scimToken),
    CANEVIF_SCIM_TOKEN_EXPIRES_AT: new Date(Date.now() + 86_400_000).toISOString(), CANEVIF_SCIM_BIND_OIDC_SUBJECT: '1', ...env,
  } });
  const [ready] = await Promise.race([once(child, 'message'), once(child, 'exit').then(() => { throw new Error('Le serveur d’essai n’a pas démarré.'); })]);
  let sequence = 0;
  const ask = message => new Promise(resolve => {
    const id = ++sequence;
    const listen = answer => { if (answer.id === id) { child.off('message', listen); resolve(answer); } };
    child.on('message', listen);
    child.send({ id, ...message });
  });
  return { ...ready, ask, pid: child.pid, usage: () => ask({ kind: 'usage' }),
    async close() { const ended = once(child, 'exit'); child.send({ kind: 'close' }); await ended; } };
}

/** Ouvre des sessions d’essai directement dans la base. À faire avant de démarrer le serveur. */
export function openSessions(database, indexes) {
  const db = openDatabase(database);
  const now = Date.now();
  db.exec('PRAGMA foreign_keys = ON');
  beginTransaction(db, 'DEFERRED');
  const session = db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?) ON CONFLICT (token_hash) DO UPDATE SET expires_at = excluded.expires_at');
  const metadata = db.prepare("INSERT INTO session_metadata (token_hash, public_id, created_at, auth_method) VALUES (?, ?, ?, 'oidc') ON CONFLICT DO NOTHING");
  const actors = indexes.map(index => {
    const token = createHash('sha256').update(`session de charge ${index}`).digest('base64url');
    const id = fixtureId('compte', index);
    session.run(sha256(token), id, now + 86_400_000);
    metadata.run(sha256(token), sha256(`public ${index}`).slice(0, 32), now);
    return { index, id, cookie: `__Host-canevif_session=${token}` };
  });
  commitTransaction(db);
  db.close();
  return actors;
}

export function createClient(url) {
  const agent = new Agent({ keepAlive: true, maxSockets: 64 });
  const { hostname, port } = new URL(url);
  return {
    close: () => agent.destroy(),
    call(path, { actor, cookie = actor?.cookie, method = 'GET', body, headers = {}, scim = false } = {}) {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      return new Promise((resolve, reject) => {
        const started = performance.now();
        const outgoing = httpRequest({ agent, hostname, port, path, method, timeout: 120_000, headers: {
          Host: new URL(publicOrigin).host, ...(method !== 'GET' && !scim && { Origin: publicOrigin }), ...(cookie && { Cookie: cookie }),
          ...(actor && { 'X-Canevif-Account': actor.id }), ...(scim && { Authorization: `Bearer ${scimToken}` }),
          ...(payload && { 'Content-Type': scim ? 'application/scim+json' : 'application/json', 'Content-Length': Buffer.byteLength(payload) }), ...headers,
        } }, response => {
          const chunks = [];
          response.on('data', chunk => chunks.push(chunk));
          response.on('error', reject);
          response.on('end', () => {
            const raw = Buffer.concat(chunks);
            resolve({ status: response.statusCode, headers: response.headers, bytes: raw.length, ms: performance.now() - started,
              get data() { return raw.length ? JSON.parse(raw) : null; } });
          });
        });
        outgoing.on('error', reject);
        outgoing.on('timeout', () => outgoing.destroy(new Error(`${method} ${path} : délai dépassé`)));
        outgoing.end(payload);
      });
    },
  };
}

/** Une autre personne, qui demande une réponse triviale toutes les cinq millisecondes sur sa propre connexion. */
export function watchOthers(url) {
  const client = createClient(url);
  const delays = [];
  let running = true;
  const pending = new Set();
  const loop = (async () => {
    while (running) {
      const task = client.call('/api/health').then(({ ms }) => delays.push(ms)).finally(() => pending.delete(task));
      pending.add(task);
      await wait(5);
    }
    await Promise.all(pending);
  })();
  return { take: () => delays.splice(0), async stop() { running = false; await loop; client.close(); } };
}

/** Comptes représentatifs : l’habituel, celui qui a le plus de tableaux, et celui dont les tableaux sont les plus vieux. */
function chooseActors(database) {
  const db = openDatabase(database, { readOnly: true });
  const total = db.prepare('SELECT count(*) AS n FROM users').get().n;
  const indexes = new Map(Array.from({ length: total }, (_, index) => [fixtureId('compte', index), index]));
  const counts = db.prepare('SELECT user_id AS id, count(*) AS n FROM board_members GROUP BY user_id ORDER BY n').all();
  const chosen = { habituel: counts[Math.floor(counts.length / 2)], charge: counts.at(-1), leger: counts[0] };
  const organization = fixtureId('espace', 0);
  const owner = db.prepare("SELECT user_id AS id FROM organization_members WHERE organization_id = ? AND role = 'owner'").get(organization);
  const board = db.prepare(`SELECT b.id, b.owner_id AS ownerId FROM organization_boards o JOIN boards b ON b.id = o.board_id
    WHERE o.organization_id = ? AND o.space_id IS NOT NULL LIMIT 1`).get(organization);
  const sizes = Object.fromEntries(['users', 'boards', 'board_members', 'board_objects', 'organizations', 'organization_members', 'scim_groups', 'scim_group_members']
    .map(table => [table, db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n]));
  db.close();
  return { indexes, chosen, owner: indexes.get(owner.id), board, organization, sizes };
}

export async function measureReads(database, { only = [], repeats = 15 } = {}) {
  const { indexes, chosen, owner, board, organization, sizes } = chooseActors(database);
  const [habituel, charge, leger, responsable, auteur] = openSessions(database,
    [indexes.get(chosen.habituel.id), indexes.get(chosen.charge.id), indexes.get(chosen.leger.id), owner, indexes.get(board.ownerId)]);
  const server = await startOrganizationServer(database);
  const client = createClient(server.url);
  const others = watchOthers(server.url);
  const post = query => ({ method: 'POST', body: { query } });
  const lists = { habituel, charge, leger };
  const cases = [
    ...Object.entries(lists).map(([kind, actor]) => [`accueil · tableaux (${kind}, ${chosen[kind].n})`, '/api/boards', { actor }]),
    ['accueil · compte', '/api/auth/me', { actor: habituel }],
    ['accueil · espaces', '/api/organizations', { actor: habituel }],
    ['accueil · salons', `/api/organizations/${organization}/spaces`, { actor: responsable }],
    ['accueil · notifications', '/api/notifications', { actor: habituel }],
    ['accueil · miniature', async actor => `/api/boards/${(await client.call('/api/boards', { actor })).data.boards[0].id}/preview`, { actor: habituel }],
    ...Object.entries(lists).flatMap(([kind, actor]) => [['mot courant', 'projet'], ['mot absent', 'zzyzx'], ['deux mots courants', 'projet budget'], ['début de mot', 'réu']]
      .map(([label, query]) => [`recherche · ${label} (${kind})`, '/api/search', { actor, ...post(query) }])),
    ['tableau · ouverture', `/api/boards/${board.id}`, { actor: auteur }],
    ['Partager · choix d’une personne', `/api/boards/${board.id}/share/candidates`, { actor: auteur, ...post('cam') }],
    ['Partager · groupes', `/api/boards/${board.id}/group-grants`, { actor: auteur }],
    ['administration · vue', `/api/organizations/${organization}/overview`, { actor: responsable }],
    ['administration · membres', `/api/organizations/${organization}/members?details=1`, { actor: responsable }],
    ['administration · annuaire', `/api/organizations/${organization}/directory-groups`, { actor: responsable }],
    ['administration · groupes d’un salon', `/api/spaces/${fixtureId('salon', 0)}/group-grants`, { actor: responsable }],
    ['annuaire · première page', '/scim/v2/Users?startIndex=1&count=100', { scim: true }],
    ['annuaire · dernière page', `/scim/v2/Users?startIndex=${sizes.users - 99}&count=100`, { scim: true }],
    ['annuaire · une adresse', `/scim/v2/Users?filter=${encodeURIComponent(`userName eq "${fixtureEmail(sizes.users - 1)}"`)}`, { scim: true }],
    ['annuaire · un identifiant externe', `/scim/v2/Users?filter=${encodeURIComponent('externalId eq "sujet-17"')}`, { scim: true }],
    ['annuaire · groupes', '/scim/v2/Groups?startIndex=1&count=100', { scim: true }],
  ].filter(([label]) => !only.length || only.some(part => label.startsWith(part)));
  const results = [];
  try {
    await wait(300);
    const idle = others.take();
    for (const [label, target, options] of cases) {
      const path = typeof target === 'function' ? await target(options.actor) : target;
      const times = [];
      const suffered = [];
      let first;
      // La recherche accepte vingt demandes en dix secondes par personne : quatre recherches de cinq essais.
      const runs = path === '/api/search' ? Math.min(repeats, 5) : repeats;
      for (let run = 0; run < runs; run += 1) {
        await wait(12);
        others.take();
        const answer = await client.call(path, options);
        if (answer.status !== 200) throw new Error(`${label} : ${answer.status} ${JSON.stringify(answer.data)}`);
        await wait(6);
        suffered.push(Math.max(0, ...others.take()));
        times.push(answer.ms);
        first ??= answer;
        if (answer.ms > 3000 && run >= 2) break;
      }
      const result = { lecture: label, premiereMs: Math.round(times[0] * 10) / 10, medianeMs: percentile(times, 0.5), p95Ms: percentile(times, 0.95),
        autresMaxMs: percentile(suffered, 1), kio: Math.round(first.bytes / 102.4) / 10 };
      results.push(result);
      console.log(`${label.padEnd(48)} médiane ${String(result.medianeMs).padStart(8)}  p95 ${String(result.p95Ms).padStart(8)}  autres ${String(result.autresMaxMs).padStart(8)}  ${result.kio} Kio`);
    }
    const usage = await server.usage();
    return { date: new Date().toISOString(), machine: machine(), base: { ...sizes, mio: Math.round(statSync(database).size / 1024 ** 2) },
      demarrageMs: Math.round(server.startMs), reposAutresP95Ms: percentile(idle, 0.95), memoireMio: Math.round(usage.rssMiB), lectures: results };
  } finally {
    await others.stop();
    client.close();
    await server.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: {
    database: { type: 'string' }, only: { type: 'string', default: '' }, repeats: { type: 'string', default: '15' }, output: { type: 'string' },
  } });
  if (!values.database) throw new Error('--database est requis.');
  const report = await measureReads(values.database, { only: values.only.split(',').filter(Boolean), repeats: Number(values.repeats) });
  if (values.output) await writeFile(values.output, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ ...report, lectures: undefined }, null, 2));
}
