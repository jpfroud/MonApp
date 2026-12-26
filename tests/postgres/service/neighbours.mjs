/**
 * Ce que ressentent des personnes qui écrivent pendant que d’autres exportent, cherchent ou se connectent.
 *   CANEVIF_TEST_POSTGRES=DOSSIER node tests/postgres/service/neighbours.mjs [--seconds 8] [--logins 200] [--over 60]
 * Six tableaux de 5 000 objets, une personne par tableau y pose une note toutes les 50 ms. Le serveur tourne dans son propre processus,
 * les mots de passe d’essai sont tirés au sort. `ecriture` : délai jusqu’à l’accusé ; `boucle` : retard du fil principal, mesuré par une sonde HTTP.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';
import { connectBoard, request, startServer } from '../../product/support.mjs';
import { query, serviceBase } from './support.mjs';

if (process.send) {
  const { url } = await startServer(process.argv[2]);
  process.send(url);
} else {
  const option = (name, usual) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? usual : Number(process.argv[at + 1]); };
  const [seconds, logins, over] = [option('seconds', 8), option('logins', 200), option('over', 60)];
  const undo = [];
  try {
    const base = await serviceBase({ after: work => undo.unshift(work) });
    const server = fork(import.meta.filename, [base.address()], { env: { ...process.env, CANEVIF_POSTGRES_OWNER: base.owner } });
    undo.unshift(async () => { server.kill(); await once(server, 'exit'); });
    const [url] = await once(server, 'message');
    const password = randomBytes(18).toString('base64url');
    const enter = async (path, body) => {
      const { status, cookie, data } = await request(url, path, { method: 'POST', body });
      if (!cookie) throw new Error(`${path} : ${status} ${data?.code}`);
      return { ...data.user, cookie };
    };
    const register = name => enter('/api/auth/register', { name, email: `${randomUUID()}@example.test`, password });
    const call = async (person, path, method, body) => {
      const { status, data } = await request(url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id } });
      if (status >= 300 && status !== 429) throw new Error(`${path} : ${status} ${data?.code}`);
      return { status, data };
    };
    const writers = [];
    const people = [];
    for (let batch = 0; batch < logins; batch += 20) people.push(...await Promise.all(Array.from({ length: Math.min(20, logins - batch) }, (_, index) => register(`Personne ${batch + index}`))));
    for (let index = 0; index < 6; index++) {
      const owner = await register(`Auteur ${index}`);
      const { data: { board: { id } } } = await call(owner, '/api/boards', 'POST', { name: `Plan ${index}` });
      await query(base.name, `BEGIN; SET LOCAL session_replication_role = replica;
        INSERT INTO board_objects (board_id, id, payload, created_revision, deleted)
        SELECT '${id}', 'o' || n, json_build_object('id', 'o' || n, 'type', 'sticky', 'text', 'atelier budget ' || n, 'x', (n % 100) * 200, 'y', n / 100 * 200, 'w', 160, 'h', 160, 'fill', '#bde9e1')::text, 0, 0 FROM generate_series(1, 4900) n;
        INSERT INTO library_search_documents (board_id, kind, source_id) SELECT '${id}', 'object', 'o' || n FROM generate_series(1, 4900) n;
        INSERT INTO library_search_fts (rowid, body) SELECT document_id, cv_fts_tokens('atelier budget ' || substr(source_id, 2)) FROM library_search_documents WHERE board_id = '${id}' AND kind = 'object';
        INSERT INTO board_members (board_id, user_id, role) SELECT '${id}', id, 'editor' FROM users WHERE id <> '${owner.id}' ON CONFLICT DO NOTHING; COMMIT`);
      writers.push({ owner, id });
    }
    const { data: { results } } = await call(people[0], '/api/search', 'POST', { query: 'budget' });
    if (!results?.length) throw new Error('La recherche ne trouve rien : l’index est vide.');
    for (const writer of writers) {
      const live = connectBoard(url, writer.id, writer.owner.cookie);
      await live.open;
      writer.scope = (await live.next(({ type }) => type === 'snapshot')).draftScope;
      writer.live = live;
    }
    const rank = (list, share) => list.length ? Math.round(list.toSorted((left, right) => left - right)[Math.min(list.length - 1, Math.floor(list.length * share))]) : null;
    /** Mesure les écritures et une sonde pendant `length` secondes. */
    async function measure(name, length, disturb = async () => {}) {
      const [acks, probes, more] = [[], [], {}];
      const end = performance.now() + length * 1000;
      const running = () => performance.now() < end;
      const count = (key, value = 1) => { more[key] = (more[key] ?? 0) + value; };
      await Promise.all([
        ...writers.map(async ({ live, scope }) => {
          while (running()) {
            const op = { id: randomUUID(), kind: 'update', objectId: `o${1 + Math.floor(Math.random() * 4900)}`, patch: { x: Math.floor(Math.random() * 9000) } };
            const start = performance.now();
            live.send({ type: 'op', draftScope: scope, op });
            const answer = await live.next(message => message.op?.id === op.id || message.opId === op.id, 60_000);
            if (answer.type !== 'op') throw new Error(answer.code);
            acks.push(performance.now() - start);
            await pause(50);
          }
        }),
        (async () => { while (running()) { const start = performance.now(); await request(url, '/api/health'); probes.push(performance.now() - start); await pause(10); } })(),
        disturb(running, count),
      ]);
      console.log(JSON.stringify({ passage: name, ecritures: acks.length, ecriture: { p50: rank(acks, 0.5), p95: rank(acks, 0.95), max: rank(acks, 1) }, boucle: { p95: rank(probes, 0.95), max: rank(probes, 1) }, ...more }));
    }
    const loop = (count, work) => (running, note) => Promise.all(Array.from({ length: count }, async (_, index) => { while (running()) await work(people[index], index, note); }));
    await measure('calme', seconds);
    await measure('exports', seconds, loop(3, async (person, index, note) => { await call(person, `/api/boards/${writers[index].id}`); note('tableauxLus'); }));
    await measure('recherches', seconds, loop(12, async (person, index, note) => { note((await call(person, '/api/search', 'POST', { query: 'budget' })).status === 200 ? 'recherches' : 'refus'); await pause(300); }));
    const entries = [];
    await measure(`${logins} connexions en ${over} s`, over, async () => {
      await Promise.all(people.map(async (person, index) => {
        await pause(index / logins * over * 950);
        const start = performance.now();
        const { cookie } = await enter('/api/auth/login', { email: person.email, password });
        const back = { ...person, cookie };
        await Promise.all([call(back, '/api/auth/me'), call(back, '/api/boards')]);
        const live = connectBoard(url, writers[index % 6].id, cookie);
        await live.open;
        await live.next(({ type }) => type === 'snapshot', 60_000);
        entries.push(performance.now() - start);
        live.socket.terminate();
      }));
    });
    console.log(JSON.stringify({ entree: 'connexion, accueil et tableau ouvert', p50: rank(entries, 0.5), p95: rank(entries, 0.95), max: rank(entries, 1) }));
    for (const { live } of writers) live.socket.terminate();
  } finally { for (const work of undo) await work(); }
}
