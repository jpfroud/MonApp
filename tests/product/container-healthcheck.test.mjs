import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const script = fileURLToPath(new URL('../../scripts/container-healthcheck.mjs', import.meta.url));
const probe = promisify(execFile);

test('container health uses loopback transport and the canonical ingress Host', async t => {
  const seen = [];
  const server = createServer((request, response) => {
    seen.push({ path: request.url, host: request.headers.host });
    response.statusCode = request.url === '/api/health' && request.headers.host === 'monapp.example.test' ? 200 : 503;
    response.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));

  const env = {
    ...process.env, MONAPP_ROLLING: '0', PORT: String(server.address().port), MONAPP_PUBLIC_ORIGIN: 'https://monapp.example.test',
  };
  await probe(process.execPath, [script], { env, timeout: 6_000 });
  await assert.rejects(
    probe(process.execPath, [script], { env: { ...env, MONAPP_PUBLIC_ORIGIN: 'https://other.example.test' }, timeout: 6_000 }),
    { code: 1 },
  );
  await assert.rejects(
    probe(process.execPath, [script], { env: { ...env, MONAPP_ROLLING: '1' }, timeout: 6_000 }),
    { code: 1 },
  );
  assert.deepEqual(seen, [
    { path: '/api/health', host: 'monapp.example.test' },
    { path: '/api/health', host: 'other.example.test' },
    { path: '/api/ready', host: 'monapp.example.test' },
  ]);
});
