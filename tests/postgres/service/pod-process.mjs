/** Un pod d’essai (pods.test.mjs) : son bail et son stockage, sans serveur. Reçoit { rank, name, args } et répond { rank, value } ou { rank, error }. */
import { randomUUID } from 'node:crypto';
import { clientOf } from '../../../server/postgres/session.mjs';
import { postgresLocation } from '../../../server/postgres/location.mjs';
import { openPods } from '../../../server/pods.mjs';
import { askedBy } from '../../../server/asker.mjs';
import { deskWork } from '../../../server/desk-work.mjs';
import { createStore } from '../../../server/store.mjs';
import { organizationSsoSubjectFingerprint } from '../../../server/organization-sso-proof.mjs';

const { POD_DATABASE: database, POD_NAME: name } = process.env;
const pods = openPods(database, { name, address: '127.0.0.1', port: 4174, ...process.env.POD_MOST && { most: Number(process.env.POD_MOST) } }, { ...process.env.POD_SILENCE && { silence: Number(process.env.POD_SILENCE) }, onFailed: error => process.send({ event: 'failed', value: error.code }) });
const store = createStore(database, undefined, undefined, undefined, { fence: pods.fence });
store.onPodNews(pods.wake);
const leaves = new Map();
pods.onLost(boards => process.send({ event: 'lost', value: boards }));
pods.onGiven(board => process.send({ event: 'given', value: board }));
pods.news.on('essai', news => process.send({ event: 'news', value: news }));
const heard = []; // Dans l’ordre reçu : retraits de droit et sessions remplacées.
for (const kind of ['rights', 'renewed']) pods.news.on(kind, ({ detail }) => heard.push({ kind, detail, at: performance.now() }));
pods.news.onMissed(() => process.send({ event: 'missed' }));

const sticky = () => ({ id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 80, h: 60, text: name } });
const write = (board, user, scope) => store.applyOperation(board, user, sticky(), scope).revision ?? true;
const moved = new Map();
const actions = {
  async enter(board) {
    const { leave, ...answer } = await pods.enter(board);
    if (leave) leaves.set(board, [...leaves.get(board) ?? [], leave]);
    return { ...answer, lease: pods.lease(board) };
  },
  leave(board) { for (const leave of leaves.get(board) ?? []) leave(); leaves.delete(board); },
  cede: (board, heir) => pods.cede(board, heir),
  /** Dans son tableau, comme un poste. */
  scoped: (board, user, scope) => { store.withinBoard(board, () => write(board, user, scope)); return true; },
  /** Hors de tout tableau, comme le fil principal ; `guard` y ajoute le bail. */
  loose: (board, user, scope) => { write(board, user, scope); return true; },
  guarded: (board, user, scope) => { pods.guard(board, () => write(board, user, scope)); return true; },
  board(user) { const { id } = store.createBoard(user, 'Atelier'); return { id, scope: store.snapshot(id, user, { metadataOnly: true }).draftScope }; },
  name: (board, user) => store.snapshot(board, user, { metadataOnly: true }).board.name,
  directory(user) { const id = randomUUID(); const { id: organization } = store.organizations.create(user, 'Espace'); return { id, organization }; },
  list: user => store.boards(user),
  user: () => store.createUser('Mae', `${randomUUID()}@example.test`, 'x').id,
  touch(board) { pods.hold(board)(); },
  doubt(times) { for (let time = 0; time < times; time++) pods.doubt(); },
  block(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); },
  tell: (subject, detail) => store.tellPods('essai', subject, detail),
  state: () => ({ alive: pods.alive(), number: pods.number(), seat: pods.seat, tends: pods.tends(), boards: pods.boards() }),
  /** Écrit sans relâche pendant `ms` ; rend le nombre d’écritures confirmées et de refus par code. */
  async hammer(board, user, scope, ms) {
    const end = performance.now() + ms;
    const refused = {};
    let done = 0;
    while (performance.now() < end) {
      try { actions.scoped(board, user, scope); done++; process.send({ event: 'written' }); } catch (error) { refused[error.code] = (refused[error.code] ?? 0) + 1; await new Promise(next => setTimeout(next, 20)); }
      await new Promise(setImmediate);
    }
    return { done, refused };
  },
  /** Ce que demande une personne, sa session relue comme pour une vraie demande (pod-races.test.mjs). */
  comment: (board, { userId, sessionHash }) => { deskWork.request(store, board, 'createComment', { userId, sessionHash }, { text: name, objectId: null, parentId: null }); },
  /** Un post-it créé seul, puis déplacé par l’envoi groupé, comme depuis une page. */
  gesture(board, { userId, sessionHash, scope }) {
    const principal = { kind: 'member', accountId: userId, sessionHash, accountPins: [userId] };
    const objectId = moved.get(userId);
    if (!objectId) {
      const operation = sticky();
      deskWork.command(store, board, 'applyMemberOperation', userId, sessionHash, operation, scope, principal);
      moved.set(userId, operation.object.id);
      return;
    }
    const operation = { id: randomUUID(), kind: 'update', objectId, patch: { x: Math.round(Math.random() * 900) } };
    const [answer] = deskWork.group(store, board, [{ boardId: board, userId, sessionHash, operation, scope, principal }]);
    if (!answer.ok) throw answer.error;
    if (answer.value.rejection) throw answer.value.rejection;
    if (answer.value.alone) throw new Error('Ce geste devait partir groupé.');
  },
  ownBoard: (_board, { userId, sessionHash }) => { askedBy({ userId, sessionHash }, () => store.createBoard(userId, 'À moi')); },
  async repeat(action, board, person, ms) {
    const end = performance.now() + ms;
    const refused = {};
    let done = 0;
    while (performance.now() < end) {
      try { actions[action](board, person); done++; } catch (error) { refused[error.code] = (refused[error.code] ?? 0) + 1; }
      await new Promise(next => setTimeout(next, 5));
    }
    return { done, refused };
  },
  endSession: hash => { store.deleteSession(hash); },
  /** Nouvelle preuve d’identité d’une personne déjà associée à `subject` : une session remplace l’autre. */
  renewSession: ({ userId, sessionHash }, next, issuer, subject) => store.replaceVerifiedOidcSession(sessionHash, next, userId, Date.now(), Date.now() + 3_600_000, { issuer, verifiedAt: Date.now(),
    authTime: Math.floor(Date.now() / 1000), profileFingerprint: '0'.repeat(64), subjectFingerprint: organizationSsoSubjectFingerprint(issuer, subject) }).id,
  heard: () => heard,
  /** Retire puis rend l’accès de ces personnes, sans relâche. */
  async stir(board, owner, people, ms) {
    const end = performance.now() + ms;
    let done = 0;
    while (performance.now() < end) {
      const user = people[done++ % people.length];
      store.boardSharing.changeRole(board, owner, user, 'viewer', 'editor');
      store.boardSharing.changeRole(board, owner, user, 'editor', 'viewer');
      await new Promise(setImmediate);
    }
    return done;
  },
  /** Les réglages d’une liaison ouverte comme celles du serveur. */
  async settings() {
    const client = clientOf(postgresLocation(database));
    await client.connect();
    try { return Object.values((await client.query("SELECT current_setting('default_transaction_isolation') AS isolation, current_setting('standard_conforming_strings') AS strings")).rows[0]); } finally { await client.end(); }
  },
  async close() { store.close(); await pods.close(); },
};
process.on('message', async ({ rank, name: action, args }) => {
  let reply;
  try { reply = { rank, value: await actions[action](...args) }; } catch (error) { reply = { rank, error: { code: error.code, message: error.message } }; }
  process.send(reply);
  if (action === 'close') process.disconnect();
});
process.send({ event: 'ready' });
