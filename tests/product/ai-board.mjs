import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';
import { startFakeLlm } from './fake-llm.mjs';

/** Un tableau, ses personnes et un faux LLM, pour les essais de l’IA. */
export const note = (id, text, x = 0, y = 0) => ({ id, type: 'sticky', text, x, y, w: 160, h: 160 });
export const code = ({ status, data }) => `${status} ${data?.code ?? ''}`.trim();
export const everyKind = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Nesting': '1', 'X-Canevif-Outline-Objects': '1' };

export async function fixture(t, { ai = true, env = {}, answer, organization: inSpace = false, objects = [] } = {}) {
  const database = await temporaryDatabase();
  const llm = await startFakeLlm({ answer });
  const logs = [];
  let app;
  const sockets = [];
  t.after(async () => { for (const live of sockets) await live.close(); await app?.close(); await llm.close(); await database.close(); });
  app = await startServer(database.path, { staticDir: null, aiOptions: { log: entry => logs.push(entry),
    env: ai ? { CANEVIF_AI_BASE_URL: llm.url, CANEVIF_AI_MODEL: 'petit-modele', ...env } : {} } });
  const people = {};
  for (const name of ['owner', 'editor', 'reader', 'outsider']) people[name] = await account(app.url, `${name} Secret`);
  const call = (person, path, method = 'GET', body, headers) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id, ...headers } });
  const ok = async (...args) => { const answered = await call(...args); assert.ok(answered.status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${code(answered)}`); return answered.data; };
  let board;
  let path;
  if (inSpace) {
    const { organization } = await ok(people.owner, '/api/organizations', 'POST', { name: 'Atelier' });
    path = `/api/organizations/${organization.id}`;
    const { space } = await ok(people.owner, `${path}/spaces`, 'POST', { name: 'Salon' });
    for (const [person, role] of [[people.editor, 'editor'], [people.reader, 'viewer']]) {
      await ok(person, '/api/organization-invites/redeem', 'POST', { token: (await ok(people.owner, `${path}/invites`, 'POST', {})).token });
      await ok(people.owner, `/api/spaces/${space.id}/members/${person.id}`, 'PUT', { role, expectedRole: null });
    }
    ({ board } = await ok(people.owner, '/api/boards', 'POST', { name: 'Idées', spaceId: space.id }));
  } else {
    ({ board } = await ok(people.owner, '/api/boards/import', 'POST', { name: 'Idées', objects }));
    for (const [person, role] of [[people.editor, 'editor'], [people.reader, 'viewer']]) await ok(people.owner, `/api/boards/${board.id}/share`, 'POST', { email: person.email, role });
  }
  const at = `/api/boards/${board.id}`;
  async function open(person) {
    const live = connectBoard(app.url, board.id, person.cookie);
    sockets.push(live);
    await live.open;
    const { draftScope } = await live.next(({ type }) => type === 'snapshot');
    return { live, async write(op) {
      const id = randomUUID();
      const done = live.next(message => message.op?.id === id || message.opId === id);
      live.send({ type: 'op', draftScope, op: { id, ...op } });
      const result = await done;
      assert.equal(result.type, 'op', result.code);
    } };
  }
  if (inSpace) { const { write } = await open(people.owner); for (const object of objects) await write({ kind: 'create', object }); }
  /** Rend la réponse HTTP, ou les lignes reçues. */
  async function ask(person, feature, objectIds, { options, prompt, draftScope, signal, language, pin = person.id } = {}) {
    const scope = draftScope ?? (await call(person, at)).data.draftScope ?? randomUUID();
    const response = await fetch(`${app.url}${at}/ai/${feature}`, { method: 'POST', signal, headers: { Cookie: person.cookie, 'Content-Type': 'application/json', ...(pin && { 'X-Canevif-Account': pin }), ...(language && { 'Accept-Language': language }) },
      body: JSON.stringify({ draftScope: scope, objectIds, ...(options && { options }), ...(prompt !== undefined && { prompt }) }) });
    const text = await response.text();
    if (response.status !== 200) return { status: response.status, data: JSON.parse(text) };
    assert.match(response.headers.get('content-type'), /ndjson/u);
    const events = text.trim().split('\n').map(line => JSON.parse(line));
    const last = events.at(-1);
    return { status: 200, events, data: last, result: last.result };
  }
  return { ...people, app, llm, logs, call, ok, board, at, path, ask, open, database };
}
