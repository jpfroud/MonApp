import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { visioFixture, visioFixtureText, visioFixtureTitles, visioInterlacedPngFixture, visioJpegFixture, visioProgressiveColorScansFixture, visioProgressiveGrayFixture, visioMetricPage, visioPngFixture } from './fixtures/visio.mjs';
import { grantByApi, registerByApi, showBoardOptionsGroup, chooseLibraryImport, showObjectProperties } from './support.mjs';

const importPath = '/api/boards/import';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const preview = dialog => dialog.getByRole('img', { name: 'Aperçu du dessin', exact: true });
const titles = dialog => dialog.locator('.office-import-preview').getByRole('listitem');
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });
const xPosition = page => properties(page).getByRole('spinbutton', { name: 'Position horizontale', exact: true });
const label = page => properties(page).getByRole('textbox', { name: 'Texte', exact: true });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function openImporter(page) {
  await chooseLibraryImport(page, 'Visio');
  return page.getByRole('dialog', { name: 'Importer un dessin Visio', exact: true });
}

async function chooseFile(dialog, name, options) {
  await dialog.getByLabel('Fichier Visio', { exact: true }).setInputFiles({
    name, mimeType: 'application/vnd.ms-visio.drawing', buffer: Buffer.from(visioFixture(options)),
  });
}

async function expectPreview(dialog) {
  await expect(preview(dialog)).toBeVisible();
  await expect.poll(() => preview(dialog).evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
  await expect(dialog.getByRole('heading', { name: 'Ordre des pages', exact: true })).toBeVisible();
  await expect(titles(dialog)).toHaveText(visioFixtureTitles);
}

async function observePreviewBlobs(page) {
  await page.evaluate(() => {
    // The CSP authorizes blob: for images. Read the actual SVG without fetching its URL.
    const create = URL.createObjectURL.bind(URL);
    window.visioPreviewBlobs = new Map();
    URL.createObjectURL = blob => {
      const url = create(blob);
      if (blob.type === 'image/svg+xml') window.visioPreviewBlobs.set(url, blob);
      return url;
    };
  });
}

function bitmapSources(dialog) {
  return preview(dialog).evaluate(async image => {
    const source = await window.visioPreviewBlobs.get(image.src).text();
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml');
    return [...svg.getElementsByTagNameNS('http://www.w3.org/2000/svg', 'image')]
      .map(element => element.getAttributeNS('http://www.w3.org/1999/xlink', 'href'));
  });
}

async function svgConnectionStart(view) {
  await button(view, 'Options du tableau').click();
  await showBoardOptionsGroup(view, 'Exporter');
  const [download] = await Promise.all([view.waitForEvent('download'), button(view, 'Exporter en SVG').click()]);
  const xml = await readFile(await download.path(), 'utf8');
  return view.evaluate(source => {
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml');
    const paths = [...svg.querySelectorAll('path[stroke]')];
    const [, x, y] = /^M ([\d.-]+) ([\d.-]+)/u.exec(paths[0]?.getAttribute('d') ?? '') ?? [];
    return svg.documentElement.localName === 'svg' && paths.length === 1 && x !== undefined ? { x: Number(x), y: Number(y) } : null;
  }, xml);
}

test('Visio imports foreground pages in order with metric positions, editable shapes, and glued connectors', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noémie'), registerByApi(reader, 'Robin')]);
    const { user: owner } = await json(await page.request.get('/api/auth/me'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const dialog = await openImporter(page);
    await chooseFile(dialog, 'revue-des-dossiers.vsdx');
    await expectPreview(dialog);
    const name = 'Dessin de suivi importé';
    await dialog.getByRole('textbox', { name: 'Nom du tableau', exact: true }).fill(name);
    const create = button(dialog, 'Créer le tableau');
    await expect(create).toBeEnabled();
    const matchingBoards = async () => (await json(await page.request.get('/api/boards'))).boards.filter(board => board.name === name);
    expect(await matchingBoards()).toEqual([]);

    // Drop the first real response after the commit, including on WebKit where aborting the route is less reliable.
    await page.evaluate(path => {
      const fetchOriginal = window.fetch.bind(window);
      window.visioReceipts = [];
      window.fetch = async (url, init) => {
        const response = await fetchOriginal(url, init);
        if (init?.method !== 'POST' || new URL(url, location.href).pathname !== path) return response;
        const { name, importId } = JSON.parse(init.body);
        window.visioReceipts.push({ name, importId, status: response.status, result: await response.clone().json(),
          account: new Headers(init.headers).get('X-MonApp-Account') });
        if (window.visioReceipts.length === 1) throw new TypeError('Réponse perdue dans la recette.');
        return response;
      };
    }, importPath);
    const previewUrl = await preview(dialog).getAttribute('src');
    await create.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(create).toBeEnabled();
    await expect(preview(dialog)).toHaveAttribute('src', previewUrl);
    const receipts = () => page.evaluate(() => window.visioReceipts);
    const [written, extra] = await receipts();
    expect(extra).toBeUndefined();
    expect(written).toMatchObject({ name, status: 201, account: owner.id,
      importId: expect.stringMatching(/^[\da-f-]{36}$/iu), result: { board: { name, role: 'owner' } } });
    const { id } = written.result.board;
    expect(written.result.board.organizationId).toBeUndefined();
    const path = `/api/boards/${id}`;
    const relative = `/?board=${id}`;
    expect((await reader.request.get(path)).status()).toBe(404);
    await create.click();
    await expect(page).toHaveURL(new RegExp(`[?&]board=${id}(?:&|$)`, 'u'));
    expect(await receipts()).toEqual([written, written]);
    expect((await matchingBoards()).map(board => board.id)).toEqual([id]);
    await expect(page.locator('#connection-status')).toContainText('En direct');

    const snapshot = await json(await page.request.get(path));
    expect(snapshot.revision).toBe(0);
    const frames = snapshot.objects.filter(object => object.type === 'frame');
    expect(frames.map(frame => frame.text)).toEqual(visioFixtureTitles);
    const [first, second] = frames;
    expect(first.w / first.h).toBeCloseTo(210 / 297, 2);
    expect(second.w / second.h).toBeCloseTo(11 / 8.5, 2);
    const locate = text => snapshot.objects.find(object => object.text === text);
    const source = locate('Dossier reçu');
    const target = locate('Valider le dossier');
    const line = locate('Décision à suivre');
    expect(source).toMatchObject({ type: 'rect', shape: 'rectangle', frameParentId: first.id });
    expect(target).toMatchObject({ type: 'rect', shape: 'diamond', frameParentId: first.id });
    expect(locate('Jalon hérité')).toMatchObject({ shape: 'ellipse', frameParentId: first.id,
      fill: expect.stringMatching(/^#79dec7$/iu), stroke: expect.stringMatching(/^#168170$/iu) });
    expect(locate(visioFixtureText)).toMatchObject({ type: 'text', frameParentId: first.id });
    expect(locate('Suivi en cours')).toMatchObject({ type: 'rect', frameParentId: second.id });
    expect(line).toMatchObject({ type: 'connector', frameParentId: first.id, fromId: source.id, toId: target.id });
    expect(snapshot.objects).toHaveLength(9);
    for (const omitted of ['FicheConfidentielle', 'CoucheConfidentielle', 'FondConfidentiel']) {
      expect(JSON.stringify(snapshot.objects)).not.toContain(omitted);
    }
    const scale = first.w / visioMetricPage.w;
    expect(Math.abs(source.x - first.x - 0.8 * scale)).toBeLessThan(2);
    expect(Math.abs(source.y - first.y - (visioMetricPage.h - 7.6) * scale)).toBeLessThan(2);
    expect(Math.abs(source.w - 2 * scale)).toBeLessThan(2);

    await grantByApi(page, id, email, 'viewer');
    await reader.goto(`${relative}#object=${source.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(reader);
    await expect(label(reader)).toHaveValue('Dossier reçu');
    await expect(xPosition(reader)).toBeDisabled();
    const original = await svgConnectionStart(reader);
    expect(original).not.toBeNull();
    await page.goto(`${relative}#object=${source.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(page);
    await expect(label(page)).toHaveValue('Dossier reçu');
    await expect(label(page)).toBeEditable();
    const nextX = Math.round(source.x) + 64;
    await xPosition(page).fill(String(nextX));
    await xPosition(page).blur();
    await expect(xPosition(reader)).toHaveValue(String(nextX));
    const moved = await svgConnectionStart(reader);
    expect(moved).not.toBeNull();
    expect(moved.x - original.x).toBeCloseTo(nextX - source.x, 2);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(page);
    await expect(xPosition(page)).toHaveValue(String(nextX));
    const latest = await json(await reader.request.get(path));
    expect(latest.revision).toBe(1);
    expect(latest.objects.find(object => object.id === line.id)).toEqual(line);
    expect(latest.objects.find(object => object.id === source.id)).toMatchObject({ frameParentId: first.id, x: nextX });
  } finally {
    await readerContext.close();
  }
});

test('Visio imports an embedded PNG as a persistent native board image', async ({ page, baseURL }) => {
  const external = [];
  await page.route(url => ['http:', 'https:'].includes(url.protocol) && url.origin !== new URL(baseURL).origin, route => {
    external.push(new URL(route.request().url()).origin);
    return route.abort();
  });
  await registerByApi(page, 'Noémie');
  await page.goto('/');
  await observePreviewBlobs(page);
  const dialog = await openImporter(page);
  await chooseFile(dialog, 'image-type-par-partie.vsdx', {
    embeddedPng: { partName: 'image-recette.bin', bytes: visioInterlacedPngFixture() },
  });
  await expectPreview(dialog);
  expect(await bitmapSources(dialog)).toHaveLength(1);
  await chooseFile(dialog, 'image-embarquee.vsdx', { embeddedPng: true });
  await expectPreview(dialog);
  const previewImages = await bitmapSources(dialog);
  const receipt = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === importPath);
  await button(dialog, 'Créer le tableau').click();
  const { board } = await json(await receipt, 201);
  const { objects } = await json(await page.request.get(`/api/boards/${board.id}`));
  const frames = objects.filter(object => object.type === 'frame');
  expect(frames.map(frame => frame.text)).toEqual(visioFixtureTitles);
  const [first] = frames;
  expect(objects.find(object => object.text === 'Dossier reçu')).toMatchObject({ type: 'rect', frameParentId: first.id });
  const line = objects.find(object => object.text === 'Décision à suivre');
  expect(line).toMatchObject({ type: 'connector', frameParentId: first.id });
  expect(external).toEqual([]);

  const images = objects.filter(object => object.type === 'image');
  expect(images, 'une image native pour le PNG embarqué').toHaveLength(1);
  const [image] = images;
  expect(image).toMatchObject({ frameParentId: first.id, url: expect.stringMatching(/^data:image\/(?:png|webp);base64,/u) });
  expect(previewImages).toEqual([image.url]);
  expect(image.layer).toBeGreaterThan(line.layer);
  expect(objects).toHaveLength(10);
  const scale = first.w / visioMetricPage.w;
  const bounds = {
    x: first.x + 2.25 * scale,
    y: first.y + (visioMetricPage.h - 3.0625) * scale,
    w: 1.5 * scale,
    h: 1.125 * scale,
  };
  for (const [dimension, value] of Object.entries(bounds)) expect(Math.abs(image[dimension] - value)).toBeLessThan(2);
  await expect(page).toHaveURL(new RegExp(`[?&]board=${board.id}(?:&|$)`, 'u'));
  await page.reload();
  const persisted = await json(await page.request.get(`/api/boards/${board.id}`));
  expect(persisted.objects.find(object => object.id === image.id)).toEqual(image);
  expect(await page.evaluate(async url => {
    const bitmap = new Image();
    bitmap.src = url;
    await bitmap.decode();
    return [bitmap.naturalWidth, bitmap.naturalHeight];
  }, image.url)).toEqual([24, 18]);
  expect(external).toEqual([]);
});

async function jpegCorners(page, url, width, height, expected) {
  const result = await page.evaluate(async url => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const width = canvas.width = image.naturalWidth;
    const height = canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const corners = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]
      .map(([x, y]) => [...context.getImageData(Math.floor(x * width), Math.floor(y * height), 1, 1).data].slice(0, 3));
    return { width, height, corners };
  }, url);
  expect([result.width, result.height]).toEqual([width, height]);
  const colors = {
    red: [240, 26, 17], green: [25, 217, 46], blue: [27, 38, 229], yellow: [239, 213, 20],
    charcoal: [36, 36, 36], gray: [95, 95, 95], silver: [156, 156, 156], light: [218, 218, 218],
  };
  for (const [index, color] of expected.entries()) {
    expect(result.corners[index].map((component, k) => Math.abs(component - colors[color][k])).every(delta => delta <= 35)).toBe(true);
  }
}

async function jpegOrientationRoundTrip(page, progressive) {
  await registerByApi(page, 'Noémie JPEG');
  await page.goto('/');
  await observePreviewBlobs(page);
  const dialog = await openImporter(page);
  if (progressive) {
    await chooseFile(dialog, 'image-monochrome.vsdx', { embeddedJpeg: { bytes: visioProgressiveGrayFixture() } });
    await expectPreview(dialog);
    const monochrome = await bitmapSources(dialog);
    expect(monochrome).toHaveLength(1);
    await jpegCorners(page, monochrome[0], 24, 18, ['charcoal', 'gray', 'silver', 'light']);
    await chooseFile(dialog, 'image-couleur-par-composante.vsdx', { embeddedJpeg: { bytes: visioProgressiveColorScansFixture() } });
    await expectPreview(dialog);
    expect(await bitmapSources(dialog)).toHaveLength(1);
  }
  await chooseFile(dialog, 'image-miroir.vsdx', {
    embeddedJpeg: { partName: 'miroir.JPEG', bytes: visioJpegFixture({ progressive, orientation: 2 }) },
  });
  await expectPreview(dialog);
  const mirrored = await bitmapSources(dialog);
  expect(mirrored).toHaveLength(1);
  await jpegCorners(page, mirrored[0], 24, 18, ['green', 'red', 'yellow', 'blue']);

  await chooseFile(dialog, 'image-orientee.vsdx', {
    embeddedJpeg: { partName: 'image-sans-extension', height: 2, bytes: visioJpegFixture({ progressive, orientation: 6 }) },
  });
  await expectPreview(dialog);
  const previewImages = await bitmapSources(dialog);
  expect(previewImages).toHaveLength(1);
  const receipt = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === importPath);
  await button(dialog, 'Créer le tableau').click();
  const { board } = await json(await receipt, 201);
  await expect(page).toHaveURL(new RegExp(`[?&]board=${board.id}(?:&|$)`, 'u'));
  await page.reload();
  const { objects } = await json(await page.request.get(`/api/boards/${board.id}`));
  const frames = objects.filter(object => object.type === 'frame');
  expect(frames.map(frame => frame.text)).toEqual(visioFixtureTitles);
  expect(objects).toHaveLength(10);
  const [first] = frames;
  const images = objects.filter(object => object.type === 'image');
  expect(images).toHaveLength(1);
  const [image] = images;
  expect(image).toMatchObject({ frameParentId: first.id, url: previewImages[0] });
  expect(image.layer).toBeGreaterThan(objects.find(object => object.type === 'connector').layer);
  const scale = first.w / visioMetricPage.w;
  expect(Math.abs(image.x - (first.x + 2.25 * scale))).toBeLessThan(2);
  expect(Math.abs(image.y - (first.y + (visioMetricPage.h - 3.5) * scale))).toBeLessThan(2);
  expect(Math.abs(image.w - 1.5 * scale)).toBeLessThan(2);
  expect(Math.abs(image.h - 2 * scale)).toBeLessThan(2);
  await jpegCorners(page, image.url, 18, 24, ['blue', 'red', 'yellow', 'green']);
}

test('Visio applies JPEG orientation once in the preview and the persisted native image', async ({ page }) => {
  await jpegOrientationRoundTrip(page, false);
});

test('Visio imports progressive monochrome and applies color JPEG orientation once after reload', async ({ page }) => {
  await jpegOrientationRoundTrip(page, true);
});

test('Visio omits a hidden, stretched or animated image while keeping the drawing ready', async ({ page }) => {
  await registerByApi(page, 'Noémie');
  await page.goto('/');
  await observePreviewBlobs(page);
  const dialog = await openImporter(page);
  await chooseFile(dialog, 'reference.png.vsdx', { embeddedPng: true });
  await expectPreview(dialog);
  expect(await bitmapSources(dialog)).toHaveLength(1);
  const omitted = dialog.getByText(/^\d+ éléments non pris en charge ont été écartés\.$/u);
  const referenceCount = Number.parseInt(await omitted.textContent(), 10);
  expect(Number.isInteger(referenceCount)).toBe(true);

  for (const [name, options] of [
    ['image-masquee.vsdx', { embeddedPng: { hidden: true, missing: true } }],
    ['image-etiree.vsdx', { embeddedPng: { height: 1.5 } }],
    ['image-animee.vsdx', { embeddedPng: { bytes: visioPngFixture({ animated: true }) } }],
    ['jpeg-masque.vsdx', { embeddedJpeg: { hidden: true, bytes: Uint8Array.of(0) } }],
    ['jpeg-progressif-etire.vsdx', { embeddedJpeg: { bytes: visioJpegFixture({ progressive: true, orientation: 6 }) } }],
    ['jpeg-rapport-incompatible.vsdx', { embeddedJpeg: { bytes: visioJpegFixture({ orientation: 6 }) } }],
  ]) {
    await chooseFile(dialog, name, options);
    await expectPreview(dialog);
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await expect(button(dialog, 'Créer le tableau')).toBeEnabled();
    expect(await bitmapSources(dialog), name).toEqual([]);
    await expect(omitted).toHaveText(`${referenceCount + 1} éléments non pris en charge ont été écartés.`);
  }
});

test('a blocked Visio package clears the previous preview and does not write or request external content', async ({ page }) => {
  await registerByApi(page, 'Léo');
  await page.goto('/');
  const posts = [];
  const external = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (request.method() === 'POST' && url.pathname === importPath) posts.push(url.pathname);
    if (url.hostname === 'example.test') external.push(url.pathname);
  });
  const dialog = await openImporter(page);
  await chooseFile(dialog, 'dessin.vsdx');
  await expectPreview(dialog);
  const create = button(dialog, 'Créer le tableau');
  await expect(create).toBeEnabled();
  for (const [filename, options, error] of [
    ['lien-externe.vsdx', { external: true }, /externes/u],
    ['contenu-actif.vsdx', { activePart: true }, /macros|actif|actives/u],
    ['declaration.vsdx', { dtd: true }, /déclarations XML actives/u],
    ['trop-de-pages.vsdx', { count: 31 }, /30 pages/u],
    ['lien-image-invalide.vsdx', { embeddedPng: { relationship: 'image' } }, /relation d’image/u],
    ['lien-page-invalide.vsdx', { pageRelationship: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/page' }, /relation invalide/u],
    ['image-absente.vsdx', { embeddedPng: { missing: true } }, /partie image.*manquante/u],
    ['image-type-incoherent.vsdx', { embeddedPng: { contentType: 'image/jpeg' } }, /type.*incohérent/u],
    ['image-signature-invalide.vsdx', { embeddedPng: { bytes: Uint8Array.from([0]) } }, /image PNG.*invalide/u],
    ['image-idat-invalide.vsdx', { embeddedPng: { bytes: visioPngFixture({ corruptPixels: true }) } }, /image PNG.*invalide/u],
    ['image-hauteur-excessive.vsdx', { embeddedPng: { bytes: visioPngFixture({ height: 8_001 }) } }, /limite de dimensions/u],
    ['jpeg-type-incoherent.vsdx', { embeddedJpeg: { contentType: 'image/png' } }, /type.*incohérent/u],
    ['jpeg-suffixe-canonique.vsdx', { embeddedJpeg: { partName: 'image%2EJPEG', contentType: 'application/octet-stream' } }, /type.*incohérent/u],
    ['jpeg-signature-incoherente.vsdx', { embeddedJpeg: { bytes: visioPngFixture() } }, /image JPEG.*invalide/u],
    ['jpeg-relation-double.vsdx', { embeddedJpeg: { duplicateRel: true } }, /relation d’image/u],
    ['jpeg-tronque.vsdx', { embeddedJpeg: { bytes: visioJpegFixture({ truncated: true }) } }, /image JPEG.*invalide/u],
  ]) {
    await chooseFile(dialog, 'image-valide.vsdx', { embeddedPng: true });
    await expectPreview(dialog);
    await chooseFile(dialog, filename, options);
    await expect(dialog.getByRole('alert')).toContainText(error);
    await expect(preview(dialog)).toHaveCount(0);
    await expect(create).toBeDisabled();
  }
  expect(posts).toEqual([]);
  expect(external).toEqual([]);
  expect((await json(await page.request.get('/api/boards'))).boards).toEqual([]);
});
