import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { registerByApiWithLegacyCanvasLayout as registerByApi, expectedDownloadFilename, showObjectProperties } from './support.mjs';

const svgCommand = 'Exporter le cadre en SVG';
const pdfCommand = 'Exporter les cadres sélectionnés en PDF';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const panel = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });

function scene() {
  const left = { id: randomUUID(), type: 'frame', text: 'Cadre paysage', x: -280, y: -100, w: 230, h: 150 };
  const right = { id: randomUUID(), type: 'frame', text: 'Cadre portrait', x: 70, y: -90, w: 140, h: 220 };
  const nested = { id: randomUUID(), type: 'frame', text: 'Cadre imbriqué', x: -252, y: -70, w: 96, h: 95, frameParentId: left.id };
  const paint = (x, y, w, h, fill, layer, parent) => ({ id: randomUUID(), type: 'rect', shape: 'rectangle', x, y, w, h, fill, layer,
    strokeWidth: 0, ...(parent && { frameParentId: parent.id }) });
  const green = paint(-239, -57, 65, 49, '#23ac58', 2, nested);
  const blue = paint(92, -42, 65, 76, '#245adc', 2, right);
  const intruder = { ...paint(-244, -60, 82, 81, '#e0159e', 50), text: 'Intrus' };
  const other = { ...paint(88, -47, 91, 103, '#e0159e', 50), text: 'Autre intrus' };
  return { left, right, nested, green, blue, intruder, objects: [left, right, nested, green, blue, intruder, other] };
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function seed(owner, reader, objects) {
  const [{ user }, { user: observer }] = await Promise.all([owner.request.get('/api/auth/me').then(json), reader.request.get('/api/auth/me').then(json)]);
  const pinned = { headers: { 'X-MonApp-Account': user.id } };
  const { organization } = await json(await owner.request.post('/api/organizations', { ...pinned, data: { name: 'Atelier des exports' } }), 201);
  const org = `/api/organizations/${organization.id}`;
  const { space } = await json(await owner.request.post(`${org}/spaces`, { ...pinned, data: { name: 'Cadres' } }), 201);
  const { token } = await json(await owner.request.post(`${org}/invites`, pinned), 201);
  await json(await reader.request.post('/api/organization-invites/redeem', { data: { token } }));
  await json(await owner.request.put(`/api/spaces/${space.id}/members/${observer.id}`, { ...pinned, data: { role: 'viewer' } }));
  async function publish(restrictReplication) {
    const policy = `${org}/classification`;
    const { state } = await json(await owner.request.get(policy, pinned));
    const label = { id: 'atelier', name: 'Atelier', description: '', color: 'teal', guidelineUrl: null,
      ...(restrictReplication && { restrictReplication }) };
    const { state: draft } = await json(await owner.request.put(policy, { ...pinned, data: {
      expectedVersion: state.version, catalog: { labels: [label], defaultId: label.id },
    } }));
    await json(await owner.request.post(`${policy}/publish`, { ...pinned, data: { expectedVersion: draft.version } }));
  }
  await publish(false);
  const { boards: [board] } = await json(await owner.request.post('/api/boards/import-batch', { ...pinned, data: {
    importId: randomUUID(), spaceId: space.id, boards: [{ name: 'Recette des cadres', objects }],
  } }), 201);
  const path = `/api/boards/${board.id}`;
  await json(await owner.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } }));
  return { board, path, publish };
}

async function selectAt(page, x, y, shift = false) {
  const { width, height } = await canvas(page).boundingBox();
  await canvas(page).click({ modifiers: shift ? ['Shift'] : [], position: { x: width / 2 + x, y: height / 2 + y } });
}

async function download(page, action, output) {
  const [file] = await Promise.all([page.waitForEvent('download'), action.click()]);
  await file.saveAs(output);
  return { name: file.suggestedFilename(), bytes: await readFile(output) };
}

function pdfImages(bytes) {
  const content = bytes.toString('latin1');
  expect(content).toMatch(/^%PDF-/u);
  expect(content).toMatch(/%%EOF\s*$/u);
  expect(content).not.toMatch(/\/Annots\b/u);
  const pages = [...content.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/gu)].map(([, w, h]) => [Number(w), Number(h)]);
  // Feed the exact JPEG streams embedded by the board writer into the browser decoder.
  const images = [...content.matchAll(/<<\s*\/Type\s*\/XObject\s*\/Subtype\s*\/Image\b([^>]*?)>>\s*stream\r?\n/gu)].map(entry => {
    expect(entry[1]).toMatch(/\/Filter\s*\/DCTDecode/u);
    const length = Number(/\/Length\s+(\d+)/u.exec(entry[1])?.[1]);
    expect(length).toBeGreaterThan(2);
    const start = entry.index + entry[0].length;
    const jpeg = bytes.subarray(start, start + length);
    expect(jpeg.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(jpeg.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    return jpeg;
  });
  return { pages, images };
}

async function readPixels(page, bytes, format, point) {
  return page.evaluate(async ({ source, format, point }) => {
    const image = new Image();
    image.src = `data:image/${format};base64,${source}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    const width = canvas.width = image.naturalWidth;
    const height = canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    let magenta = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 165 && pixels[i + 1] < 85 && pixels[i + 2] > 120) magenta += 1;
    }
    return { dimensions: [width, height], color: Array.from(ctx.getImageData(point.x, point.y, 1, 1).data), magenta };
  }, { source: bytes.toString('base64'), format, point });
}

function expectColor(observed, wanted) {
  for (const [channel, value] of wanted.entries()) expect(Math.abs(observed[channel] - value)).toBeLessThan(20);
}

test('canvas export shortcuts open only the shared catalog and respect replication permissions', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, acceptDownloads: true, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    await Promise.all([registerByApi(owner, 'Lou Catalogue'), registerByApi(reader, 'Ari Lecture')]);
    const { nested, objects } = scene();
    const { board, path, publish } = await seed(owner, reader, objects);
    await reader.goto(`/?board=${board.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await selectAt(reader, nested.x + 14, nested.y - 10);
    const baseline = (await json(await reader.request.get(path))).revision;
    const downloads = [];
    reader.on('download', file => downloads.push(file.suggestedFilename()));
    const exportDialog = reader.getByRole('dialog', { name: 'Exporter', exact: true });
    for (const modifier of ['Control', 'Meta']) {
      await canvas(reader).press(`${modifier}+KeyE`);
      await expect(exportDialog.getByRole('searchbox')).toBeFocused();
      await expect(button(exportDialog, svgCommand)).toBeVisible();
      await expect(button(exportDialog, pdfCommand)).toBeVisible();
      await expect(button(exportDialog, 'Exporter le tableau (JSON)')).toBeVisible();
      await expect(exportDialog.getByRole('button', { name: 'Sélection', exact: true })).toHaveCount(0);
      expect(downloads).toEqual([]);
      await reader.keyboard.press('Escape');
      await expect(canvas(reader)).toBeFocused();
    }
    await panel(reader).getByRole('textbox', { name: 'Texte', exact: true }).press('Control+KeyE');
    await expect(exportDialog).toHaveCount(0);

    await canvas(reader).press('Control+KeyE');
    await expect(button(exportDialog, svgCommand)).toBeVisible();
    await publish(true);
    await expect(exportDialog.getByText('Aucune commande correspondante.')).toBeVisible();
    await reader.keyboard.press('Escape');
    await canvas(reader).press('Meta+KeyE');
    await expect(exportDialog).toHaveCount(0);
    const final = await json(await reader.request.get(path));
    expect(final.board).toMatchObject({ role: 'viewer', classification: { restrictReplication: true } });
    expect(final.revision).toBe(baseline);
    expect(downloads).toEqual([]);
  } finally { await context.close(); }
});

test('a reader downloads a standalone nested SVG and a PDF in frame selection order without scene changes', async ({ browserName, page: owner, browser, baseURL }, testInfo) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ baseURL, acceptDownloads: true, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    await Promise.all([registerByApi(owner, 'Lou Cadres'), registerByApi(reader, 'Ari Lecture')]);
    const { left, right, nested, green, blue, intruder, objects } = scene();
    const { board, path, publish } = await seed(owner, reader, objects);
    const snapshot = async () => {
      const { board: summary, revision, objects } = await json(await reader.request.get(path));
      expect(summary.role).toBe('viewer');
      return { revision, objects };
    };
    const baseline = await snapshot();
    await reader.goto(`/?board=${board.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');
    await selectAt(reader, nested.x + 14, nested.y - 10);
    await expect(panel(reader).getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(nested.text);
    await showObjectProperties(reader, 'Exporter la zone');
    await expect(button(panel(reader), pdfCommand)).toBeEnabled();
    const svg = await download(reader, button(panel(reader), svgCommand), testInfo.outputPath('cadre-selection.svg'));
    expect(svg.name).toBe(expectedDownloadFilename(`${nested.text}.svg`, browserName));
    const markup = svg.bytes.toString('utf8');
    expect(markup).toContain(`viewBox="${nested.x} ${nested.y} ${nested.w} ${nested.h}"`);
    expect(markup).not.toMatch(/Cadre paysage|Cadre portrait|Intrus|#e0159e/iu);
    const greenSvg = await readPixels(reader, svg.bytes, 'svg+xml', { x: green.x - nested.x + 14, y: green.y - nested.y + 16 });
    expect(greenSvg.dimensions).toEqual([nested.w, nested.h]);
    expectColor(greenSvg.color, [35, 172, 88]);
    expect(greenSvg.magenta).toBe(0);

    await selectAt(reader, right.x + 14, right.y - 10);
    await selectAt(reader, left.x + 14, left.y - 10, true);
    await expect(panel(reader).getByText('2 objets', { exact: true })).toBeVisible();
    await expect(button(panel(reader), svgCommand)).toHaveCount(0);
    await canvas(reader).press('ControlOrMeta+k');
    const palette = reader.getByRole('dialog', { name: 'Palette de commandes', exact: true });
    await palette.getByRole('searchbox', { name: 'Rechercher une commande', exact: true }).fill(pdfCommand);
    const pdf = await download(reader, button(palette, pdfCommand), testInfo.outputPath('cadres-selection.pdf'));
    expect(pdf.name).toBe(expectedDownloadFilename(`${board.name}-cadres.pdf`, browserName));
    const decoded = pdfImages(pdf.bytes);
    const selected = [[right, blue, [36, 90, 220]], [left, green, [35, 172, 88]]];
    expect(decoded.pages).toEqual(selected.map(([frame]) => [frame.w * 1.5, frame.h * 1.5]));
    expect(decoded.images).toHaveLength(2);
    for (const [index, [frame, leaf, color]] of selected.entries()) {
      const raster = await readPixels(reader, decoded.images[index], 'jpeg', { x: 2 * (leaf.x - frame.x + 12), y: 2 * (leaf.y - frame.y + 15) });
      expect(raster.dimensions).toEqual([frame.w * 2, frame.h * 2]);
      expectColor(raster.color, color);
      expect(raster.magenta).toBe(0);
    }

    await selectAt(reader, intruder.x + 25, intruder.y + 20, true);
    await expect(panel(reader).getByText('3 objets', { exact: true })).toBeVisible();
    await expect(button(panel(reader), pdfCommand)).toHaveCount(0);
    expect(await snapshot()).toEqual(baseline);

    await selectAt(reader, nested.x + 14, nested.y - 10);
    await showObjectProperties(reader, 'Exporter la zone');
    await expect(button(panel(reader), svgCommand)).toBeEnabled();
    await publish(true);
    await expect(button(panel(reader), svgCommand)).toHaveCount(0);
    await expect(button(panel(reader), pdfCommand)).toHaveCount(0);
    expect(await snapshot()).toEqual(baseline);
  } finally { await context.close(); }
});
