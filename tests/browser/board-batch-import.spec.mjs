import { expect, test } from '@playwright/test';
import { cyclicDrawioFixture, drawioDocumentationUrl, groupedBatchDrawioFixture } from './fixtures/drawio.mjs';
import { visioFixture, visioFixtureText, visioFixtureTitles, visioJpegFixture, visioPngFixture } from './fixtures/visio.mjs';
import { registerByApi, chooseLibraryImport } from './support.mjs';

const importPath = '/api/boards/import-batch';
const title = 'Importer des diagrammes en lot';
const choice = (scope, name) => scope.getByRole('button', { name, exact: true });

function pdf() {
  const stream = content => `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`;
  const parts = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 220 330] /Resources << >> /Contents 5 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 330 220] /Resources << >> /Contents 6 0 R >>',
    stream('0.78 0.22 0.19 rg 0 0 220 330 re f'),
    stream('0.16 0.67 0.27 rg 0 0 330 220 re f'),
  ];
  let document = '%PDF-1.4\n';
  const positions = [];
  for (const [index, part] of parts.entries()) {
    positions.push(Buffer.byteLength(document));
    document += `${index + 1} 0 obj\n${part}\nendobj\n`;
  }
  const reference = Buffer.byteLength(document);
  document += `xref\n0 ${positions.length + 1}\n0000000000 65535 f \n`;
  for (const position of positions) document += `${String(position).padStart(10, '0')} 00000 n \n`;
  document += `trailer\n<< /Size ${positions.length + 1} /Root 1 0 R >>\nstartxref\n${reference}\n%%EOF\n`;
  return Buffer.from(document, 'ascii');
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function organization(owner, reader) {
  const { user } = await json(await owner.request.get('/api/auth/me'));
  const { user: observer } = await json(await reader.request.get('/api/auth/me'));
  const extra = { headers: { 'X-MonApp-Account': user.id } };
  const { organization } = await json(await owner.request.post('/api/organizations', { ...extra, data: { name: 'Atelier importé' } }), 201);
  const root = `/api/organizations/${organization.id}`;
  const { space } = await json(await owner.request.post(`${root}/spaces`, { ...extra, data: { name: 'Espace de dépôt' } }), 201);
  const { token } = await json(await owner.request.post(`${root}/invites`, extra), 201);
  await json(await reader.request.post('/api/organization-invites/redeem', { data: { token }, headers: { 'X-MonApp-Account': observer.id } }));
  await json(await owner.request.put(`/api/spaces/${space.id}/members/${observer.id}`, { ...extra, data: { role: 'viewer' } }));
  return { organization, space, owner: user };
}

async function pixels(page, images) {
  return page.evaluate(async urls => Promise.all(urls.map(async url => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const width = canvas.width = image.naturalWidth;
    const height = canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return { width, height, colors: Array.from(context.getImageData(Math.floor(width / 2), Math.floor(height / 2), 1, 1).data) };
  })), images);
}

test('Visio keeps one conversion active when switching from an individual import to a batch', async ({ page }) => {
  await registerByApi(page, 'Noémie Visio');
  await page.addInitScript(() => {
    const jpegUrls = new Set();
    let releaseFirst;
    const first = new Promise(resolve => { releaseFirst = resolve; });
    const probe = { entered: 0, active: 0, peak: 0, filesRead: [], releaseFirst };
    window.visioConversionProbe = probe;
    const readFile = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function (...args) {
      const buffer = await Reflect.apply(readFile, this, args);
      probe.filesRead.push(this.name);
      return buffer;
    };
    const objectUrl = URL.createObjectURL;
    URL.createObjectURL = function (blob) {
      const url = Reflect.apply(objectUrl, this, [blob]);
      if (blob?.type === 'image/jpeg') jpegUrls.add(url);
      return url;
    };
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = async function (...args) {
      if (!jpegUrls.has(this.src)) return Reflect.apply(decode, this, args);
      const waiting = ++probe.entered === 1;
      probe.peak = Math.max(probe.peak, ++probe.active);
      try {
        const result = await Reflect.apply(decode, this, args);
        if (waiting) await first;
        return result;
      } finally { probe.active--; }
    };
  });
  await page.goto('/');
  const writes = [];
  page.on('request', request => {
    if (request.method() === 'POST' && ['/api/boards/import', importPath].includes(new URL(request.url()).pathname)) writes.push(request);
  });
  const file = (name, progressive) => ({ name, mimeType: 'application/vnd.ms-visio.drawing',
    buffer: Buffer.from(visioFixture({ embeddedJpeg: { bytes: visioJpegFixture({ progressive }) } })) });
  await chooseLibraryImport(page, 'Visio');
  const individual = page.getByRole('dialog', { name: 'Importer un dessin Visio', exact: true });
  const batch = page.getByRole('dialog', { name: title, exact: true });
  try {
    await individual.getByLabel('Fichier Visio', { exact: true }).setInputFiles(file('individuel.vsdx', true));
    await page.waitForFunction(() => window.visioConversionProbe.entered === 1);
    await choice(individual, 'Annuler').click();
    await expect(individual).toHaveCount(0);
    await chooseLibraryImport(page, 'Diagrammes en lot');
    await batch.getByLabel('Fichiers PDF, Visio, Mermaid et Draw.io', { exact: true }).setInputFiles(file('lot.vsdx', false));
    const row = batch.getByRole('listitem').filter({ hasText: 'lot.vsdx' });
    await expect(row.getByRole('status')).toHaveText('Préparation du fichier…');
    await page.waitForFunction(() => window.visioConversionProbe.filesRead.includes('lot.vsdx'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.evaluate(() => window.visioConversionProbe.entered)).toBe(1);
    await expect(choice(batch, 'Importer les tableaux')).toBeDisabled();

    await page.evaluate(() => window.visioConversionProbe.releaseFirst());
    await expect(row.getByRole('img')).toBeVisible();
    await expect(choice(batch, 'Importer les tableaux')).toBeEnabled();
    expect(await page.evaluate(() => {
      const { entered, active, peak } = window.visioConversionProbe;
      return { entered, active, peak };
    })).toEqual({ entered: 2, active: 0, peak: 1 });
    expect(writes).toEqual([]);
  } finally {
    await page.evaluate(() => window.visioConversionProbe.releaseFirst());
  }
});

test('an authenticated PDF and Visio batch lands in one selected space and recovers its lost receipt', async ({ page, browser, baseURL }) => {
  test.setTimeout(100_000);
  const readerContext = await browser.newContext({ baseURL });
  const outsideContext = await browser.newContext({ baseURL });
  try {
    const [reader, outsider] = await Promise.all([readerContext.newPage(), outsideContext.newPage()]);
    await Promise.all([registerByApi(page, 'Lou Import'), registerByApi(reader, 'Ari Lecture'), registerByApi(outsider, 'Mina Autre compte')]);
    const { organization: tenant, space, owner } = await organization(page, reader);
    await page.goto('/');
    await page.getByRole('combobox', { name: 'Organisation', exact: true }).selectOption(tenant.id);
    await choice(page, space.name).click();
    await reader.goto('/');
    await reader.getByRole('combobox', { name: 'Organisation', exact: true }).selectOption(tenant.id);
    await choice(reader, space.name).click();
    await expect(choice(reader, 'Nouveau tableau')).toBeDisabled();
    const readerImport = choice(reader, 'Importer');
    await readerImport.click();
    const readerChoices = reader.getByRole('dialog', { name: 'Choisir un format d’import', exact: true });
    await expect(choice(readerChoices, 'Tableau Canevif (JSON)')).toBeEnabled();
    await expect(choice(readerChoices, 'Diagrammes en lot')).toBeDisabled();
    await choice(readerChoices, 'Annuler').click();
    await expect(readerImport).toBeFocused();
    await chooseLibraryImport(page, 'Diagrammes en lot');
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    const fileInput = dialog.getByLabel('Fichiers PDF, Visio, Mermaid et Draw.io', { exact: true });
    const list = dialog.getByRole('list', { name: 'Fichiers à importer', exact: true });
    const submit = choice(dialog, 'Importer les tableaux');
    await expect(dialog.getByText(space.name, { exact: false })).toBeVisible();
    await expect(submit).toBeDisabled();
    const writes = [];
    const abandonRequests = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname !== importPath) return;
      if (request.method() === 'POST') writes.push(request);
      if (request.method() === 'DELETE') abandonRequests.push(request);
    });
    await fileInput.setInputFiles({ name: 'archive-abimee.vsdx', mimeType: 'application/vnd.ms-visio.drawing', buffer: Buffer.from('Dessin de test incomplet') });
    const invalid = list.getByRole('listitem').filter({ hasText: 'archive-abimee.vsdx' });
    await expect(invalid.getByRole('alert')).toBeVisible();
    await expect(submit).toBeDisabled();
    await choice(invalid, 'Retirer archive-abimee.vsdx').click();

    const files = [
      { name: 'pages.pdf', mimeType: 'application/pdf', buffer: pdf() },
      { name: 'dessin.vsdx', mimeType: 'application/vnd.ms-visio.drawing', buffer: Buffer.from(visioFixture({ embeddedPng: true })) },
    ];
    const names = ['Pages de recette PDF', 'Dessin de recette Visio'];
    const damaged = { name: 'png-abime.vsdx', mimeType: 'application/vnd.ms-visio.drawing',
      buffer: Buffer.from(visioFixture({ embeddedPng: { bytes: visioPngFixture({ corruptPixels: true }) } })) };
    await fileInput.setInputFiles([...files, damaged]);
    await expect(list.getByRole('listitem')).toHaveCount(3);
    for (const [index, { name }] of files.entries()) {
      const row = list.getByRole('listitem').filter({ hasText: name });
      await expect(row.getByText('2 pages', { exact: true })).toBeVisible();
      await row.getByRole('textbox', { name: `Nom du tableau pour ${name}`, exact: true }).fill(names[index]);
    }
    const imagePreview = list.getByRole('img', { name: 'Aperçu de dessin.vsdx', exact: true });
    await expect(imagePreview).toBeVisible();
    await expect.poll(() => imagePreview.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
    const damagedRow = list.getByRole('listitem').filter({ hasText: damaged.name });
    await expect(damagedRow.getByRole('alert')).toContainText(/image PNG.*invalide/u);
    await expect(damagedRow.getByRole('img')).toHaveCount(0);
    await expect(submit).toBeDisabled();
    expect(writes).toHaveLength(0);
    const listing = async actor => (await json(await actor.request.get('/api/boards'))).boards;
    expect(await listing(reader)).toEqual([]);
    await choice(damagedRow, `Retirer ${damaged.name}`).click();
    await expect(submit).toBeEnabled();
    await expect(imagePreview).toBeVisible();

    // The original response is committed and readable on the server. Simulate the interrupted client response in all engines.
    await page.evaluate(path => {
      const original = window.fetch.bind(window);
      window.batchImportResults = [];
      window.fetch = async (url, init) => {
        const response = await original(url, init);
        if (init?.method !== 'POST' || new URL(url instanceof Request ? url.url : url, location.href).pathname !== path) return response;
        const body = JSON.parse(init.body);
        window.batchImportResults.push({ request: body, status: response.status, receipt: await response.clone().json(),
          actor: new Headers(init.headers).get('X-MonApp-Account') });
        if (window.batchImportResults.length === 1) throw new TypeError('Réponse de recette perdue.');
        return response;
      };
    }, importPath);
    await submit.click();
    await expect(dialog.getByText('La confirmation n’a pas été reçue. Réessayez le même import.', { exact: true })).toBeVisible();
    const first = (await page.evaluate(() => window.batchImportResults))[0];
    expect(first.status).toBe(201);
    expect(first.actor).toBe(owner.id);
    expect(first.request.importId).toMatch(/^[0-9a-f-]{36}$/u);
    expect(first.request.spaceId).toBe(space.id);
    expect(first.request.boards.map(board => board.name)).toEqual(names);
    expect(first.receipt.boards.map(board => [board.name, board.spaceId, board.organizationId])).toEqual(
      names.map(name => [name, space.id, tenant.id]));
    const importedIds = first.receipt.boards.map(board => board.id);
    expect((await listing(reader)).map(board => board.id).sort()).toEqual(importedIds.toSorted());

    const currentNames = ['Pages PDF révisées', names[1]];
    const { board: renamed } = await json(await page.request.patch(`/api/boards/${importedIds[0]}`, { data: { name: currentNames[0] } }));
    expect(renamed).toMatchObject({ id: importedIds[0], name: currentNames[0] });

    await choice(dialog, 'Réessayer l’import').click();
    await expect(dialog.getByText('2 tableaux importés.', { exact: true })).toBeVisible();
    const resultList = dialog.getByRole('list', { name: 'Tableaux importés', exact: true });
    await expect(resultList.getByRole('listitem')).toHaveText(currentNames);
    const attempts = await page.evaluate(() => window.batchImportResults);
    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toEqual(first);
    expect(attempts[1]).toMatchObject({ status: 201, actor: first.actor });
    expect(attempts[1].request).toEqual(first.request);
    expect(attempts[1].receipt.boards.map(({ id, name }) => [id, name])).toEqual(importedIds.map((id, index) => [id, currentNames[index]]));
    expect(writes).toHaveLength(2);
    await choice(dialog, 'Terminé').click();
    await expect(dialog).toBeHidden();
    expect(abandonRequests).toHaveLength(0);
    for (const name of currentNames) await expect(page.locator('.board-card').getByText(name, { exact: true })).toBeVisible();
    await expect(page.locator('.board-card').getByText(names[0], { exact: true })).toHaveCount(0);

    const [pages, drawing] = await Promise.all(first.receipt.boards.map(async ({ id }) => {
      expect((await outsider.request.get(`/api/boards/${id}`)).status()).toBe(404);
      const scene = await json(await reader.request.get(`/api/boards/${id}`));
      expect(scene.revision).toBe(0);
      expect(scene.board.role).toBe('viewer');
      expect(scene.draftScope).toBeUndefined();
      return scene.objects;
    }));
    const pdfFrames = pages.filter(object => object.type === 'frame');
    expect(pdfFrames.map(frame => frame.text)).toEqual(['Page 1', 'Page 2']);
    const images = pdfFrames.map(frame => {
      const children = pages.filter(object => object.frameParentId === frame.id);
      expect(children).toHaveLength(1);
      expect(children[0].type).toBe('image');
      expect(children[0].url).toMatch(/^data:image\/jpeg;base64,/u);
      return children[0].url;
    });
    const [red, green] = await pixels(page, images);
    expect(red.width).toBeLessThan(red.height);
    expect(green.width).toBeGreaterThan(green.height);
    expect(red.colors[0]).toBeGreaterThan(red.colors[1] + 80);
    expect(green.colors[1]).toBeGreaterThan(green.colors[0] + 80);

    const visioFrames = drawing.filter(object => object.type === 'frame');
    expect(visioFrames.map(frame => frame.text)).toEqual(visioFixtureTitles);
    expect(drawing.find(object => object.text === visioFixtureText)).toMatchObject({ type: 'text', frameParentId: visioFrames[0].id });
    expect(drawing.find(object => object.type === 'connector')).toMatchObject({ frameParentId: visioFrames[0].id,
      fromId: drawing.find(object => object.text === 'Dossier reçu').id, toId: drawing.find(object => object.text === 'Valider le dossier').id });
    const drawingImages = drawing.filter(object => object.type === 'image');
    expect(drawingImages).toHaveLength(1);
    expect(drawingImages[0]).toMatchObject({ frameParentId: visioFrames[0].id, url: expect.stringMatching(/^data:image\/(?:png|webp);base64,/u) });
    const [bitmap] = await pixels(page, [drawingImages[0].url]);
    expect([bitmap.width, bitmap.height]).toEqual([24, 18]);
    expect((await listing(reader)).map(board => board.id).sort()).toEqual(importedIds.toSorted());
  } finally {
    await Promise.all([readerContext.close(), outsideContext.close()]);
  }
});

async function jpegBatchRoundTrip(page, progressive) {
  await registerByApi(page, 'Lou Import JPEG');
  await page.goto('/');
  await chooseLibraryImport(page, 'Diagrammes en lot');
  const dialog = page.getByRole('dialog', { name: title, exact: true });
  const input = dialog.getByLabel('Fichiers PDF, Visio, Mermaid et Draw.io', { exact: true });
  const valid = 'photo-embarquee.vsdx';
  const invalid = progressive ? 'photo-scan-incoherent.vsdx' : 'photo-tronquee.vsdx';
  const submit = choice(dialog, 'Importer les tableaux');
  const posts = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === importPath) posts.push(request);
  });
  const source = (name, embeddedJpeg) => ({
    name, mimeType: 'application/vnd.ms-visio.drawing', buffer: Buffer.from(visioFixture({ embeddedJpeg })),
  });
  const malformed = progressive ? { progressive: true, invalidProgressiveScan: true } : { truncated: true };
  await input.setInputFiles([
    source(valid, { bytes: visioJpegFixture({ progressive }) }),
    source(invalid, { bytes: visioJpegFixture(malformed) }),
  ]);
  const list = dialog.getByRole('list', { name: 'Fichiers à importer', exact: true });
  const good = list.getByRole('img', { name: `Aperçu de ${valid}`, exact: true });
  const bad = list.getByRole('listitem').filter({ hasText: invalid });
  await expect(good).toBeVisible();
  await expect(bad.getByRole('alert')).toContainText(/image JPEG.*invalide/u);
  await expect(bad.getByRole('img')).toHaveCount(0);
  await expect(submit).toBeDisabled();
  expect(posts).toHaveLength(0);
  expect((await json(await page.request.get('/api/boards'))).boards).toEqual([]);
  await choice(bad, `Retirer ${invalid}`).click();
  await expect(good).toBeVisible();
  const receipt = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === importPath);
  await submit.click();
  const { boards } = await json(await receipt, 201);
  expect(boards).toHaveLength(1);
  await page.reload();
  const { objects } = await json(await page.request.get(`/api/boards/${boards[0].id}`));
  const images = objects.filter(object => object.type === 'image');
  expect(images).toHaveLength(1);
  const [bitmap] = await pixels(page, [images[0].url]);
  expect([bitmap.width, bitmap.height]).toEqual([24, 18]);
  expect(posts).toHaveLength(1);
}

test('a truncated JPEG blocks the batch while a valid Visio JPEG remains ready', async ({ page }) => {
  await jpegBatchRoundTrip(page, false);
});

test('a malformed late scan blocks a mixed progressive JPEG batch before any creation', async ({ page }) => {
  await jpegBatchRoundTrip(page, true);
});

test('abandoning an uncertain batch holds the original import ID until the server confirms', async ({ page }) => {
  test.setTimeout(100_000);
  await registerByApi(page, 'Lou Annulation de lot');
  const { user } = await json(await page.request.get('/api/auth/me'));
  const { board: existing } = await json(await page.request.post('/api/boards', { data: { name: 'Tableau témoin avant annulation' } }), 201);
  await page.goto('/');
  const opener = choice(page, 'Importer');
  const dialog = page.getByRole('dialog', { name: title, exact: true });
  const files = dialog.getByLabel('Fichiers PDF, Visio, Mermaid et Draw.io', { exact: true });

  // A temporary POST failure leaves the outcome uncertain without creating a small, immediate import.
  // The second DELETE goes to the real API. The server test uses a reservation with staged rows.
  await page.evaluate(path => {
    const fetchOriginal = window.fetch.bind(window);
    const firstDelete = new Promise(resolve => { window.finishFirstBatchDelete = resolve; });
    window.batchCancellationTrace = [];
    window.fetch = async (url, init) => {
      const method = init?.method;
      if (method !== 'POST' && method !== 'DELETE') return fetchOriginal(url, init);
      const target = new URL(url instanceof Request ? url.url : url, location.href).pathname;
      if (target !== path) return fetchOriginal(url, init);
      const body = JSON.parse(init.body);
      const { importId, boards } = body;
      const attempt = { method, importId, actor: new Headers(init.headers).get('X-MonApp-Account'),
        ...(boards ? { names: boards.map(board => board.name) } : {}), fields: Object.keys(body).sort() };
      window.batchCancellationTrace.push(attempt);
      const isFirstDelete = method === 'DELETE' && window.batchCancellationTrace.filter(request => request.method === 'DELETE').length === 1;
      if (method === 'POST' || isFirstDelete) {
        if (isFirstDelete) await firstDelete;
        attempt.status = 503;
        return new Response(JSON.stringify({ code: 'temporarily_unavailable', message: 'Réponse temporaire de recette.' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } });
      }
      const response = await fetchOriginal(url, init);
      attempt.status = response.status;
      attempt.receipt = await response.clone().json();
      return response;
    };
  }, importPath);
  const trace = () => page.evaluate(() => window.batchCancellationTrace);
  const library = async () => (await json(await page.request.get('/api/boards'))).boards.map(board => board.id);

  await chooseLibraryImport(page, 'Diagrammes en lot');
  await expect(files).toBeVisible();
  await choice(dialog, 'Annuler').click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  expect(await trace()).toEqual([]);

  await chooseLibraryImport(page, 'Diagrammes en lot');
  await expect(files).toBeVisible();
  await files.setInputFiles({ name: 'dessin-en-attente.vsdx', mimeType: 'application/vnd.ms-visio.drawing', buffer: Buffer.from(visioFixture()) });
  const submit = choice(dialog, 'Importer les tableaux');
  await expect(submit).toBeEnabled();
  expect(await trace()).toEqual([]);
  await submit.click();
  await expect(dialog.getByText('La confirmation n’a pas été reçue. Réessayez le même import.', { exact: true })).toBeVisible();
  const [post] = await trace();
  expect(post).toMatchObject({ method: 'POST', actor: user.id, status: 503, names: ['dessin-en-attente'] });
  expect(post.importId).toMatch(/^[0-9a-f-]{36}$/u);
  expect(await library()).toEqual([existing.id]);

  await page.keyboard.press('Escape');
  await expect(dialog.getByText('Libération du lot…', { exact: true })).toBeVisible();
  const retry = choice(dialog, 'Réessayer l’abandon');
  await expect(retry).toBeDisabled();
  await expect(choice(dialog, 'Fermer')).toBeDisabled();
  await expect.poll(async () => (await trace()).map(({ method }) => method)).toEqual(['POST', 'DELETE']);
  await page.keyboard.press('Escape');
  expect(await trace()).toHaveLength(2);
  await page.evaluate(() => window.finishFirstBatchDelete());

  await expect(dialog.getByRole('alert')).toHaveText('L’abandon du lot n’a pas été confirmé. Réessayez l’abandon.');
  await expect(retry).toBeEnabled();
  await expect(retry).toBeFocused();
  await expect(files).toBeDisabled();
  await expect(choice(dialog, 'Réessayer l’import')).toHaveCount(0);
  expect(await library()).toEqual([existing.id]);
  await retry.click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  expect(await trace()).toEqual([
    post,
    { method: 'DELETE', importId: post.importId, actor: user.id, fields: ['importId'], status: 503 },
    { method: 'DELETE', importId: post.importId, actor: user.id, fields: ['importId'], status: 200, receipt: { abandoned: false } },
  ]);
  expect(await library()).toEqual([existing.id]);
  await expect(page.locator('.board-card').getByText(existing.name, { exact: true })).toBeVisible();
  await expect(page.locator('.board-card').getByText('dessin-en-attente', { exact: true })).toHaveCount(0);
});

test('a mixed Visio, Mermaid and Draw.io batch preserves previews, native graphs, access and receipt order', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  const outsideContext = await browser.newContext({ baseURL });
  try {
    const [reader, outsider] = await Promise.all([readerContext.newPage(), outsideContext.newPage()]);
    await Promise.all([registerByApi(page, 'Lou Lot Diagrammes'), registerByApi(reader, 'Ari Lecture'), registerByApi(outsider, 'Mina Autre compte')]);
    const { organization: tenant, space, owner } = await organization(page, reader);
    await page.addInitScript(() => {
      const read = File.prototype.arrayBuffer;
      window.drawioBatchReads = [];
      window.drawioBatchPreviews = new Map();
      const objectUrl = URL.createObjectURL;
      URL.createObjectURL = function (blob) {
        const url = Reflect.apply(objectUrl, this, [blob]);
        if (blob?.type.startsWith('image/svg+xml')) window.drawioBatchPreviews.set(url, blob);
        return url;
      };
      File.prototype.arrayBuffer = function (...args) {
        if (/\.drawio$/iu.test(this.name)) window.drawioBatchReads.push(this.name);
        return Reflect.apply(read, this, args);
      };
    });
    await page.goto('/');
    await page.getByRole('combobox', { name: 'Organisation', exact: true }).selectOption(tenant.id);
    await choice(page, space.name).click();
    await chooseLibraryImport(page, 'Diagrammes en lot');
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    const files = dialog.getByLabel('Fichiers PDF, Visio, Mermaid et Draw.io', { exact: true });
    const list = dialog.getByRole('list', { name: 'Fichiers à importer', exact: true });
    const submit = choice(dialog, 'Importer les tableaux');
    let writes = 0;
    const external = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (request.method() === 'POST' && url.pathname === importPath) writes++;
      if (['http:', 'https:'].includes(url.protocol) && url.origin !== new URL(baseURL).origin) external.push(url.origin);
    });
    const file = (name, source) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(source) });
    const visio = { name: 'dessin.vsdx', mimeType: 'application/vnd.ms-visio.drawing', buffer: Buffer.from(visioFixture()) };
    const tree = file('Équipe.MMD', '\uFEFFmindmap\n  Racine\n    Préparer\n      Valider');
    const flow = file('liaisons.mermaid', 'flowchart LR\nA[Départ] --> B[Arrivée]');
    const syntax = file('branches-incohérentes.mermaid', 'mindmap\nRacine\nAutre');
    const encoding = file('octets-illisibles.mmd', [0xc3, 0x28]);
    const grouped = file('groupes.DRAWIO', groupedBatchDrawioFixture);
    const cyclic = file('cycle.drawio', cyclicDrawioFixture);
    const oversized = file('volumineux.drawio', Buffer.alloc(2 * 1024 ** 2 + 1, 32));
    await files.setInputFiles([visio, tree, flow, grouped, syntax, encoding, cyclic, oversized]);
    await expect(list.getByRole('listitem')).toHaveCount(8);
    const row = name => list.getByRole('listitem').filter({ hasText: name });
    for (const [source, summary] of [[visio, '2 pages'], [tree, '3 nœuds, 2 branches'], [flow, '2 formes, 1 lien'], [grouped, '2 pages']]) {
      await expect(row(source.name).getByText(summary, { exact: true })).toBeVisible();
      const image = row(source.name).getByRole('img', { name: `Aperçu de ${source.name}`, exact: true });
      await expect.poll(() => image.evaluate(node => node.complete && node.naturalWidth > 0)).toBe(true);
    }
    const groupedPreview = row(grouped.name).getByRole('img', { name: `Aperçu de ${grouped.name}`, exact: true });
    const svg = await groupedPreview.evaluate(node => window.drawioBatchPreviews.get(node.src).text());
    expect(svg).toContain('Circuit groupé');
    expect(svg).not.toContain('Annexe Draw.io');
    expect(svg).not.toContain('Objet de la seconde page');
    expect(svg).not.toContain(drawioDocumentationUrl);
    expect(svg).not.toMatch(/<a[\s>]/u);
    await expect(row(syntax.name).getByRole('alert')).toHaveText(/Ligne 3 — .*racine/u);
    await expect(row(encoding.name).getByRole('alert')).toContainText('UTF-8');
    await expect(row(syntax.name).getByRole('img')).toHaveCount(0);
    await expect(row(encoding.name).getByRole('img')).toHaveCount(0);
    await expect(row(cyclic.name).getByRole('alert')).toContainText('contient un cycle');
    await expect(row(oversized.name).getByRole('alert')).toContainText('2 Mio');
    await expect(row(cyclic.name).getByRole('img')).toHaveCount(0);
    await expect(row(oversized.name).getByRole('img')).toHaveCount(0);
    expect(await page.evaluate(() => window.drawioBatchReads)).toEqual([grouped.name, cyclic.name]);
    await expect(submit).toBeDisabled();
    expect(writes).toBe(0);
    expect((await json(await reader.request.get('/api/boards'))).boards).toEqual([]);
    await choice(row(syntax.name), `Retirer ${syntax.name}`).click();
    await expect(submit).toBeDisabled();
    await choice(row(encoding.name), `Retirer ${encoding.name}`).click();
    await expect(submit).toBeDisabled();
    await choice(row(cyclic.name), `Retirer ${cyclic.name}`).click();
    await expect(submit).toBeDisabled();
    await choice(row(oversized.name), `Retirer ${oversized.name}`).click();
    await expect(submit).toBeEnabled();

    await page.evaluate(path => {
      const original = window.fetch.bind(window);
      window.mermaidBatch = [];
      window.fetch = async (input, init) => {
        const response = await original(input, init);
        if (init?.method !== 'POST' || new URL(input instanceof Request ? input.url : input, location.href).pathname !== path) return response;
        window.mermaidBatch.push({ body: JSON.parse(init.body), status: response.status, receipt: await response.clone().json(),
          account: new Headers(init.headers).get('X-MonApp-Account') });
        if (window.mermaidBatch.length === 1) throw new TypeError('Réponse de recette perdue.');
        return response;
      };
    }, importPath);
    await submit.click();
    await expect(dialog.getByText('La confirmation n’a pas été reçue. Réessayez le même import.', { exact: true })).toBeVisible();
    await choice(dialog, 'Réessayer l’import').click();
    await expect(dialog.getByRole('status')).toHaveText('4 tableaux importés.');
    const names = ['dessin', 'Équipe', 'liaisons', 'groupes'];
    await expect(dialog.getByRole('list', { name: 'Tableaux importés', exact: true }).getByRole('listitem')).toHaveText(names);
    const [first, retry] = await page.evaluate(() => window.mermaidBatch);
    expect(first).toMatchObject({ account: owner.id, status: 201, body: { spaceId: space.id } });
    expect(first.body.boards.map(({ name }) => name)).toEqual(names);
    expect(retry).toEqual(first);
    expect(writes).toBe(2);
    const listing = (await json(await reader.request.get('/api/boards'))).boards;
    expect(listing.map(({ id }) => id).sort()).toEqual(first.receipt.boards.map(({ id }) => id).sort());
    await page.reload();
    const scenes = await Promise.all(first.receipt.boards.map(async ({ id }) => {
      expect((await outsider.request.get(`/api/boards/${id}`)).status()).toBe(404);
      return json(await reader.request.get(`/api/boards/${id}`));
    }));
    for (const scene of scenes) expect(scene).toMatchObject({ board: { role: 'viewer', spaceId: space.id }, revision: 0 });
    expect(scenes[0].objects.filter(object => object.type === 'frame').map(object => object.text)).toEqual(visioFixtureTitles);
    const [root, child] = scenes[1].objects;
    expect(scenes[1].objects.map(object => [object.type, object.text, object.mindMapParentId])).toEqual([
      ['rect', 'Racine', null], ['rect', 'Préparer', root.id], ['rect', 'Valider', child.id],
    ]);
    const [from, to, connector] = scenes[2].objects;
    expect(connector).toMatchObject({ type: 'connector', fromId: from.id, toId: to.id });
    const drawing = scenes[3].objects;
    const frames = drawing.filter(object => object.type === 'frame');
    const [frame, annexFrame] = frames;
    const find = text => drawing.find(object => object.text === text);
    const [a, b, c, d, e] = ['Forme A', 'Forme B', 'Forme C', 'Forme D', 'Forme E'].map(find);
    expect(a.linkUrl).toBe(drawioDocumentationUrl);
    const inside = find('Lien interne');
    const across = find('Lien entre groupes');
    expect(frames.map(object => object.text)).toEqual(['Circuit groupé', 'Annexe Draw.io']);
    const appendix = find('Objet de la seconde page');
    expect(appendix).toMatchObject({ frameParentId: annexFrame.id });
    const firstPageObjects = drawing.filter(object => object.type !== 'frame' && object.id !== appendix.id);
    expect(firstPageObjects).toHaveLength(7);
    expect(firstPageObjects.every(object => object.frameParentId === frame.id)).toBe(true);
    expect(a.groupId).toEqual(expect.any(String));
    expect([b.groupId, c.groupId, inside.groupId]).toEqual([a.groupId, a.groupId, a.groupId]);
    expect(d.groupId).toEqual(expect.any(String));
    expect(d.groupId).not.toEqual(a.groupId);
    expect(e.groupId).toBe(d.groupId);
    expect([b.x - a.x, b.y - a.y]).toEqual([60, 34]);
    expect(inside).toMatchObject({ type: 'connector', fromId: a.id, toId: b.id });
    expect(across).toMatchObject({ type: 'connector', fromId: a.id, toId: d.id });
    expect(across.groupId).toBeUndefined();
    expect(external).toEqual([]);
  } finally { await Promise.all([readerContext.close(), outsideContext.close()]); }
});
