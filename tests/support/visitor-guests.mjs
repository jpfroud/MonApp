import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { WebSocket } from 'ws';
import { startServer, temporaryDatabase } from '../product/support.mjs';

const origin = 'https://boards.example.test:8443';
const host = new URL(origin).host;
export const visitorBoardPath = '/api/visitors/board';
export const visitorNotesPath = '/api/visitors/notes';

/** Serveur réel, comptes et invités de test : aucun navigateur, aucune donnée hors du dossier temporaire. */
export async function visitorServer(t, { v13Styles = false, generalAccessAccounts = false, prepare, launch } = {}) {
  // `launch` : un serveur déjà réglé, par exemple d’une autre version, rendu avec son adresse et de quoi l’arrêter.
  const database = launch ? { path: 'service://ailleurs/', close() {} } : await temporaryDatabase();
  prepare?.(database.path);
  const settings = { CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1',
    CANEVIF_VISITOR_HISTORY_V13_STYLES: v13Styles ? '1' : undefined };
  const previous = new Map(Object.keys(settings).map(name => [name, process.env[name]]));
  const apply = values => {
    for (const [name, value] of values) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
  async function start(options) {
    if (launch) return launch();
    apply(Object.entries(settings));
    try { return await startServer(database.path, { secureCookies: true, generalAccessAccounts, ...options }); }
    finally { apply(previous); }
  }
  let app = await start();
  const processes = [app];
  t.after(async () => { for (const process of processes) await process.close(); await database.close(); });

  function call(path, { cookie, account, method = 'GET', body, headers = {} } = {}) {
    const json = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const request = httpRequest(`${app.url}${path}`, { method, timeout: 5000, headers: { Host: host, Origin: origin, 'X-Canevif-Language': 'fr',
        ...(cookie && { Cookie: cookie }), ...(account && { 'X-Canevif-Account': account }),
        ...(json !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(json) }),
        ...Object.fromEntries(Object.entries(headers).filter(([, value]) => value !== undefined)) } }, response => {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          resolve({ status: response.statusCode, headers: response.headers, data: raw ? /json/u.test(response.headers['content-type']) ? JSON.parse(raw) : raw : undefined, cookie: response.headers['set-cookie']?.[0]?.split(';')[0] });
        });
      });
      request.on('error', reject);
      request.on('timeout', () => request.destroy(new Error(`Délai dépassé : ${method} ${path}`)));
      request.end(json);
    });
  }

  function socket(path, cookie, first) {
    const ws = new WebSocket(app.url.replace(/^http/u, 'ws') + path, { headers: { Host: host, Origin: origin, Cookie: cookie }, handshakeTimeout: 4000 });
    if (first) ws.once('open', () => ws.send(JSON.stringify(first)));
    return ws;
  }

  /** Messages reçus par une liaison, gardés dans l’ordre dès le premier appel. */
  const peers = new Map();
  function peer(ws) {
    if (peers.has(ws)) return peers.get(ws);
    const frames = [];
    ws.on('message', raw => frames.push(JSON.parse(raw.toString())));
    const live = { ws, frames, send: message => ws.send(JSON.stringify(message)),
      async next(found, from = 0) {
        const signal = AbortSignal.timeout(4000);
        for (;;) {
          const frame = frames.slice(from).find(found);
          if (frame) return frame;
          await once(ws, 'message', { signal });
        }
      } };
    peers.set(ws, live);
    return live;
  }

  async function scopeOf(cookie, linkId) {
    const ws = socket('/api/visitors/live', cookie, { type: 'join', linkId });
    try {
      return await new Promise((resolve, reject) => {
        ws.once('error', reject);
        ws.once('message', raw => resolve(JSON.parse(raw.toString()).scope));
      });
    } finally { ws.close(); }
  }

  return {
    /** Second processus sur la même base, comme pendant une bascule : `from(run)` y adresse les demandes faites par `run`. */
    async replica() {
      const second = await start({ staticDir: null });
      processes.push(second);
      return { async from(run) {
        const first = app;
        app = second;
        try { return await run(); } finally { app = first; }
      } };
    },
    /** Nom de la base, quand l’essai se joue sur le service PostgreSQL. */
    get path() { return database.path; },
    get base() { return new URL(database.path).pathname.slice(1); },
    call, socket, database: () => new DatabaseSync(database.path),
    async account(name) {
      const response = await call('/api/auth/register', { method: 'POST',
        body: { name, email: `${randomUUID()}@visitors.example.test`, password: randomUUID() } });
      assert.equal(response.status, 201);
      return { account: response.data.user.id, cookie: response.cookie };
    },
    async board(owner, name, objects = []) {
      const response = await call('/api/boards/import', { ...owner, method: 'POST', body: { name, objects } });
      assert.equal(response.status, 201, JSON.stringify(response.data));
      return response.data.board.id;
    },
    async link(owner, boardId, role = 'contribute', options = {}) {
      const response = await call(`/api/boards/${boardId}/visitor-link`, { ...owner, method: 'POST',
        body: { durationHours: 1, ...(role && { role }), ...options } });
      assert.equal(response.status, 201);
      return { token: response.data.token, id: response.data.link.id };
    },
    /** Un invité et ses commandes : `edits` annonce le protocole général, comme le fait la page des visiteurs. */
    async guest({ token, id }, { contributes = true } = {}) {
      const admission = await call('/api/visitors/redeem', { method: 'POST', body: { token } });
      assert.equal(admission.status, 200);
      const { cookie } = admission;
      const headers = { 'X-Canevif-Visit': id, ...(contributes && { 'X-Canevif-Visit-Scope': await scopeOf(cookie, id) }), 'X-Canevif-Visitor-Edits': '1' };
      const read = async (extra = {}) => (await call(visitorBoardPath, { cookie, headers: { ...headers, ...extra } })).data;
      const post = (body, extra = {}) => call(visitorNotesPath, { cookie, method: 'POST', body, headers: { ...headers, ...extra } });
      return { cookie, headers, read, post,
        edit: (operations, operationId = randomUUID()) => post({ id: operationId, kind: 'edit', operations }),
        history: (kind, targetOperationId) => post({ id: randomUUID(), kind, edit: true, targetOperationId }),
        async generation(objectId) {
          const found = (await read()).contribution.edits.objects.find(([objectIdentifier]) => objectIdentifier === objectId);
          return found?.[1];
        },
        /** Liaison en direct d’une page ouverte, prête à recevoir. */
        async live() {
          const ws = socket('/api/visitors/live', cookie, { type: 'join', linkId: id });
          t.after(() => ws.terminate());
          const live = peer(ws);
          return { ...live, ready: await live.next(({ type }) => type === 'ready') };
        } };
    },
    /** Une personne membre qui modifie un objet par sa liaison en direct ; l’écriture est finie quand elle se relit. */
    async member({ account, cookie }, boardId, features = '') {
      const ws = socket(`/api/boards/${boardId}/live?account=${account}${features}`, cookie);
      t.after(() => ws.terminate());
      const { next } = peer(ws);
      const { draftScope } = await next(({ type }) => type === 'snapshot');
      return { ...peer(ws), draftScope, async write(objectId, patch, expected = {}, type = 'op') {
        const id = randomUUID();
        ws.send(JSON.stringify({ type, draftScope, op: { id, objectId, ...(patch && { kind: 'update', patch }), ...expected } }));
        const answer = await next(frame => (frame.op?.id ?? frame.opId) === id || frame.operations?.some(({ op }) => op.id === id));
        assert.notEqual(answer.type, 'error', answer.code);
        return answer;
      } };
    },
    async scene(owner, boardId) { return (await call(`/api/boards/${boardId}`, owner)).data; },
  };
}

export const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
export const sticky = (x, y, extra = {}) => ({ id: randomUUID(), type: 'sticky', x, y, w: 160, h: 160, text: 'Idée', color: '#ffe066', ...extra });
export const create = object => ({ kind: 'create', object });
export const pick = (object, fields) => Object.fromEntries(fields.map(field => [field, object[field] ?? null]));

export async function visitorWorkshop(t, objects = [], options) {
  const server = await visitorServer(t, options);
  const owner = await server.account('Membre de recette');
  const boardId = await server.board(owner, 'Atelier ouvert aux visiteurs', objects);
  const link = await server.link(owner, boardId);
  const guest = await server.guest(link);
  const scene = () => server.scene(owner, boardId);
  const current = async id => (await scene()).objects.find(object => object.id === id);
  const update = async (object, patch, extra = {}) => ({ kind: 'update', objectId: object.id, createdRevision: await guest.generation(object.id),
    expected: pick(await current(object.id), Object.keys(patch)), patch, ...extra });
  return { server, owner, boardId, link, guest, scene, current, update };
}

export async function accepted(response) {
  const { status, data } = await response;
  assert.equal(status, 200, JSON.stringify(data));
  return data;
}

const outlineFormats = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Nesting': '1', 'X-Canevif-Outline-Objects': '1' };

/** Épingle une étape au plan, puis la masque ou la montre : seule la personne qui anime le peut. */
export function covers({ server, owner, boardId }) {
  const outline = `/api/boards/${boardId}/presentation-outline`;
  const send = (path, body) => accepted(server.call(path, { ...owner, headers: outlineFormats, method: 'PATCH', body }));
  const steps = async () => (await accepted(server.call(outline, { ...owner, headers: outlineFormats }))).outline;
  return {
    async pin(object) {
      const [{ version }, { revision, draftScope }] = await Promise.all([steps(), server.scene(owner, boardId)]);
      await send(outline, { action: 'add', kind: object.type, objectId: object.id, observedRevision: revision, expectedVersion: version, draftScope });
    },
    async turn(action, object) {
      const { generation } = (await steps()).steps.find(({ id }) => id === object.id);
      const { draftScope } = await server.scene(owner, boardId);
      return send(`${outline}/covers`, { action, objectId: object.id, generation, draftScope });
    },
  };
}
