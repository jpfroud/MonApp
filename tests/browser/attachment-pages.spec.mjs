import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const fileName = 'Pages de recette.pdf';
const filesTitle = 'Fichiers du tableau';
const panelTitle = 'Extraire des pages du PDF';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const extract = files => button(files, `Extraire les pages de ${fileName}`);
const placement = page => page.getByRole('region', { name: panelTitle, exact: true })
  .or(page.getByRole('dialog', { name: panelTitle, exact: true }));
const matches = (response, method, path) => response.request().method() === method && new URL(response.url()).pathname === path;

function pdfBytes() {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 3 /Kids [3 0 R 5 0 R 7 0 R] >>'];
  for (const [index, [w, h, rgb]] of [[240, 360, '0.75 0.16 0.26'], [300, 300, '0.16 0.68 0.28'], [360, 240, '0.14 0.32 0.75']].entries()) {
    const content = `${rgb} rg 0 0 ${w} ${h} re f`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${4 + index * 2} 0 R /Resources << >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  }
  let data = '%PDF-1.4\n';
  const offsets = [];
  for (const object of objects) {
    offsets.push(data.length);
    data += `${offsets.length} 0 obj\n${object}\nendobj\n`;
  }
  const start = data.length;
  data += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) data += `${String(offset).padStart(10, '0')} 00000 n \n`;
  data += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(data, 'ascii');
}

async function json(response, status = 200) {
  const received = await response;
  expect(received.status()).toBe(status);
  return received.json();
}

async function seed(page, name) {
  const { user } = await json(page.request.get('/api/auth/me'));
  const marker = { id: randomUUID(), type: 'sticky', x: -120, y: -40, w: 150, h: 100, text: 'Note déjà sur le tableau' };
  const { board } = await json(page.request.post('/api/boards/import', { data: { name, objects: [marker] } }), 201);
  const path = `/api/boards/${board.id}`;
  const before = await json(page.request.get(path));
  const accountHeaders = { 'X-MonApp-Account': user.id };
  const writeHeaders = { ...accountHeaders, 'X-MonApp-Draft-Scope': before.draftScope };
  const attachmentId = randomUUID();
  const filePath = `${path}/attachments/${attachmentId}`;
  const extractPath = `${path}/attachment-pages/${attachmentId}`;
  const bytes = pdfBytes();
  const { file } = await json(page.request.put(filePath, { data: bytes, headers: {
    ...writeHeaders, 'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.length),
    'X-MonApp-File-Name': encodeURIComponent(fileName),
  } }), 201);
  const tag = `"${file.version}"`;
  expect(file).toMatchObject({ id: attachmentId, name: fileName, mediaType: 'application/pdf', byteLength: bytes.length });
  return { board, path, before, marker, filePath, extractPath, bytes, tag, accountHeaders, writeHeaders };
}

async function openBoard(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function openFiles(page) {
  const dialog = page.getByRole('dialog', { name: filesTitle, exact: true });
  if (!await dialog.isVisible()) {
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Insérer et importer');
    await button(page, filesTitle).click();
  }
  await expect(dialog.getByRole('region', { name: 'Fichiers disponibles', exact: true })).toBeVisible();
  return dialog;
}

function trackPosts(page, path) {
  const posts = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === path) posts.push(request);
  });
  return posts;
}

async function openPlacement(page, files, fixture) {
  const [downloaded] = await Promise.all([
    page.waitForResponse(response => matches(response, 'GET', fixture.filePath)), extract(files).click(),
  ]);
  expect(downloaded.status()).toBe(200);
  expect((await downloaded.allHeaders()).etag).toBe(fixture.tag);
  expect((await downloaded.request().allHeaders())['x-monapp-account']).toBe(fixture.accountHeaders['X-MonApp-Account']);
  const panel = placement(page);
  await expect(panel.getByRole('heading', { name: panelTitle, exact: true })).toBeVisible();
  await expect(panel.getByLabel('Pages à placer', { exact: true })).toBeVisible();
  return panel;
}

function observeReader(page, path) {
  const batches = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `${path}/live`) return;
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'ops') batches.push(message.operations);
    });
  });
  return batches;
}

async function samples(page, urls) {
  return page.evaluate(async inputs => Promise.all(inputs.map(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const channels = Array.from(context.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data);
    return { ratio: canvas.width / canvas.height, channels };
  })), urls);
}

test('chosen pages from a board attachment are placed atomically and survive removal of their PDF', async ({ page, browser, baseURL }) => {
  const memberContext = await browser.newContext({ baseURL });
  try {
    const member = await memberContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Nora'), registerByApi(member, 'Camille')]);
    const fixture = await seed(page, 'Extraction dans le tableau courant');
    const { board, path, before, marker, filePath, extractPath, bytes, tag, accountHeaders, writeHeaders } = fixture;
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const readerBatches = observeReader(member, path);
    await Promise.all([openBoard(page, board.id), openBoard(member, board.id)]);
    const readerFiles = await openFiles(member);
    await expect(button(readerFiles, `Télécharger ${fileName}`)).toBeVisible();
    await expect(extract(readerFiles)).toHaveCount(0);
    await button(readerFiles, 'Fermer').click();

    const files = await openFiles(page);
    const posts = trackPosts(page, extractPath);
    const panel = await openPlacement(page, files, fixture);
    await panel.getByLabel('Pages à placer', { exact: true }).fill('3,1');
    const ready = await json(page.request.get(path));
    expect(ready.revision).toBe(before.revision);
    expect(ready.objects).toEqual([marker]);
    expect(posts).toEqual([]);
    expect(readerBatches).toEqual([]);

    const [written] = await Promise.all([
      page.waitForResponse(response => matches(response, 'POST', extractPath)), button(panel, 'Placer les pages').click(),
    ]);
    expect(written.status()).toBe(201);
    const sent = written.request();
    const headers = await sent.allHeaders();
    expect(headers).toMatchObject({ 'x-monapp-account': accountHeaders['X-MonApp-Account'],
      'x-monapp-draft-scope': writeHeaders['X-MonApp-Draft-Scope'], 'if-match': tag });
    const command = sent.postDataJSON();
    expect(command.requestId).toMatch(/^[a-f0-9-]{36}$/u);
    expect(command.pages.map(item => item.number)).toEqual([1, 3]);
    const receipt = await written.json();
    expect(receipt).toMatchObject({ firstRevision: before.revision + 1, lastRevision: before.revision + 4 });
    expect(receipt.objectIds).toHaveLength(4);
    expect(new Set(receipt.objectIds).size).toBe(4);
    await expect.poll(() => readerBatches).toHaveLength(1);
    expect(readerBatches[0].map(item => item.revision)).toEqual([1, 2, 3, 4].map(delta => before.revision + delta));
    expect(readerBatches[0].map(item => item.op.object.id)).toEqual(receipt.objectIds);

    const after = await json(member.request.get(path));
    expect(after.board.role).toBe('viewer');
    expect(after.revision).toBe(receipt.lastRevision);
    expect(after.objects[0]).toEqual(marker);
    const added = after.objects.slice(1);
    expect(added.map(object => object.id)).toEqual(receipt.objectIds);
    expect(added.map(object => object.type)).toEqual(['frame', 'image', 'frame', 'image']);
    expect([added[0].text, added[2].text]).toEqual([expect.stringMatching(/\bPage 1\b/u), expect.stringMatching(/\bPage 3\b/u)]);
    const images = [added[1], added[3]];
    for (const [index, image] of images.entries()) {
      expect(image.frameParentId).toBe(added[index * 2].id);
      expect(image.url).toMatch(/^data:image\/jpeg;base64,/u);
      expect(image).not.toHaveProperty('attachmentId');
    }
    const decoded = await samples(member, images.map(image => image.url));
    expect(decoded[0].ratio).toBeCloseTo(2 / 3, 2);
    expect(decoded[1].ratio).toBeCloseTo(1.5, 2);
    for (const [index, expected] of [[191, 41, 66, 255], [36, 82, 191, 255]].entries()) {
      for (const [channel, actual] of decoded[index].channels.entries()) expect(Math.abs(actual - expected[channel])).toBeLessThan(23);
    }
    await expect(page).toHaveURL(new RegExp(`[?&]board=${board.id}(?:&|$)`, 'u'));
    expect((await json(page.request.get('/api/boards'))).boards.map(item => item.id)).toEqual([board.id]);
    expect(await (await page.request.get(filePath, { headers: accountHeaders })).body()).toEqual(bytes);

    await expect(panel).toBeHidden();
    const reopened = await openFiles(page);
    await button(reopened, `Retirer ${fileName}`).click();
    await button(reopened, 'Confirmer le retrait').click();
    await expect(button(reopened, `Restaurer ${fileName}`)).toBeVisible();
    expect((await page.request.get(filePath, { headers: accountHeaders })).status()).toBe(404);
    expect((await json(member.request.get(path))).objects).toEqual(after.objects);
    expect((await json(page.request.get(path))).revision).toBe(receipt.lastRevision);
    expect(posts).toHaveLength(1);
  } finally { await memberContext.close(); }
});

test('cancelling and removing an attachment during preview publish no pages', async ({ page }) => {
  await registerByApi(page, 'Léa');
  const fixture = await seed(page, 'Extraction annulée');
  const { board, path, before, filePath, extractPath, tag, writeHeaders } = fixture;
  await openBoard(page, board.id);
  const posts = trackPosts(page, extractPath);
  const files = await openFiles(page);
  const first = await openPlacement(page, files, fixture);
  await button(first, 'Annuler').click();
  await expect(first).toBeHidden();
  const reopened = await openFiles(page);
  const second = await openPlacement(page, reopened, fixture);
  await json(page.request.delete(filePath, { headers: { ...writeHeaders, 'If-Match': tag } }));
  await expect(second).toBeHidden();
  expect(posts).toEqual([]);
  const after = await json(page.request.get(path));
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
});

test.describe('attachment page recovery after a connection loss', () => {
  test.use({ serviceWorkers: 'block' });

  test('an explicit retry on the reconnected board recovers the exact committed placement', async ({ page }) => {
    await registerByApi(page, 'Jules');
    const fixture = await seed(page, 'Extraction dont le reçu a été perdu');
    const { board, path, before, extractPath, writeHeaders, tag } = fixture;
    const scope = writeHeaders['X-MonApp-Draft-Scope'];
    const snapshots = [];
    const withheldBatches = [];
    let sockets = 0;
    let initialClient;
    await page.routeWebSocket(url => url.pathname === path + '/live', client => {
      const connection = ++sockets;
      const upstream = client.connectToServer();
      if (connection === 1) initialClient = client;
      upstream.onMessage(wire => {
        const message = JSON.parse(String(wire));
        if (message.type === 'snapshot') snapshots.push({ connection, scope: message.draftScope, revision: message.revision });
        if (connection === 1 && message.type === 'ops') {
          withheldBatches.push(message.operations);
          return;
        }
        client.send(wire);
      });
    });

    const requests = [];
    let lostReceipt;
    await page.route(`**${extractPath}`, async route => {
      const sent = route.request();
      if (sent.method() !== 'POST') return route.continue();
      const headers = await sent.allHeaders();
      requests.push({ body: sent.postDataJSON(), account: headers['x-monapp-account'], scope: headers['x-monapp-draft-scope'], version: headers['if-match'] });
      if (requests.length !== 1) return route.continue();
      const committed = await route.fetch();
      const received = { status: committed.status(), body: await committed.json() };
      await route.abort('failed');
      lostReceipt = received;
    });

    await openBoard(page, board.id);
    expect(snapshots[0]).toEqual({ connection: 1, scope, revision: before.revision });
    const first = await openPlacement(page, await openFiles(page), fixture);
    await first.getByLabel('Pages à placer', { exact: true }).fill('3,1');
    await button(first, 'Placer les pages').click();
    await expect.poll(() => lostReceipt?.status).toBe(201);
    const receipt = lostReceipt.body;
    expect(receipt).toMatchObject({ firstRevision: before.revision + 1, lastRevision: before.revision + 4 });
    expect(receipt.objectIds).toHaveLength(4);
    await expect.poll(() => withheldBatches).toHaveLength(1);
    expect(withheldBatches[0].map(item => item.op.object.id)).toEqual(receipt.objectIds);
    const committed = await json(page.request.get(path));
    expect(committed.revision).toBe(receipt.lastRevision);

    await initialClient.close({ code: 4001, reason: 'Interruption de recette' });
    await expect(first).toBeHidden();
    await expect.poll(() => snapshots.length).toBeGreaterThanOrEqual(2);
    expect(snapshots[1]).toEqual({ connection: 2, scope, revision: receipt.lastRevision });
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const retry = await openPlacement(page, await openFiles(page), fixture);
    await retry.getByLabel('Pages à placer', { exact: true }).fill('1, 3');
    expect(requests).toHaveLength(1);

    const [confirmed] = await Promise.all([
      page.waitForResponse(response => matches(response, 'POST', extractPath)), button(retry, 'Placer les pages').click(),
    ]);
    expect(confirmed.status()).toBe(200);
    expect(await confirmed.json()).toEqual(receipt);
    expect(requests).toHaveLength(2);
    expect(requests[1].body).toEqual(requests[0].body);
    expect(requests[1]).toMatchObject({ account: writeHeaders['X-MonApp-Account'], scope, version: tag });
    expect(requests[1].body).toMatchObject({ requestId: expect.stringMatching(/^[a-f0-9-]{36}$/u),
      x: expect.any(Number), y: expect.any(Number), pages: [{ number: 1 }, { number: 3 }] });
    const after = await json(page.request.get(path));
    expect(after.revision).toBe(committed.revision);
    expect(after.objects).toEqual(committed.objects);
    await expect(retry).toBeHidden();
    const properties = await showObjectProperties(page);
    await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue('Page 1');
  });
});
