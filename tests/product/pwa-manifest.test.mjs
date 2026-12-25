import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './support.mjs';

const publicRoot = new URL('../../public/', import.meta.url);
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

test('the app links a root-scoped installation manifest and supplies matching original PNG sizes', async () => {
  const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', publicRoot), 'utf8'));
  const document = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.name, 'Canevif');
  assert.ok(!manifest.prefer_related_applications);
  assert.match(document, /rel="manifest" href="\/manifest\.webmanifest"/u);
  assert.ok(document.includes(`<meta name="theme-color" content="${manifest.theme_color}"`));
  assert.match(document, /rel="icon" type="image\/png" sizes="192x192" href="\/icons\/canevif-192\.png"/u);
  assert.match(document, /rel="apple-touch-icon" href="\/icons\/canevif-maskable-512\.png"/u);

  const choices = new Set();
  for (const icon of manifest.icons) {
    const size = /^(\d+)x\1$/u.exec(icon.sizes)?.[1];
    assert.ok(size);
    assert.equal(icon.type, 'image/png');
    assert.match(icon.src, /^\/icons\/canevif-[a-z0-9-]+\.png$/u);
    const binary = await readFile(new URL(icon.src.slice(1), publicRoot));
    assert.deepEqual(binary.subarray(0, 8), pngSignature);
    assert.equal(binary.toString('ascii', 12, 16), 'IHDR');
    assert.equal(binary.readUInt32BE(16), Number(size));
    assert.equal(binary.readUInt32BE(20), Number(size));
    choices.add(`${icon.purpose}:${size}`);
  }
  assert.deepEqual(choices, new Set(['any:192', 'any:512', 'maskable:512']));
});

test('the production static handler serves the manifest as JSON metadata and the icons as PNG', async t => {
  const app = await startServer(':memory:', { staticDir: fileURLToPath(publicRoot) });
  t.after(() => app.close());
  const response = await fetch(`${app.url}/manifest.webmanifest`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^application\/manifest\+json(?:;|$)/u);
  const { icons } = await response.json();
  for (const { src } of icons) {
    const served = await fetch(`${app.url}${src}`);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await served.arrayBuffer()).subarray(0, 8), pngSignature);
  }
});
