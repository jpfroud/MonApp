import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const fingerprinted = /^\/assets\/[\w.-]+-[\w-]{8}\.(?:js|css)$/u;
const legacyStaticCache = 'canevif-static-v1';
const staticCache = 'canevif-static-v2';
const unrelatedCache = 'canevif-unrelated-cache-fixture';

test('the production shell links a standalone manifest and serves real install icons', async ({ request, baseURL }) => {
  const origin = new URL(baseURL).origin;
  const shell = await request.get('/');
  expect(shell.status()).toBe(200);
  expect(await shell.text()).toMatch(/<link\b(?=[^>]*\brel=["']manifest["'])(?=[^>]*\bhref=["']\/manifest\.webmanifest["'])[^>]*>/iu);

  const response = await request.get('/manifest.webmanifest');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toMatch(/^application\/manifest\+json\b/iu);
  const manifest = await response.json();
  expect(manifest).toMatchObject({ id: '/', name: 'Canevif', short_name: 'Canevif', display: 'standalone' });
  expect(new URL(manifest.start_url, origin).href).toBe(`${origin}/`);
  expect(new URL(manifest.scope, origin).href).toBe(`${origin}/`);

  for (const size of [192, 512]) {
    const icon = manifest.icons.find(icon => icon.sizes.split(/\s+/u).includes(`${size}x${size}`) && icon.purpose === 'any');
    expect(icon).toMatchObject({ type: 'image/png' });
    const url = new URL(icon.src, origin);
    expect(url.origin).toBe(origin);
    const selected = await request.get(url.href);
    expect(selected.status()).toBe(200);
    expect(selected.headers()['content-type']).toMatch(/^image\/png\b/iu);
    const png = await selected.body();
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.subarray(12, 16).toString()).toBe('IHDR');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
  }
});

test('the production worker keeps private data out of its cache and recovers the member session', async ({ browser, browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'Exercises the Chromium service worker and offline navigation.');
  const origin = new URL(baseURL).origin;
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    const page = await context.newPage();
    const email = await registerByApi(page, 'Lou Recette');
    const name = 'Tableau privé de recette hors ligne';
    const text = `Brouillon confidentiel ${randomUUID()}`;
    const note = { id: randomUUID(), type: 'sticky', x: 10, y: 20, w: 188, h: 132, text };
    const imported = await page.request.post('/api/boards/import', { data: { name, objects: [note] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();

    await page.goto('/offline.html');
    await page.evaluate(async ({ legacyStaticCache, unrelatedCache }) => {
      const previous = await caches.open(legacyStaticCache);
      await previous.put('/offline.html', new Response('Ancienne page hors ligne'));
      await caches.open(unrelatedCache);
    }, { legacyStaticCache, unrelatedCache });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Accueil', exact: true })).toBeVisible();
    const registeredScript = () => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.scriptURL ?? null);
    await expect.poll(registeredScript).toBe(`${origin}/sw.js`);
    await page.goto(`/?board=${board.id}`);
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? null)).toBe(`${origin}/sw.js`);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(page.getByTestId('board-canvas')).toBeVisible();

    const member = await page.evaluate(async id => {
      const [board, session, identity, visitor, landing] = await Promise.all([
        fetch(`/api/boards/${id}`), fetch('/api/auth/me'), fetch('/api/auth/oidc/config'), fetch('/api/visitors/board'), fetch('/visiteur'),
      ]);
      return { board: await board.json(), session: await session.json(), identity: identity.status, visitor: visitor.status, landing: landing.status };
    }, board.id);
    expect(member.board).toMatchObject({ board: { id: board.id }, objects: [note] });
    expect(member.session).toMatchObject({ user: { email } });
    expect(member.identity).toBe(200);
    expect([401, 404]).toContain(member.visitor);
    expect(member.landing).toBe(200);

    const cachedPaths = () => page.evaluate(async name => {
      if (!(await caches.has(name))) return [];
      return (await (await caches.open(name)).keys()).map(request => new URL(request.url).pathname);
    }, staticCache);
    await expect.poll(async () => {
      const paths = await cachedPaths();
      return { fallback: paths.includes('/offline.html'), asset: paths.some(path => fingerprinted.test(path)) };
    }).toEqual({ fallback: true, asset: true });
    const cacheNames = await page.evaluate(() => caches.keys());
    expect(cacheNames).not.toContain(legacyStaticCache);
    expect(cacheNames).toContain(unrelatedCache);
    const inventory = await page.evaluate(async markers => {
      const entries = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          const url = new URL(request.url);
          const response = await cache.match(request);
          const body = await response.text();
          entries.push({
            origin: url.origin, path: url.pathname, suffix: url.search + url.hash, method: request.method,
            cacheControl: response.headers.get('cache-control'), hasPrivateData: markers.some(marker => body.includes(marker)),
          });
        }
      }
      return entries;
    }, [email, name, text, board.id]);
    for (const entry of inventory) {
      expect(entry).toMatchObject({ origin, suffix: '', method: 'GET', hasPrivateData: false });
      if (entry.path === '/offline.html') continue;
      expect(entry.path).toMatch(fingerprinted);
      expect(entry.cacheControl).toMatch(/\bimmutable\b/u);
    }

    const retry = page.getByRole('link', { name: 'Try again · Réessayer', exact: true });
    await context.setOffline(true);
    try {
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Canevif is offline', exact: true })).toBeVisible();
      await expect(retry).toBeVisible();
      await expect(page.getByText('Canevif est hors ligne.', { exact: false })).toBeVisible();
      await expect(page.getByText(name, { exact: true })).toHaveCount(0);
      const memberAvailable = await page.evaluate(id => fetch(`/api/boards/${id}`).then(response => response.ok, () => false), board.id);
      expect(memberAvailable).toBe(false);
    } finally {
      await context.setOffline(false);
    }

    await retry.click();
    await expect(page.getByRole('heading', { name: 'Accueil', exact: true })).toBeVisible();
    await expect(page.getByText(name, { exact: true })).toBeVisible();
    const restored = await page.evaluate(async () => (await fetch('/api/auth/me')).json());
    expect(restored.user.id).toBe(member.session.user.id);
  } finally {
    await context.close();
  }
});
