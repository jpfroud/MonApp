// Un fichier envoyé sur une liaison lente arrive entier ; un envoi qui n’avance presque pas ne garde pas sa place.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request as httpRequest } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';
import { readAttachmentBytes } from '../../server/board-attachments-http.mjs';

test('un envoi lent mais régulier dépasse vingt secondes, un envoi presque arrêté est coupé', { timeout: 40_000 }, async t => {
  const server = createServer(async (request, response) => {
    try { response.end(String((await readAttachmentBytes(request, Number(request.headers['content-length']))).length)); }
    catch { response.destroy(); }
  });
  t.after(() => { server.closeAllConnections(); server.close(); });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const send = async (pieces, size) => {
    const length = pieces * size;
    const request = httpRequest({ port: server.address().port, method: 'PUT', headers: { 'Content-Length': length } });
    const answer = new Promise(resolve => {
      request.on('error', () => resolve('coupé'));
      request.on('response', async response => { let body = ''; for await (const part of response) body += part; resolve(Number(body) === length ? 'entier' : body); });
    });
    for (let index = 0; index < pieces && !request.destroyed; index += 1) { request.write(Buffer.alloc(size)); await wait(500); }
    request.end();
    return answer;
  };
  assert.deepEqual(await Promise.all([send(46, 64 * 1024), send(56, 1024)]), ['entier', 'coupé']);
});
