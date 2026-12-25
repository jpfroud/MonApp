/** Ce qui touche un second tableau, ou l’annonce depuis un autre pod que le sien (lot 44, étape D6). */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { before, describe, test } from 'node:test';
import { serializeTableText } from '../../../server/table-text.mjs';
import { serve, holder, stored } from './pod-servers.mjs';
import { call as ask, member, ok as answered, person } from './pod-visits.mjs';
import { query, serviceBase } from './support.mjs';

const options = { timeout: 120_000 };
const settings = { CANEVIF_PUBLIC_ORIGIN: 'https://canevif.test', CANEVIF_SECURE_COOKIES: '1', CANEVIF_VISITOR_LINKS: '1' };
const call = (server, who, path, method = 'GET', body, headers) => ask(server, path, { ...who.access, method, body, headers: { ...who.access.headers, ...headers } });
const ok = async (...args) => (await answered(call(...args), 200)).data;
const made = async (...args) => (await answered(call(...args), 201)).data;
const label = { id: randomUUID(), name: 'Interne', color: 'blue', description: '', guidelineUrl: null };
const catalog = { labels: [label], defaultId: label.id };
const cells = value => serializeTableText([['Mois', 'Montant'], ['Janvier', String(value)]]);

async function pods(t, more) {
  const base = await serviceBase(t);
  const servers = await Promise.all(['pod-a', 'pod-b'].map(name => serve(t, base.address(), name, { ...settings, ...more })));
  const people = await Promise.all(['Aksel', 'Mila', 'Sara', 'Ana'].map(name => person(servers[0], name)));
  return { base, servers, people };
}
/** Une grille tenue par pod-a, sa copie liée dans un tableau tenu par pod-b. */
async function linked(t) {
  const { base, servers, people } = await pods(t);
  const [a, b] = servers;
  const [owner, editor, colleague, stranger] = people;
  const table = { id: randomUUID(), type: 'table', x: 0, y: 0, w: 480, h: 220, text: cells('1') };
  const source = (await made(a, owner, '/api/boards/import', 'POST', { name: 'Origine', objects: [table] })).board.id;
  const target = (await made(b, owner, '/api/boards', 'POST', { name: 'Copie' })).board.id;
  for (const [who, board, role] of [[editor, source, 'editor'], [editor, target, 'editor'], [colleague, target, 'editor']]) {
    const { token } = await made(board === source ? a : b, owner, `/api/boards/${board}/invite`, 'POST', { role });
    await ok(board === source ? a : b, who, '/api/invites/redeem', 'POST', { token });
  }
  const near = await member(a, source, owner.cookie);
  const far = await member(b, target, editor.cookie);
  assert.deepEqual([await holder(base, source), await holder(base, target)], ['pod-a', 'pod-b']);
  const copy = randomUUID();
  await made(b, owner, `/api/boards/${target}/synced-copies`, 'POST', { id: copy, sourceBoardId: source, sourceObjectId: table.id, draftScope: (await ok(b, owner, `/api/boards/${target}`)).draftScope, x: 0, y: 0 });
  const path = `/api/boards/${target}/synced-copies/${copy}?view=table`;
  const draft = async (text, id = randomUUID()) => {
    const { table: shown } = await ok(b, editor, path);
    return { id, draftScope: far.scope, expectedText: shown.text, expectedTableFields: shown.columnFields, text };
  };
  const edit = (server, who, body) => call(server, who, path, 'PATCH', body);
  const journal = () => query(base.name, 'SELECT board_id, operation_id, revision::int AS revision FROM board_operations ORDER BY revision');
  return { base, servers, owner, editor, colleague, stranger, source, target, table, copy, path, near, far, draft, edit, journal };
}

describe('au-delà d’un tableau', { concurrency: 3 }, () => {
  before(async () => { await serviceBase({ after: () => {} }, { migrated: false }); });

  test('changer une grille depuis sa copie liée l’écrit une fois dans l’origine, que tient l’autre pod', options, async t => {
    const f = await linked(t);
    const [a, b] = f.servers;
    const input = await f.draft(cells('2'));
    // Les deux pods reçoivent la même demande en même temps, puis l’un d’eux encore une fois.
    const twins = await Promise.all([a, b].map(server => f.edit(server, f.editor, input)));
    twins.push(await f.edit(b, f.editor, input));
    for (const twin of twins) assert.deepEqual([twin.status, twin.data.table?.text], [200, cells('2')], JSON.stringify(twin.data));
    assert.equal(new Set(twins.map(({ data }) => data.revision)).size, 1);
    const told = await f.near.next(({ op }) => op?.id === input.id);
    assert.equal(told.revision, twins[0].data.revision);
    assert.equal((await stored(f.base, f.source)).size, 1);
    assert.deepEqual((await f.journal()).filter(({ operation_id }) => operation_id === input.id).map(({ board_id }) => board_id), [f.source]);
    assert.equal((await f.edit(a, f.editor, { ...input, text: cells('3') })).data.code, 'operation_id_conflict');
    // Aucun des deux tableaux n’a changé de pod.
    assert.deepEqual([await holder(f.base, f.source), await holder(f.base, f.target)], ['pod-a', 'pod-b']);
  });

  test('pendant que l’origine s’écrit, chaque page reçoit une suite de révisions sans trou', options, async t => {
    const f = await linked(t);
    const [, b] = f.servers;
    const sent = [];
    for (let turn = 0; turn < 12; turn++) {
      for (let each = 0; each < 4; each++) {
        const op = { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 80, h: 60, text: 'Idée' } };
        sent.push(op.id);
        f.near.send({ type: 'op', draftScope: f.near.scope, op });
      }
      const input = await f.draft(cells(turn + 10));
      sent.push(input.id);
      assert.equal((await f.edit(b, f.editor, input)).status, 200);
    }
    await Promise.all(sent.map(id => f.near.next(({ op }) => op?.id === id)));
    const revisions = f.near.inbox.filter(({ op }) => op).map(({ revision }) => revision);
    assert.deepEqual(revisions, revisions.map((_, at) => revisions[0] + at));
    assert.equal(revisions.length, sent.length);
  });

  test('sans droit sur l’origine ou sur la copie, les deux pods refusent pareil et n’en disent rien', options, async t => {
    const f = await linked(t);
    const [a, b] = f.servers;
    const input = await f.draft(cells('2'));
    const cases = {
      'copie lue, origine inconnue': [f.colleague, { ...input, draftScope: (await ok(b, f.colleague, `/api/boards/${f.target}`)).draftScope }, 404],
      'ni l’une ni l’autre': [f.stranger, input, 404],
      'portée d’une autre personne': [f.owner, input, 403],
    };
    for (const [what, [who, body, status]] of Object.entries(cases)) {
      const [near, far] = [await f.edit(a, who, body), await f.edit(b, who, body)];
      assert.equal(near.status, status, `${what} : ${JSON.stringify(near.data)}`);
      assert.deepEqual([far.status, far.data], [near.status, near.data], what);
      assert.ok(!JSON.stringify(near.data).includes(f.source), what);
    }
    // Pour une personne étrangère, une copie qui existe et une copie inventée ne se distinguent pas.
    const invented = `/api/boards/${f.target}/synced-copies/${randomUUID()}?view=table`;
    for (const server of [a, b]) assert.deepEqual((await call(server, f.stranger, invented, 'PATCH', input)).data, (await f.edit(server, f.stranger, input)).data);
    assert.deepEqual((await f.journal()).filter(({ operation_id }) => operation_id === input.id), []);
    // Le pod de l’origine figé, le refus vient aussi vite : rien n’a cherché cette origine.
    a.child.kill('SIGSTOP');
    const asked = performance.now();
    const alone = await f.edit(b, f.colleague, cases['copie lue, origine inconnue'][1]);
    a.child.kill('SIGCONT');
    assert.equal(alone.status, 404);
    assert.ok(performance.now() - asked < 1500);
  });

  test('le pod de l’origine tué pendant l’envoi : redemandé avec le même identifiant, le changement ne se fait qu’une fois', options, async t => {
    const f = await linked(t);
    const [a, b] = f.servers;
    const input = await f.draft(cells('9'));
    const first = f.edit(b, f.editor, input).catch(error => error);
    await pause(4);
    a.child.kill('SIGKILL');
    await first;
    const began = performance.now();
    let last;
    while ((last = await f.edit(b, f.editor, input).catch(() => undefined))?.status !== 200) {
      assert.ok(!last || last.status === 503, JSON.stringify(last?.data));
      assert.ok(performance.now() - began < 15_000, JSON.stringify(last?.data));
      await pause(100);
    }
    assert.equal(last.data.table.text, cells('9'));
    assert.equal((await f.journal()).filter(({ operation_id }) => operation_id === input.id).length, 1);
  });

  test('un réglage d’espace, un nom, une étiquette : les pages de l’autre pod l’apprennent, et elles seules', options, async t => {
    const { base, servers: [a, b], people: [owner, mila,, stranger] } = await pods(t);
    const { organization } = await made(a, owner, '/api/organizations', 'POST', { name: 'Atelier' });
    const at = `/api/organizations/${organization.id}`;
    const [{ space }, { space: other }] = [await made(a, owner, `${at}/spaces`, 'POST', { name: 'Un' }), await made(a, owner, `${at}/spaces`, 'POST', { name: 'Deux' })];
    const { token } = await made(a, owner, `${at}/invites`, 'POST', {});
    await ok(a, mila, '/api/organization-invites/redeem', 'POST', { token });
    await ok(a, owner, `/api/spaces/${space.id}/members/${mila.id}`, 'PUT', { role: 'editor' });
    const board = (await made(a, owner, '/api/boards', 'POST', { name: 'Tableau', spaceId: space.id })).board.id;
    const elsewhere = (await made(a, stranger, '/api/boards', 'POST', { name: 'Ailleurs' })).board.id;
    const page = await member(a, board, owner.cookie);
    const guest = await member(a, board, mila.cookie);
    const bystander = await member(a, elsewhere, stranger.cookie);
    assert.equal(await holder(base, board), 'pod-a');

    await ok(b, mila, '/api/auth/profile', 'PATCH', { name: 'Mila Renommée' });
    await page.next(({ type, peers }) => type === 'presence' && peers.some(({ name }) => name === 'Mila Renommée'));
    await guest.next(({ type, name }) => type === 'account-renamed' && name === 'Mila Renommée');

    const { state } = await ok(b, owner, `${at}/classification`, 'PUT', { expectedVersion: 0, catalog });
    await ok(b, owner, `${at}/classification/publish`, 'POST', { expectedVersion: state.version });
    await page.next(({ type }) => type === 'board-classification-changed');

    await ok(b, owner, `${at}/visitor-link-policy`, 'PUT', { mode: 'read', expectedVersion: 0, allowedLabelIds: [label.id] });
    await page.next(({ type }) => type === 'board-visitor-links-changed');

    const removal = await ok(b, owner, `/api/spaces/${space.id}/removal?destination=${other.id}`);
    await ok(b, owner, `/api/spaces/${space.id}`, 'DELETE', { destinationSpaceId: other.id, token: removal.token });
    const moved = await page.next(({ type }) => type === 'board-space-changed');
    assert.deepEqual([moved.spaceId, moved.organizationId], [other.id, organization.id]);

    assert.deepEqual(bystander.inbox.filter(({ type }) => /classification|space|visitor-links|renamed/u.test(type)), []);
    // Rien de lisible ne passe par la table des annonces.
    const news = await query(base.name, 'SELECT kind, subject, detail FROM cv_news');
    assert.ok(news.length && !JSON.stringify(news).includes('Renommée'));
  });

  test('des sous-groupes ouverts dans un autre pod empêchent l’archivage en lot et le modèle ; un tableau seulement ouvert ailleurs, non', options, async t => {
    const { base, servers: [a, b], people: [owner] } = await pods(t);
    const frames = [0, 1].map(at => ({ id: randomUUID(), type: 'frame', x: at * 500, y: 0, w: 400, h: 300, text: `Cadre ${at}` }));
    const board = (await made(a, owner, '/api/boards/import', 'POST', { name: 'Atelier', objects: frames })).board.id;
    const other = (await made(b, owner, '/api/boards', 'POST', { name: 'Autre' })).board.id;
    const page = await member(a, board, owner.cookie);
    assert.equal(await holder(base, board), 'pod-a');
    const headers = { 'X-Canevif-Account': owner.id };
    const archive = server => call(server, owner, '/api/boards/native-archive-batch', 'POST', { boardIds: [board, other] }, headers);
    const publish = server => call(server, owner, '/api/templates', 'POST', { requestId: randomUUID(), boardId: board, name: 'Modèle', description: '', category: 'planning' }, headers);
    for (const server of [a, b]) assert.equal((await archive(server)).status, 200);
    page.send({ type: 'breakout-start', draftScope: page.scope, rooms: frames.map(({ id }, at) => ({ frameId: id, name: `Groupe ${at}` })), assignments: [], lockNavigation: false });
    const { session } = await page.next(({ type, session: shown }) => type === 'breakout-state' && shown);
    const refused = await Promise.all([a, b].map(archive));
    assert.ok(refused[0].status >= 400);
    assert.deepEqual([refused[1].status, refused[1].data], [refused[0].status, refused[0].data]);
    for (const server of [a, b]) assert.equal((await publish(server)).data.code, 'template_private_round');
    page.inbox.length = 0;
    page.send({ type: 'breakout-stop', draftScope: page.scope, id: session.id });
    await page.next(({ type, session: shown }) => type === 'breakout-state' && !shown);
    for (const server of [a, b]) assert.equal((await archive(server)).status, 200);
    assert.equal((await publish(b)).status, 201);
    // Lire ne prend pas le tableau.
    assert.equal(await holder(base, board), 'pod-a');

    // Des groupes commencent pendant qu’un poste prépare l’archive : elle n’est pas rendue.
    const row = `INSERT INTO live_workshops (board_id, kind, host_id, state, touched_at) VALUES ('${board}', 'breakout', '${owner.id}', '{"id":"x"}', (extract(epoch FROM clock_timestamp()) * 1000)::bigint)`;
    const begun = query(base.name, `DO $$ BEGIN LOCK TABLE board_presentation_sequences IN ACCESS EXCLUSIVE MODE; PERFORM pg_sleep(1.5); ${row}; END $$`);
    await pause(400);
    const late = await archive(b);
    await begun;
    assert.deepEqual([late.status, late.data], [refused[0].status, refused[0].data]);
    await query(base.name, 'DELETE FROM live_workshops');
  });

  test('des sous-groupes repris après une longue coupure restent connus de l’autre pod', options, async t => {
    const { base, servers: [a, b], people: [owner] } = await pods(t);
    const frames = [0, 1].map(at => ({ id: randomUUID(), type: 'frame', x: at * 500, y: 0, w: 400, h: 300, text: `Cadre ${at}` }));
    const board = (await made(a, owner, '/api/boards/import', 'POST', { name: 'Atelier', objects: frames })).board.id;
    const other = (await made(b, owner, '/api/boards', 'POST', { name: 'Autre' })).board.id;
    const archive = () => call(b, owner, '/api/boards/native-archive-batch', 'POST', { boardIds: [board, other] }, { 'X-Canevif-Account': owner.id });
    const tab = randomUUID();
    const page = await member(a, board, owner.cookie, tab);
    page.send({ type: 'breakout-start', draftScope: page.scope, rooms: frames.map(({ id }, at) => ({ frameId: id, name: `Groupe ${at}` })), assignments: [], lockNavigation: false });
    await page.next(({ type, session }) => type === 'breakout-state' && session);
    page.socket.terminate();
    await page.closed;
    await pause(300);
    // Quatre minutes cinquante ont passé quand la page revient ; vingt secondes plus tard, le ménage passe.
    await query(base.name, 'UPDATE live_workshops SET touched_at = touched_at - 290000');
    const back = await member(a, board, owner.cookie, tab);
    await back.next(({ type, session }) => type === 'breakout-state' && session);
    await query(base.name, 'UPDATE live_workshops SET touched_at = touched_at - 20000');
    await query(base.name, 'DELETE FROM live_workshops WHERE touched_at <= (extract(epoch FROM clock_timestamp()) * 1000)::bigint - 300000');
    assert.equal((await archive()).status, 403);
  });

  test('un appel entre deux personnes passe d’un pod à l’autre, s’arrête avec son pod et reprend sur l’autre', options, async t => {
    const { base, servers: [a, b], people: [owner, mila] } = await pods(t, { CANEVIF_BOARD_CALLS: '1' });
    const board = (await made(a, owner, '/api/boards', 'POST', { name: 'Appel' })).board.id;
    const { token } = await made(a, owner, `/api/boards/${board}/invite`, 'POST', { role: 'editor' });
    await ok(a, mila, '/api/invites/redeem', 'POST', { token });
    const talk = async servers => {
      const [host, guest] = [await member(servers[0], board, owner.cookie), await member(servers[1], board, mila.cookie)];
      await host.next(({ type, available }) => type === 'call-status' && available);
      host.send({ type: 'call-start' });
      await guest.next(({ type, active }) => type === 'call-status' && active);
      guest.send({ type: 'call-join' });
      const { callId } = await guest.next(({ type }) => type === 'call-roster');
      const roster = await host.next(({ type, participants, peers }) => type === 'call-roster' && (participants ?? peers).length === 2);
      assert.equal(roster.callId, callId);
      return { host, guest, callId };
    };
    const before = await talk([a, b]);
    assert.equal(await holder(base, board), 'pod-a');
    a.child.kill('SIGTERM');
    // Les deux pages se reconnectent : c’est ce qui leur fait dire que l’appel a été coupé.
    assert.deepEqual(await Promise.all([before.host.closed, before.guest.closed]), [1012, 1012]);
    const after = await talk([b, b]);
    assert.notEqual(after.callId, before.callId);
    assert.equal(await holder(base, board), 'pod-b');
  });

  test('les appels de groupe empêchent plusieurs pods de démarrer seulement quand ils sont allumés', options, async t => {
    const base = await serviceBase(t);
    const start = value => serve(t, base.address(), 'pod-a', { ...settings, CANEVIF_BOARD_CALLS: '1', CANEVIF_BOARD_GROUP_CALLS: value });
    await assert.rejects(start('1'), /pods_refused|appels de groupe/u);
    assert.ok((await start('0')).url);
  });
});
