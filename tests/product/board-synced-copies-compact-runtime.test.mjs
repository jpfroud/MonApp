import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const projectionHeader = 'X-Canevif-Projection';
const validator = /^"linked-[0-9a-f]{64}"$/u;
const boardPath = id => `/api/boards/${id}`;
const note = (text, fill) => ({ id: randomUUID(), type: 'sticky', text, fill, x: 10, y: 30, w: 180, h: 100 });

function projection(url, actor, path, { mode, tag } = {}) {
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest(url + path, { signal: AbortSignal.timeout(5_000), headers: {
      Cookie: actor.cookie, 'X-Canevif-Account': actor.id,
      ...(mode !== undefined && { [projectionHeader]: mode }), ...(tag && { 'If-None-Match': tag }),
    } }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        try {
          const bytes = Buffer.concat(chunks);
          resolve({ status: response.statusCode, headers: response.headers, bytes: bytes.length,
            body: bytes.length ? JSON.parse(bytes.toString('utf8')) : undefined });
        } catch (error) {
          reject(error);
        }
      });
    });
    outgoing.on('error', reject);
    outgoing.end();
  });
}

function assertHeaders(response, status, mode) {
  assert.equal(response.status, status, response.body?.code);
  assert.equal(response.headers['cache-control'], 'no-store');
  const vary = response.headers.vary?.toLowerCase().split(',').map(value => value.trim());
  assert.ok(vary?.includes(projectionHeader.toLowerCase()));
  if (mode === 'compact') assert.ok(vary.includes('x-canevif-frame-projection'));
  assert.match(response.headers.etag, validator);
}

function assertUnchanged(response, tag, mode) {
  assertHeaders(response, 304, mode);
  assert.equal(response.headers.etag, tag);
  assert.equal(response.bytes, 0);
  assert.equal(response.body, undefined);
}

test('compact linked copies deduplicate eligible originals and keep legacy and conditional representations separate', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  let service;
  t.after(async () => { try { await service?.close(); } finally { await database.close(); } });
  service = await startServer(database.path, { staticDir: null, secureCookies: false });
  const [owner, reader] = await Promise.all(['Direction de recette', 'Lecteur du tableau de recette'].map(name => account(service.url, name)));

  async function call(path, method = 'GET', body, status = 200) {
    const response = await request(service.url, path, { method, body, cookie: owner.cookie });
    assert.equal(response.status, status, `${method} ${path} ${response.data?.code ?? ''}`);
    return response.data;
  }

  async function importSource(name, object) {
    const { board } = await call('/api/boards/import', 'POST', { name, objects: [object] }, 201);
    const { id, x, y, w, h, ...content } = object;
    return { boardId: board.id, objectId: id, material: { source: { boardId: board.id, objectId: id }, content } };
  }

  function share(boardId) {
    return call(`${boardPath(boardId)}/share`, 'POST', { email: reader.email, role: 'viewer' });
  }

  function revoke(boardId) {
    return call(`${boardPath(boardId)}/share?email=${encodeURIComponent(reader.email)}`, 'DELETE');
  }

  const [hidden, long, short] = await Promise.all([
    importSource('Origine non partagée', note('Témoin synthétique privé', '#bfafed')),
    importSource('Origine du texte répété', note('A'.repeat(8192), '#f4df9d')),
    importSource('Origine du second texte', note('Second matériau de recette', '#cee2f4')),
  ]);
  const { board: target } = await call('/api/boards', 'POST', { name: 'Synthèse de recette' }, 201);
  await Promise.all([share(long.boardId), share(short.boardId), share(target.id)]);
  const path = `${boardPath(target.id)}/synced-copies`;
  const { draftScope } = await call(boardPath(target.id));

  const placements = [];
  for (const origin of [hidden, long, short, long, hidden, long, long, short, long, long]) {
    const body = { id: randomUUID(), sourceBoardId: origin.boardId, sourceObjectId: origin.objectId, draftScope,
      x: 30 + placements.length * 25, y: 40 };
    const response = await fetch(service.url + path, { method: 'POST', signal: AbortSignal.timeout(5_000), headers: {
      Cookie: owner.cookie, 'X-Canevif-Account': owner.id, 'Content-Type': 'application/json', Origin: service.url,
    }, body: JSON.stringify(body) });
    assert.equal(response.status, 201);
    const { copyId } = await response.json();
    placements.push({ id: copyId, origin });
  }

  function expanded(eligible) {
    return { copies: placements.map(({ id, origin }) => eligible.includes(origin) ? { id, ...origin.material } : { id }) };
  }

  function compacted(eligible) {
    return { copies: placements.map(({ id, origin }) => eligible.includes(origin) ? { id, material: eligible.indexOf(origin) } : { id }),
      materials: eligible.map(origin => origin.material) };
  }

  const read = options => projection(service.url, reader, path, options);
  const [legacy, compact] = await Promise.all([read(), read({ mode: 'compact' })]);
  assertHeaders(legacy, 200);
  assertHeaders(compact, 200, 'compact');
  assert.deepEqual(legacy.body, expanded([long, short]));
  assert.deepEqual(compact.body, compacted([long, short]));
  assert.ok(legacy.bytes > 6 * 8192);
  assert.ok(compact.bytes < legacy.bytes / 3);
  t.diagnostic(`Projection répétée ${legacy.bytes} → ${compact.bytes} octets`);
  const legacyTag = legacy.headers.etag;
  const compactTag = compact.headers.etag;
  assert.notEqual(compactTag, legacyTag);
  assertUnchanged(await read({ tag: legacyTag }), legacyTag);
  assertUnchanged(await read({ mode: 'compact', tag: compactTag }), compactTag, 'compact');

  for (const [mode, tag, expected, expectedTag] of [
    [undefined, compactTag, legacy.body, legacyTag],
    ['compact', legacyTag, compact.body, compactTag],
  ]) {
    const crossed = await read({ mode, tag });
    assertHeaders(crossed, 200, mode);
    assert.equal(crossed.headers.etag, expectedTag);
    assert.deepEqual(crossed.body, expected);
  }

  for (const mode of ['Compact', 'legacy', '', 'compact, compact', ['compact', 'compact']]) {
    const invalid = await read({ mode, tag: compactTag });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.headers['cache-control'], 'no-store');
    assert.equal(invalid.body.code, 'invalid_request');
  }

  await revoke(long.boardId);
  const [remainingCompact, remainingLegacy] = await Promise.all([
    read({ mode: 'compact', tag: compactTag }), read({ tag: legacyTag }),
  ]);
  assertHeaders(remainingCompact, 200, 'compact');
  assertHeaders(remainingLegacy, 200);
  assert.notEqual(remainingCompact.headers.etag, compactTag);
  assert.notEqual(remainingLegacy.headers.etag, legacyTag);
  assert.deepEqual(remainingCompact.body, compacted([short]));
  assert.deepEqual(remainingLegacy.body, expanded([short]));
  assertUnchanged(await read({ mode: 'compact', tag: remainingCompact.headers.etag }), remainingCompact.headers.etag, 'compact');

  await revoke(short.boardId);
  const neutral = await read({ mode: 'compact', tag: remainingCompact.headers.etag });
  assertHeaders(neutral, 200, 'compact');
  assert.notEqual(neutral.headers.etag, remainingCompact.headers.etag);
  assert.deepEqual(neutral.body, compacted([]));
  assertUnchanged(await read({ mode: 'compact', tag: neutral.headers.etag }), neutral.headers.etag, 'compact');
  const neutralLegacy = await read();
  assertHeaders(neutralLegacy, 200);
  assert.deepEqual(neutralLegacy.body, expanded([]));
});
