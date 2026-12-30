import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { grantByApi, registerByApi, openExport, chooseLibraryImport, expectedDownloadFilename } from './support.mjs';

// Intercept actual export replies in the legacy-response witnesses, including in WebKit.
test.use({ serviceWorkers: 'block' });

const command = 'Exporter en PowerPoint modifiable';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const deckMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const caption = 'Équipe <Ouest> & Est 🧭\nDeuxième ligne.';
const omittedText = 'JadeChardonCadreOmis';
const outsideText = 'SépiaAmandeObjetLibre';
const internalUrl = 'https://example.test/usage-prive-export-pptx';

function scene() {
  const frame = (text, x, w, h) => ({ id: randomUUID(), type: 'frame', text, x, y: 30, w, h });
  const first = frame('Ouverture & contexte', 0, 480, 250);
  const second = frame('Décisions « finales »', 580, 280, 390);
  const omitted = frame('Zone écarté', 950, 420, 230);
  const make = (parent, fields = {}) => ({
    id: randomUUID(), type: 'rect', shape: 'rectangle', x: parent.x + 30, y: parent.y + 35,
    w: 150, h: 80, frameParentId: parent.id, fill: '#8065e920', ...fields,
  });
  const text = make(first, { type: 'text', shape: undefined, text: caption, textColor: '#204060',
    fontSize: 17, layer: 3, x: first.x + 218, w: 230 });
  const rectangle = make(first, { text: 'Rectangle éditable', linkUrl: internalUrl, layer: 2 });
  const ellipse = make(second, { type: 'ellipse', shape: 'ellipse', fill: '#79dec7', stroke: '#168170', text: 'Ellipse éditable' });
  const hidden = make(omitted, { type: 'sticky', shape: undefined, text: omittedText });
  const outside = make(first, { type: 'sticky', shape: undefined, frameParentId: undefined, text: outsideText });
  return { first, second, omitted, objects: [text, first, hidden, omitted, rectangle, outside, second, ellipse] };
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function importScene(page, name, model) {
  const { first, second, omitted, objects } = model;
  const presentationSequence = [second, omitted, first].map(({ id }) => ({ id, omitted: id === omitted.id }));
  return (await json(await page.request.post('/api/boards/import', {
    data: { name, objects, presentationSequence },
  }), 201)).board;
}

async function openBoard(page, id) {
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function exportAction(page) {
  await button(page, 'Options du tableau').click();
  await openExport(page, command);
  return button(page, command);
}

test('editable PowerPoint contains native shapes in the confirmed frame order and reimports them', async ({ page, browserName }, testInfo) => {
  await registerByApi(page, 'Léa Export');
  const model = scene();
  const name = 'Revue modifiable';
  const board = await importScene(page, name, model);
  const path = '/api/boards/' + board.id;
  const notePath = path + '/presenter-notes/' + model.second.id;
  const headers = { 'X-Canevif-Account': board.ownerId };
  const privateNote = 'BleuetFauveRepèrePrivé';
  const { note } = await json(await page.request.get(notePath, { headers }));
  await json(await page.request.put(notePath, { headers, data: {
    text: privateNote, expectedVersion: note.version, frameRevision: note.frameRevision,
  } }));
  await openBoard(page, board.id);

  const commandButton = await exportAction(page);
  const [file] = await Promise.all([page.waitForEvent('download'), commandButton.click()]);
  // Une liaison et un texte posés sur la zone sans lui être rattachés manquent aussi : ils comptent.
  await expect(page.getByText(/^Zones exportées : 3 objets restent en dehors du fichier\./u)).toBeVisible();
  expect(file.suggestedFilename()).toBe(expectedDownloadFilename(name + '-modifiable.pptx', browserName));
  const output = testInfo.outputPath('presentation-modifiable.pptx');
  await file.saveAs(output);
  const bytes = await readFile(output);
  const parts = unzipSync(bytes);
  const entries = Object.keys(parts);
  expect(entries.filter(entry => /^ppt\/slides\/slide\d+\.xml$/u.test(entry)).sort())
    .toEqual(['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml']);
  expect(entries.some(entry => /media\/|notesSlide|notesMaster|vbaProject/iu.test(entry))).toBe(false);
  const deckContent = entries.map(entry => strFromU8(parts[entry])).join('\n');
  for (const secret of [privateNote, internalUrl, outsideText, omittedText, ...model.objects.map(object => object.id)]) {
    expect(deckContent).not.toContain(secret);
  }
  expect(deckContent).not.toMatch(/<p:pic\b|TargetMode="External"/u);
  const slides = [1, 2].map(number => strFromU8(parts['ppt/slides/slide' + number + '.xml']));
  expect(slides[0]).toContain('name="Décisions « finales »"');
  expect(slides[0]).toMatch(/prst="ellipse"/u);
  expect(slides[1]).toContain('name="Ouverture &amp; contexte"');
  expect(slides[1]).toContain('txBox="1"');
  expect(slides[1]).toContain('val="12549"');
  expect(slides[1]).toContain('Équipe &lt;Ouest&gt; &amp; Est 🧭');
  expect(slides[1].indexOf('Rectangle éditable')).toBeLessThan(slides[1].indexOf('Deuxième ligne.'));
  expect((await json(await page.request.get(path))).revision).toBe(0);

  await page.goto('/');
  await chooseLibraryImport(page, 'PowerPoint');
  const dialog = page.getByRole('dialog', { name: 'Importer une présentation PowerPoint', exact: true });
  await dialog.getByLabel('Fichier PowerPoint', { exact: true }).setInputFiles({
    name: file.suggestedFilename(), mimeType: deckMime, buffer: bytes,
  });
  await expect(dialog.getByRole('listitem')).toHaveText([model.second.text, model.first.text]);
  await dialog.getByRole('textbox', { name: 'Nom du tableau', exact: true }).fill('Retour du PowerPoint modifiable');
  await button(dialog, 'Créer le tableau').click();
  await expect(page).toHaveURL(/[?&]board=[\da-f-]+/u);
  const importedId = new URL(page.url()).searchParams.get('board');
  const { objects } = await json(await page.request.get('/api/boards/' + importedId));
  const frames = objects.filter(object => object.type === 'frame');
  expect(frames.map(frame => frame.text)).toEqual([model.second.text, model.first.text]);
  expect(objects.filter(object => object.frameParentId === frames[0].id))
    .toEqual([expect.objectContaining({ type: 'rect', shape: 'ellipse', text: 'Ellipse éditable' })]);
  expect(objects.filter(object => object.frameParentId === frames[1].id)).toEqual([
    expect.objectContaining({ type: 'rect', shape: 'rectangle', text: 'Rectangle éditable' }),
    expect.objectContaining({ type: 'text', text: caption, textColor: '#204060' }),
  ]);
});

test('editable PowerPoint downloads the confirmed rich runs and refuses a legacy response that would flatten them', async ({ page, browserName }, testInfo) => {
  await registerByApi(page, 'Ciel Export');
  const { user } = await json(await page.request.get('/api/auth/me'));
  const model = scene();
  const text = model.objects.find(object => object.text === caption);
  const target = 'https://example.test/groupe?a=1&b=2';
  const textFormats = [{ objectId: text.id, format: { version: 1, label: {
    basis: text.text, defaults: { family: 'serif' },
    runs: [{ start: 0, end: 'Équipe'.length, italic: true, underline: true, link: target }],
  } } }];
  const presentationSequence = [model.second, model.omitted, model.first].map(({ id }) =>
    ({ id, omitted: id === model.omitted.id }));
  const { board } = await json(await page.request.post('/api/boards/import', {
    headers: { 'X-Canevif-Account': user.id },
    data: { format: 'canevif-board', version: 2, name: 'Export enrichi',
      scene: { objects: model.objects, presentationSequence, textFormats } },
  }), 201);
  await openBoard(page, board.id);

  const endpoint = '/api/boards/' + board.id + '/presentation-sequence/editable-export';
  const exportButton = await exportAction(page);
  const [file, request] = await Promise.all([
    page.waitForEvent('download'),
    page.waitForRequest(request => new URL(request.url()).pathname === endpoint),
    exportButton.click(),
  ]);
  expect((await request.allHeaders())['x-canevif-account']).toBe(user.id);
  expect((await request.allHeaders())['x-canevif-pptx-text-formats']).toBe('1');
  expect(file.suggestedFilename()).toBe(expectedDownloadFilename('Export enrichi-modifiable.pptx', browserName));
  await testInfo.attach('powerpoint-texte-enrichi', { path: await file.path(), contentType: deckMime });
  const parts = unzipSync(await readFile(await file.path()));
  const slide = strFromU8(parts['ppt/slides/slide2.xml']);
  const rels = strFromU8(parts['ppt/slides/_rels/slide2.xml.rels']);
  expect(slide).toMatch(/i="1" u="sng".*?<a:latin typeface="Georgia"\/><a:hlinkClick r:id="rId2"\/><\/a:rPr><a:t>Équipe/u);
  expect(rels).toContain('Target="https://example.test/groupe?a=1&amp;b=2" TargetMode="External"');
  expect(rels).not.toContain(internalUrl);

  let legacyReplies = 0;
  await page.route('**' + endpoint, async route => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    const { textFormats: confirmed, ...legacy } = await response.json();
    expect(confirmed).toEqual(textFormats);
    legacyReplies++;
    await route.fulfill({ response, json: legacy });
  });
  const laterFiles = [];
  page.on('download', downloaded => laterFiles.push(downloaded));
  await (await exportAction(page)).click();
  await expect(page.getByText('Ce serveur ne confirme pas la mise en forme enrichie. Vous pouvez exporter la présentation en images.')).toBeVisible();
  expect(legacyReplies).toBe(1);
  expect(laterFiles).toHaveLength(0);
});

test('a late legacy PowerPoint response cannot flatten formatting confirmed during the request', async ({ page }) => {
  await page.addInitScript(() => {
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...coordinates) {
      if (text === 'Équipe' && this.fillStyle === '#b31c40') window.pptxFormatSeen = true;
      return Reflect.apply(fillText, this, [text, ...coordinates]);
    };
  });
  await registerByApi(page, 'Ciel Collaborateur');
  const { user } = await json(await page.request.get('/api/auth/me'));
  const model = scene();
  const label = model.objects.find(object => object.text === caption);
  const board = await importScene(page, 'Export pendant une édition', model);
  await openBoard(page, board.id);
  const endpoint = `/api/boards/${board.id}/presentation-sequence/editable-export`;
  let responseHeld = false;
  const release = Promise.withResolvers();
  await page.route('**' + endpoint, async route => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    const { textFormats: confirmed, ...legacy } = await response.json();
    expect(confirmed).toEqual([]);
    responseHeld = true;
    await release.promise;
    await route.fulfill({ response, json: legacy });
  });
  const downloads = [];
  page.on('download', downloaded => downloads.push(downloaded));
  await (await exportAction(page)).click();
  try {
    await expect.poll(() => responseHeld).toBe(true);
    await page.evaluate(({ boardId, account, label }) => new Promise((resolve, reject) => {
      const url = new URL(`/api/boards/${boardId}/live`, location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      url.search = new URLSearchParams({ account, richText: '1', richTextLists: '1', richTextLinks: '1' }).toString();
      const live = new WebSocket(url);
      const id = 'rich-format-during-pptx';
      live.onerror = () => reject(new Error('Connexion de recette indisponible.'));
      live.onmessage = event => {
        const message = JSON.parse(event.data);
        if (message.type === 'snapshot') live.send(JSON.stringify({ type: 'op-rich-text', draftScope: message.draftScope,
          op: { id, kind: 'update', objectId: label.id, observedRevision: message.revision, expectedText: label.text,
            expectedTextFormat: null, textFormat: { version: 1, label: { basis: label.text,
              runs: [{ start: 0, end: 'Équipe'.length, color: '#b31c40' }] } }, patch: {} } }));
        if (message.op?.id === id || message.opId === id) {
          live.close();
          if (message.type === 'op') resolve();
          else reject(new Error(message.code));
        }
      };
    }), { boardId: board.id, account: user.id, label });
    await expect.poll(() => page.evaluate(() => window.pptxFormatSeen)).toBe(true);
  } finally { release.resolve(); }
  await expect(page.getByText('Ce serveur ne confirme pas la mise en forme enrichie. Vous pouvez exporter la présentation en images.')).toBeVisible();
  expect(downloads).toHaveLength(0);
});

test('editable PowerPoint refuses a frame with incompatible attached objects and raster export stays available', async ({ page, browserName }) => {
  await registerByApi(page, 'Lou Export');
  const model = scene();
  const unsupported = model.objects.find(object => object.text === outsideText);
  unsupported.frameParentId = model.first.id;
  unsupported.opacity = 0.5;
  const name = 'Revue à rendre sous forme d’images';
  const board = await importScene(page, name, model);
  await openBoard(page, board.id);
  const downloads = [];
  page.on('download', file => downloads.push(file));
  await (await exportAction(page)).click();
  await expect(page.getByText(/La zone « Ouverture & contexte » ne peut pas être exportée en PowerPoint modifiable/u)).toBeVisible();
  expect(downloads).toEqual([]);

  await button(page, 'Options du tableau').click();
  await openExport(page, 'Exporter les zones en PowerPoint');
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Exporter les zones en PowerPoint').click()]);
  expect(file.suggestedFilename()).toBe(expectedDownloadFilename(name + '-zones.pptx', browserName));
  expect(Object.keys(unzipSync(await readFile(await file.path()))).filter(part => part.startsWith('ppt/media/'))).toHaveLength(2);
});

test('editable PowerPoint drops an in-flight export after board access is revoked', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const reader = await context.newPage();
  try {
    const [, email] = await Promise.all([registerByApi(owner, 'Sacha Export'), registerByApi(reader, 'Camille Lecture')]);
    const board = await importScene(owner, 'Revue à accès retiré', scene());
    await grantByApi(owner, board.id, email, 'viewer');
    await openBoard(reader, board.id);
    const path = '/api/boards/' + board.id;
    await reader.evaluate(({ endpoint, mime }) => {
      const fetch = window.fetch.bind(window);
      const createObjectURL = URL.createObjectURL.bind(URL);
      const hold = Promise.withResolvers();
      const started = { status: 0, delivered: false, urls: 0, release: hold.resolve };
      window.editableExportReceipt = started;
      window.fetch = async (...args) => {
        const response = await fetch(...args);
        if (new URL(args[0], location.href).pathname !== endpoint) return response;
        const body = await response.text();
        started.status = response.status;
        await hold.promise;
        started.delivered = true;
        return new Response(body, { status: response.status, headers: response.headers });
      };
      URL.createObjectURL = value => {
        if (value.type === mime) started.urls++;
        return createObjectURL(value);
      };
    }, { endpoint: path + '/presentation-sequence/editable-export', mime: deckMime });
    const downloads = [];
    reader.on('download', file => downloads.push(file));
    await (await exportAction(reader)).click();
    await expect.poll(() => reader.evaluate(() => window.editableExportReceipt.status)).toBe(200);
    await json(await owner.request.delete(path + '/share?email=' + encodeURIComponent(email)));
    expect((await reader.request.get(path)).status()).toBe(404);
    await expect(reader.locator('#board-app')).toHaveCount(0);
    await reader.evaluate(async () => {
      window.editableExportReceipt.release();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    expect(await reader.evaluate(() => ({ delivered: window.editableExportReceipt.delivered,
      urls: window.editableExportReceipt.urls }))).toEqual({ delivered: true, urls: 0 });
    expect(downloads).toEqual([]);
  } finally {
    await context.close();
  }
});


test('a table in a zone downloads as a native PowerPoint table', async ({ page }) => {
  await registerByApi(page, 'Tom Tableau');
  const zone = { id: randomUUID(), type: 'frame', text: 'Suivi', x: 0, y: 0, w: 800, h: 450 };
  const table = { id: randomUUID(), type: 'table', x: 40, y: 60, w: 600, h: 200, frameParentId: zone.id, text: `canevif/table\n${JSON.stringify([['Qui', 'Quoi'], ['Léa', 'relire & signer'], ['', '']])}` };
  const { board } = await json(await page.request.post('/api/boards/import', { data: { name: 'Suivi', objects: [zone, table] } }), 201);
  await openBoard(page, board.id);
  const action = await exportAction(page);
  const [file] = await Promise.all([page.waitForEvent('download'), action.click()]);
  const parts = unzipSync(await readFile(await file.path()));
  const slide = strFromU8(parts['ppt/slides/slide1.xml']);
  expect(slide.match(/<a:tr /gu)).toHaveLength(3);
  expect(slide.match(/<a:tc>/gu)).toHaveLength(6);
  expect(slide).toContain('relire &amp; signer');
});

test('carte mentale, groupe, dessin, croquis et objet tourné partent en PowerPoint modifiable', async ({ page }, testInfo) => {
  await registerByApi(page, 'Tom Atelier');
  const zone = { id: randomUUID(), type: 'frame', text: 'Atelier', x: 0, y: 0, w: 800, h: 450 };
  const put = (x, y, w, h, more) => ({ id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', x, y, w, h, frameParentId: zone.id, fill: '#ffffff', stroke: '#22a699', ...more });
  const root = put(30, 180, 150, 56, { text: 'Idée', mindMapParentId: null });
  const groupId = randomUUID();
  const objects = [zone, root, put(260, 110, 150, 56, { text: 'Une', mindMapParentId: root.id }), put(260, 250, 150, 56, { text: 'Deux', mindMapParentId: root.id }),
    put(470, 40, 90, 60, { groupId, layer: 5, text: 'A', shape: 'rectangle' }), put(570, 40, 90, 60, { groupId, layer: 6, text: 'B', shape: 'rectangle' }),
    put(480, 160, 130, 130, { type: 'sticky', shape: undefined, stroke: undefined, fill: '#fff1a5', text: 'Croquis', rotation: 20, turned: true, stickySketch: [[[100, 200], [500, 100], [900, 200]], [[100, 800], [500, 900], [900, 800]]] }),
    put(640, 180, 140, 50, { shape: 'rectangle', text: 'Penché', rotation: -35, turned: true }),
    { id: randomUUID(), type: 'pen', x: 480, y: 330, w: 240, h: 80, frameParentId: zone.id, color: '#d9413b', strokeWidth: 5, points: Array.from({ length: 41 }, (_, i) => ({ x: i * 6, y: 40 + 40 * Math.sin(i / 3) })) }];
  const { board } = await json(await page.request.post('/api/boards/import', { data: { name: 'Atelier', objects } }), 201);
  await openBoard(page, board.id);
  const action = await exportAction(page);
  const [file] = await Promise.all([page.waitForEvent('download'), action.click()]);
  await file.saveAs(testInfo.outputPath('atelier.pptx'));
  const slide = strFromU8(unzipSync(await readFile(await file.path()))['ppt/slides/slide1.xml']);
  expect(slide.match(/<p:grpSp>/gu)).toHaveLength(1);
  expect(slide.match(/<a:cubicBezTo>/gu)).toHaveLength(2);
  expect(slide.match(/<a:custGeom>/gu)).toHaveLength(5);
  expect(slide).toContain('rot="1200000"');
  expect(slide).toContain('rot="19500000"');
  if (process.env.PPTX_OUT) await file.saveAs(process.env.PPTX_OUT);
});
