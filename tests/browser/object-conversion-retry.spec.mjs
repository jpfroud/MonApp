import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

// Expose committed responses to Playwright before the application receives them.
test.use({ serviceWorkers: 'block' });

const button = (where, name) => where.getByRole('button', { name, exact: true });

async function retryFixture(page, owner = page) {
  await registerByApi(owner, 'Noa reprise');
  const shape = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Décision', fill: '#fce27d',
    x: -110, y: -70, w: 220, h: 140 };
  const imported = await owner.request.post('/api/boards/import', { data: { name: 'Reprise de conversion', objects: [shape] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const email = owner !== page ? await registerByApi(page, 'Alex édition') : undefined;
  const grant = role => grantByApi(owner, board.id, email, role);
  if (email) await grant('editor');
  const path = '/api/boards/' + board.id;
  const scene = async () => (await page.request.get(path)).json();
  const before = await scene();
  const open = async () => {
    await page.goto('/?board=' + board.id + '#object=' + shape.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Convertir en paragraphe').click();
  };
  return { path, scene, before, open, grant, confirm: button(page, 'Confirmer la conversion'),
    undo: button(page, 'Annuler (Ctrl+Z)'), redo: button(page, 'Rétablir (Ctrl+Maj+Z)') };
}

test('a lost conversion receipt can be confirmed after the type changes, including undo and redo', async ({ page }) => {
  const { path, scene, before, open, confirm, undo, redo } = await retryFixture(page);
  const requests = [];
  const statuses = [];
  await page.route(path + '/object-conversion/*', async route => {
    requests.push(route.request().postDataJSON());
    if (requests.length > 9) return route.continue();
    const response = await route.fetch();
    statuses.push(response.status());
    if (requests.length % 3) return route.abort('failed');
    await route.fulfill({ response });
  });
  for (const [index, run] of [open, () => undo.click(), () => redo.click()].entries()) {
    await run();
    const offset = index * 3;
    await expect.poll(() => statuses.length).toBe(offset + 2);
    await expect(button(page, index === 1 ? 'Convertir en paragraphe' : 'Convertir en forme')).toBeVisible();
    const committed = await scene();
    expect(committed.revision).toBe(before.revision + index + 1);
    if (index === 1) expect(committed.objects).toEqual(before.objects);
    else expect(committed.objects[0].type).toBe('text');
    await expect(confirm).toBeEnabled();
    await confirm.press('Enter');
    await expect(index === 1 ? redo : undo).toBeEnabled();
    await expect(index === 1 ? undo : redo).toBeDisabled();
    await expect(confirm).toHaveCount(0);
    expect(statuses.slice(offset)).toEqual([201, 200, 200]);
    expect(requests[offset + 1]).toEqual(requests[offset]);
    expect(requests[offset + 2]).toEqual(requests[offset]);
    if (index) expect(requests[offset].previousId).toBe(requests[offset - 1].requestId);
    expect(await scene()).toEqual(committed);
  }
  await button(page, 'Convertir en post-it').click();
  await expect.poll(async () => (await scene()).objects[0].type).toBe('sticky');
});

test('a conversion receipt from a replaced socket needs explicit confirmation on the same board lease', async ({ page }) => {
  const { path, scene, before, open, confirm, undo } = await retryFixture(page);
  const requests = [];
  const scopes = [];
  let firstSocket;
  const release = Promise.withResolvers();
  await page.routeWebSocket(url => url.pathname === path + '/live', downstream => {
    firstSocket ??= downstream;
    downstream.connectToServer().onMessage(wire => {
      const frame = JSON.parse(String(wire));
      if (frame.type === 'snapshot') scopes.push(frame.draftScope);
      downstream.send(wire);
    });
  });
  await page.route(path + '/object-conversion/*', async route => {
    requests.push(route.request().postDataJSON());
    if (requests.length !== 1) return route.continue();
    const response = await route.fetch();
    await release.promise;
    await route.fulfill({ response });
  });
  try {
    await open();
    await expect(button(page, 'Convertir en forme')).toBeVisible();
    await firstSocket.close({ code: 4001, reason: 'Changement de connexion' });
    await expect.poll(() => scopes).toHaveLength(2);
    expect(scopes[1]).toBe(scopes[0]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    release.resolve();
    await expect(confirm).toBeEnabled();
    await expect(undo).toBeDisabled();
    await confirm.click();
    await expect(undo).toBeEnabled();
    expect(requests[1]).toEqual(requests[0]);
    expect((await scene()).revision).toBe(before.revision + 1);
    await undo.click();
    await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
  } finally { release.resolve(); }
});

test('withdrawing edit access discards a pending conversion and a new lease cannot confirm it', async ({ page, browser, baseURL }) => {
  const owner = await browser.newPage({ baseURL });
  try {
    const { path, scene, before, open, confirm, undo, grant } = await retryFixture(page, owner);
    const requests = [];
    await page.route(path + '/object-conversion/*', async route => {
      requests.push(route.request().postDataJSON());
      if (requests.length > 2) return route.continue();
      await route.fetch();
      await route.abort('failed');
    });
    await open();
    await expect(confirm).toBeEnabled();
    await grant('viewer');
    await expect(page.getByRole('banner').getByText('Lecture seule', { exact: true })).toBeVisible();
    await expect(confirm).toHaveCount(0);
    await grant('editor');
    await expect(button(page, 'Convertir en post-it')).toBeVisible();
    await expect(confirm).toHaveCount(0);
    await expect(undo).toBeDisabled();
    await button(page, 'Convertir en post-it').click();
    await expect.poll(async () => (await scene()).revision).toBe(before.revision + 2);
    expect(requests).toHaveLength(3);
    expect(requests[2].requestId).not.toBe(requests[0].requestId);
    expect(requests[2].target).toBe('sticky');
  } finally { await owner.close(); }
});
