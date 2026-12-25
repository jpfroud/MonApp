import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, undoReady } from './support.mjs';

const fileName = 'Plan déposé.pdf';
const filesDialog = page => page.getByRole('dialog', { name: 'Fichiers du tableau', exact: true });
const button = (where, name) => where.getByRole('button', { name, exact: true });

// One vector page with its own cross-reference table, so each browser exercises real PDF decoding.
function pdfBytes() {
  const page = '0.75 0.16 0.26 rg 0 0 240 360 re f';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 360] /Contents 4 0 R /Resources << >> >>',
    '<< /Length ' + page.length + ' >>\nstream\n' + page + '\nendstream',
  ];
  let pdf = '%PDF-1.4\n';
  const xref = ['0000000000 65535 f \n'];
  for (const [index, object] of objects.entries()) {
    xref.push(String(pdf.length).padStart(10, '0') + ' 00000 n \n');
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  return pdf + 'xref\n0 ' + xref.length + '\n' + xref.join('')
    + 'trailer\n<< /Size ' + xref.length + ' /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF\n';
}

async function json(response, status = 200) {
  const result = await response;
  expect(result.status()).toBe(status);
  return result.json();
}

async function board(owner, name, view) {
  const marker = { id: randomUUID(), type: 'sticky', x: -120, y: -40, w: 150, h: 100, text: 'Repère déjà sur le tableau' };
  const { board: { id } } = await json(owner.request.post('/api/boards/import', { data: { name, objects: [marker] } }), 201);
  const path = '/api/boards/' + id;
  const { user } = await json(owner.request.get('/api/auth/me'));
  const headers = { 'X-Canevif-Account': user.id };
  expect((await owner.request.put(path + '/start-view', { data: view })).status()).toBe(200);
  return {
    id, path, headers,
    scene: async () => {
      const { revision, objects, draftScope } = await json(owner.request.get(path));
      return { revision, objects, draftScope };
    },
    files: async () => (await json(owner.request.get(path + '/attachments', { headers }))).files,
  };
}

function observe(page, path) {
  let view;
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') view = message.view;
    });
  });
  page.on('request', request => {
    const pathname = new URL(request.url()).pathname;
    if ((pathname.startsWith(path + '/attachments/') || pathname.startsWith(path + '/attachment-pages/'))
      && ['PUT', 'POST'].includes(request.method())) writes.push(request.method());
  });
  return { view: () => view, writes };
}

async function open(page, fixture) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?board=' + fixture.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return page.getByTestId('board-canvas');
}

async function drag(canvas, { type = 'drop', kind = 'pdf', fraction = { x: 0.68, y: 0.65 } } = {}) {
  return canvas.evaluate((surface, payload) => {
    const transfer = new DataTransfer();
    if (payload.kind === 'url') {
      transfer.setData('text/uri-list', 'https://example.test/plan.pdf');
      transfer.setData('text/html', '<a href="https://example.test/plan.pdf">PDF</a>');
    } else {
      transfer.items.add(new File([payload.bytes], payload.fileName, { type: 'application/pdf' }));
      if (payload.kind === 'multiple') {
        transfer.items.add(new File([payload.bytes], 'Deuxième plan.pdf', { type: 'application/pdf' }));
      }
    }
    if (payload.type === 'dragover') {
      // Browsers expose advertised types while holding the file data in protected mode.
      Object.defineProperty(transfer, 'files', { value: new DataTransfer().files });
      for (const item of transfer.items) Object.defineProperty(item, 'getAsFile', { value: () => null });
    }
    const box = surface.getBoundingClientRect();
    const x = Math.round(box.width * payload.fraction.x);
    const y = Math.round(box.height * payload.fraction.y);
    const event = new DragEvent(payload.type, {
      dataTransfer: transfer, bubbles: true, cancelable: true, clientX: box.x + x, clientY: box.y + y,
    });
    surface.dispatchEvent(event);
    return { handled: event.defaultPrevented, offsetX: x - box.width / 2, offsetY: y - box.height / 2 };
  }, { type, kind, fraction, bytes: pdfBytes(), fileName });
}

function isResponse(response, method, path) {
  return response.request().method() === method && new URL(response.url()).pathname.startsWith(path);
}

test('a dropped PDF becomes a tile where it falls, and its page is extracted beside it', async ({ page }) => {
  await registerByApi(page, 'Membre PDF déposé');
  const startView = { x: 310, y: -235, zoom: 1.65 };
  const fixture = await board(page, 'PDF déposé sous le pointeur', startView);
  const { view, writes } = observe(page, fixture.path);
  const canvas = await open(page, fixture);
  await expect.poll(view).toMatchObject(startView);
  const before = await fixture.scene();

  expect((await drag(canvas, { type: 'dragover' })).handled).toBe(true);
  expect(await fixture.files()).toEqual([]);
  expect(writes).toEqual([]);

  const camera = view();
  const drop = await drag(canvas);
  expect(drop.handled).toBe(true);
  const center = { x: camera.x + drop.offsetX / camera.zoom, y: camera.y + drop.offsetY / camera.zoom };
  expect(Math.hypot(center.x - camera.x, center.y - camera.y)).toBeGreaterThan(50);
  await expect.poll(async () => (await fixture.scene()).objects.length).toBe(before.objects.length + 1);
  const [file, ...others] = await fixture.files();
  expect(others).toEqual([]);
  expect(file).toMatchObject({ name: fileName, mediaType: 'application/pdf', byteLength: pdfBytes().length });
  const tile = (await fixture.scene()).objects[1];
  expect(tile).toMatchObject({ type: 'video', attachmentId: file.id, text: fileName });
  expect(Math.abs(tile.x + tile.w / 2 - center.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(tile.y + tile.h / 2 - center.y)).toBeLessThanOrEqual(1);
  expect(writes).toEqual(['PUT']);

  await button(page, 'Extraire les pages').click();
  await expect(page.getByLabel('Pages à placer', { exact: true })).toHaveValue('1');
  await button(page, 'Placer les pages').click();
  await expect.poll(async () => (await fixture.scene()).objects.length).toBe(before.objects.length + 3);
  const after = await fixture.scene();
  expect(after.objects.slice(0, 2)).toEqual([...before.objects, tile]);
  const [frame, pageImage] = after.objects.slice(2);
  expect(frame.type).toBe('frame');
  expect(pageImage).toMatchObject({ type: 'image', frameParentId: frame.id, url: expect.stringMatching(/^data:image\/jpeg;base64,/u) });
  expect(frame.x).toBeGreaterThanOrEqual(tile.x + tile.w);
  expect(writes).toEqual(['PUT']);

  // La tuile est ici : une seule annulation ne retire que les pages.
  await undoReady(page);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await fixture.scene()).objects).toEqual([...before.objects, tile]);
});

test('several PDFs sit side by side, an address stays a card, readers and drops off the canvas write nothing', async ({ page: owner, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(owner, 'PDF droits'), registerByApi(reader, 'PDF lecture')]);
    const startView = { x: 0, y: 0, zoom: 1 };
    const fixture = await board(owner, 'PDF refusés', startView);
    await grantByApi(owner, fixture.id, readerEmail, 'viewer');
    const before = await fixture.scene();
    const ownerEvents = observe(owner, fixture.path);
    const readerEvents = observe(reader, fixture.path);
    const [ownerCanvas, readerCanvas] = await Promise.all([open(owner, fixture), open(reader, fixture)]);
    await expect.poll(ownerEvents.view).toMatchObject(startView);
    await expect.poll(readerEvents.view).toBeTruthy();

    for (const kind of ['pdf', 'url']) expect((await drag(readerCanvas, { kind })).handled).toBe(true);
    await expect(filesDialog(reader)).toBeHidden();
    expect(await fixture.files()).toEqual([]);
    expect(await fixture.scene()).toEqual(before);

    // L’adresse d’un PDF n’en est pas un : elle devient une carte (lot 23), sans fichier ni téléchargement.
    const outside = [];
    owner.on('request', request => { if (new URL(request.url()).hostname === 'example.test') outside.push(request.url()); });
    expect((await drag(ownerCanvas, { kind: 'url' })).handled).toBe(true);
    await expect(filesDialog(owner)).toBeHidden();
    await expect.poll(async () => (await fixture.scene()).objects).toEqual([
      ...before.objects,
      expect.objectContaining({ type: 'rect', text: 'Plan.pdf\nexample.test', linkUrl: 'https://example.test/plan.pdf' }),
    ]);
    expect(await fixture.files()).toEqual([]);
    expect(outside).toEqual([]);

    expect((await drag(ownerCanvas, { kind: 'multiple', fraction: { x: 0.5, y: 0.7 } })).handled).toBe(true);
    await expect.poll(async () => (await fixture.scene()).objects.length).toBe(4);
    const [first, second] = (await fixture.scene()).objects.slice(2).sort((a, b) => a.x - b.x);
    expect(first.x + first.w).toBeLessThanOrEqual(second.x);
    expect([first.text, second.text]).toEqual([fileName, 'Deuxième plan.pdf']);
    expect(ownerEvents.writes).toEqual(['PUT', 'PUT']);

    expect((await owner.request.patch(fixture.path + '/appearance/canvas-bounds', {
      headers: fixture.headers,
      data: { draftScope: before.draftScope, expectedVersion: 0, bounds: { width: 460, height: 620 } },
    })).status()).toBe(200);
    await open(owner, fixture);
    const bounded = await fixture.scene();
    expect((await drag(ownerCanvas, { fraction: { x: 0.02, y: 0.5 } })).handled).toBe(true);
    await expect(filesDialog(owner)).toBeHidden();
    await expect(owner.getByText('Déposez à l’intérieur du canevas', { exact: false })).toBeVisible();
    expect(await fixture.scene()).toEqual(bounded);
    expect(ownerEvents.writes).toEqual(['PUT', 'PUT']);
    expect(readerEvents.writes).toEqual([]);
    await expect(owner).toHaveURL(new RegExp('[?&]board=' + fixture.id + '(?:&|$)', 'u'));
  } finally { await readerContext.close(); }
});
